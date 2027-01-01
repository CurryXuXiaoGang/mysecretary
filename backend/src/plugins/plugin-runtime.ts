import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { AnalyticsService } from '../analytics/analytics.service';
import { errorKind } from '../common/error.util';
import type { User } from '../users/entities/user.entity';
import { PluginNotConnectedError, PluginNotInstalledError, PluginUnavailableError } from './plugin-errors';
import { PluginConnectionService } from './plugin-connection.service';
import {
  validateChatCard, validatePage, validateActionResult,
  PluginOutputError,
  type PluginPage, type PluginActionResult, type PluginChatCard, type PluginCardRecord,
} from './plugin-output';
import { pick, audienceOf, type CapabilityResult, type PluginActionRequest, type PluginCapability, type PluginProvider, type PluginUserContext } from './plugin.types';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginDirectory } from './plugin-directory';
import { currentLanguage } from '../i18n/language-context';

export const PLUGIN_RUNTIME_TIMEOUT = Symbol('PLUGIN_RUNTIME_TIMEOUT');

@Injectable()
export class PluginRuntime {
  static readonly TIMEOUT_MS = 30_000;
  private readonly logger = new Logger(PluginRuntime.name);

  constructor(
    private readonly directory: PluginDirectory,
    private readonly installations: PluginInstallationsService,
    private readonly analytics: AnalyticsService,
    @Optional() @Inject(PLUGIN_RUNTIME_TIMEOUT) private readonly timeoutMs: number = PluginRuntime.TIMEOUT_MS,
    @Optional() private readonly connections?: PluginConnectionService,
  ) {}

  async contextFor(user: User, provider?: PluginProvider): Promise<PluginUserContext> {
    const ctx: PluginUserContext = {
      userId: user.id,
      timezone: user.timezone || 'Asia/Shanghai',
      language: currentLanguage(),
      now: new Date(),
      isTestAccount: user.isTest === true,
    };
    if (provider?.account && this.connections) {
      const statusMap = await this.connections.statusFor(user.id, [provider.manifest.id]);
      const status = statusMap.get(provider.manifest.id) ?? 'none';
      ctx.account = { status, access: this.connections.accessFor(user.id, provider) };
    }
    return ctx;
  }

  async installedProviders(user: User): Promise<PluginProvider[]> {
    const installedIds = await this.installations.installedIds(user.id);
    // 官方 + 自建，一次请求只读一次库；聊天时同一份交给提示词和工具
    return (await this.directory.available(audienceOf(user), user.isTest === true)).filter(p => installedIds.has(p.manifest.id));
  }

  async getPage(user: User, pluginId: string, name: string): Promise<PluginPage> {
    // 用不了但还存着东西的给一页说明；不存在抛 PluginNotFoundError
    const provider = await this.directory.getStored(pluginId, audienceOf(user), user.isTest === true);
    if (!await this.installations.isInstalled(user.id, pluginId)) {
      throw new PluginNotInstalledError();
    }
    const ctx = await this.contextFor(user, provider);
    let raw: unknown;
    try {
      raw = await this.withTimeout(() => provider.getPage(ctx, name));
    } catch (err) {
      if (err instanceof PluginUnavailableError) throw err;
      throw new PluginUnavailableError(String((err as Error).message ?? err));
    }
    try {
      return validatePage(raw);
    } catch (err) {
      if (err instanceof PluginOutputError) {
        this.logger.warn(`插件 ${provider.manifest.id} 页面不合格：${err.reason}`);
      }
      throw err;
    }
  }

  async handleAction(user: User, pluginId: string, req: PluginActionRequest): Promise<PluginActionResult> {
    const provider = await this.directory.getAvailable(pluginId, audienceOf(user), user.isTest === true);
    if (!await this.installations.isInstalled(user.id, pluginId)) {
      throw new PluginNotInstalledError();
    }
    let ok = false;
    try {
      const { result, failed } = await this.runAction(user, provider, req);
      ok = !failed;
      return result;
    } finally {
      if (provider.countsAction?.(req.action) !== false) void this.analytics.record(user.id, 'plugin_action', { plugin: pluginId, action: req.action, ok });
    }
  }

  private async runAction(user: User, provider: PluginProvider, req: PluginActionRequest): Promise<{ result: PluginActionResult; failed: boolean }> {
    const ctx = await this.contextFor(user, provider);
    let raw: unknown;
    try {
      raw = await this.withTimeout(() => provider.handleAction(ctx, req));
    } catch (err) {
      if (err instanceof PluginUnavailableError) throw err;
      throw new PluginUnavailableError(String((err as Error).message ?? err));
    }
    try {
      // failed 只给使用统计看，不发给客户端：插件用提示或页面说没办成，没有抛错
      return { result: validateActionResult(raw), failed: (raw as { failed?: unknown } | null)?.failed === true };
    } catch (err) {
      if (err instanceof PluginOutputError) {
        this.logger.warn(`插件 ${provider.manifest.id} 动作结果不合格：${err.reason}`);
      }
      throw err;
    }
  }

  // 卡片不合格时 card 为 null，记 warn，不抛错
  async invokeCapability(
    user: User,
    provider: PluginProvider,
    capability: PluginCapability,
    args: Record<string, unknown>,
    userMessage?: string,
  ): Promise<{ result: Record<string, unknown>; card: PluginChatCard | null }> {
    const ctx = { ...(await this.contextFor(user, provider)), userMessage };
    // 账号插件：未连接或需重新连接时，不调用插件方，直接抛 PluginNotConnectedError
    if (provider.account && ctx.account?.status !== 'connected') {
      throw new PluginNotConnectedError(pick(provider.account.serviceName, ctx.language));
    }
    let capResult: CapabilityResult;
    try {
      capResult = await this.withTimeout(() => capability.invoke(ctx, args));
    } catch (err) {
      if (err instanceof PluginUnavailableError) throw err;
      throw new PluginUnavailableError(String((err as Error).message ?? err));
    }
    let card: PluginChatCard | null = null;
    if (capResult.card !== undefined) {
      try {
        card = validateChatCard(capResult.card);
      } catch (err) {
        this.logger.warn(`插件 ${provider.manifest.id} 卡片不合格：${(err as Error).message}`);
      }
    }
    return { result: capResult.result, card };
  }

  // 单个插件出错或不合格只少这一张
  async dailyCards(user: User): Promise<PluginCardRecord[]> {
    const providers = await this.installedProviders(user);
    const results: PluginCardRecord[] = [];
    for (const provider of providers) {
      if (!provider.dailyCard) continue;
      try {
        const ctx = await this.contextFor(user, provider);
        const raw = await this.withTimeout(() => provider.dailyCard!(ctx));
        const card = validateChatCard(raw);
        results.push({ pluginId: provider.manifest.id, pluginName: pick(provider.manifest.name, ctx.language), card });
      } catch (err) {
        // 这两种的原因是我们自己写的；别的错误，原话里可能夹着用户的内容，只记种类
        const reason = err instanceof PluginOutputError || err instanceof PluginUnavailableError ? err.message : errorKind(err);
        this.logger.warn(`插件 ${provider.manifest.id} 每日卡片出错：${reason}`);
      }
    }
    return results;
  }

  // Promise.race + 定时器，finally 一定清除定时器
  private async withTimeout<T>(fn: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new PluginUnavailableError('超时')), this.timeoutMs);
    });
    try {
      return await Promise.race([fn(), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
