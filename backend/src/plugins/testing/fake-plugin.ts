import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import type { PracticePlan } from '../goal-plans/practice-plan';
import type {
  AccountConnector, CapabilityResult, KeyConnector, Localized, PluginAccount, PluginAudience,
  PluginActionRequest, PluginCapability, PluginManifest,
  PluginProvider, PluginUserContext,
} from '../plugin.types';

/** 'hang' 表示永不 resolve，模拟超时场景 */
export type FakeResponse<T> = T | Error | 'hang';

function resolveResponse<T>(r: FakeResponse<T>): Promise<T> {
  if (r === 'hang') return new Promise(() => {});
  if (r instanceof Error) return Promise.reject(r);
  return Promise.resolve(r);
}

/** 合格的最小页面说明书，可直接作为 getPage 的默认返回值 */
export const FAKE_PAGE = { title: '页面', blocks: [{ type: 'text' as const, text: '内容' }] };

/** 合格的最小聊天卡片 */
export const FAKE_CHAT_CARD = { title: '卡片', blocks: [{ type: 'text' as const, text: '内容' }] };

export interface FakePluginOptions {
  id?: string;
  name?: string;
  intro?: string;
  hasDailyCard?: boolean;
  manifest?: Partial<PluginManifest>;
  capabilities?: PluginCapability[];
  practicePlan?: PracticePlan;
  /**
   * 传入 connector 时会同时：
   * - 把 manifest.needsAccount 覆盖为 true
   * - 在 provider 上设置 account = { serviceName: serviceNameLocalized ?? { zh: '测试服务', en: 'Test Service' }, connector }
   */
  connector?: AccountConnector | KeyConnector;
  serviceNameLocalized?: Localized;
  isAvailableToFn?: (audience: PluginAudience) => boolean;
  getPageResult?: FakeResponse<unknown>;
  handleActionResult?: FakeResponse<unknown>;
  dailyCardResult?: FakeResponse<unknown>;
  onUninstallFn?: (userId: string, manager: EntityManager) => Promise<void>;
}

export class FakePluginProvider implements PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  readonly account: PluginAccount | undefined;
  readonly practicePlan?: PracticePlan;
  dailyCard?: (ctx: PluginUserContext) => Promise<unknown>;

  /** 以下三个属性可在每个 it 块里按需覆写，优先级高于构造函数选项 */
  onGetPage?: (ctx: PluginUserContext, name: string) => Promise<unknown>;
  onHandleAction?: (ctx: PluginUserContext, req: PluginActionRequest) => Promise<unknown>;
  onDailyCard?: (ctx: PluginUserContext) => Promise<unknown>;

  constructor(private readonly opts: FakePluginOptions = {}) {
    const needsAccount = opts.connector ? true : (opts.manifest?.needsAccount ?? false);
    // 先 spread opts.manifest（可能覆盖 needsAccount），再强制还原为推导值
    const merged = {
      id: opts.id ?? 'fake-plugin',
      name: { zh: opts.name ?? '假插件', en: 'Fake plugin' },
      icon: { glyph: { zh: '假', en: 'F' }, color: '#000000' },
      intro: { zh: opts.intro ?? '用于测试', en: 'For tests' },
      description: { zh: '详细说明', en: 'Details' },
      dataLocation: { zh: '无', en: 'Nowhere' },
      willDo: [],
      cannotDo: [],
      needsAccount,
      hasDailyCard: opts.hasDailyCard ?? false,
      ...opts.manifest,
    };
    merged.needsAccount = needsAccount;
    this.manifest = merged;
    this.account = opts.connector
      ? { serviceName: opts.serviceNameLocalized ?? { zh: '测试服务', en: 'Test Service' }, connector: opts.connector }
      : undefined;
    this.capabilities = opts.capabilities ?? [];
    this.practicePlan = opts.practicePlan;
    if (opts.hasDailyCard) {
      this.dailyCard = (ctx: PluginUserContext) => {
        if (this.onDailyCard) return this.onDailyCard(ctx);
        return resolveResponse(opts.dailyCardResult ?? FAKE_CHAT_CARD);
      };
    }
  }

  isAvailableTo(audience: PluginAudience): boolean {
    return this.opts.isAvailableToFn ? this.opts.isAvailableToFn(audience) : true;
  }

  async getPage(ctx: PluginUserContext, name: string): Promise<unknown> {
    if (this.onGetPage) return this.onGetPage(ctx, name);
    return resolveResponse(this.opts.getPageResult ?? FAKE_PAGE);
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    if (this.onHandleAction) return this.onHandleAction(ctx, req);
    return resolveResponse(this.opts.handleActionResult ?? {});
  }

  async onUninstall(userId: string, manager: EntityManager): Promise<void> {
    if (this.opts.onUninstallFn) {
      await this.opts.onUninstallFn(userId, manager);
    }
  }
}

/** 带空 schema 的能力，可直接塞进 FakePluginProvider.capabilities */
export function makeFakeCapability(
  name: string,
  result: FakeResponse<CapabilityResult>,
  changesData = false,
): PluginCapability {
  return {
    name,
    description: { zh: '测试能力', en: 'Test capability' },
    changesData,
    schema: z.object({}),
    invoke: (_ctx, _args) => resolveResponse(result),
  };
}
