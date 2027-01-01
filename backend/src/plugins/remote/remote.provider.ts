// 外部服务插件的插件方。对秘书只露两项没有参数的能力，对方的一切文字只到处理模型和卡片为止
import { Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import type { CreditService } from '../../billing/credit.service';
import { dateToCN } from '../../common/date.util';
import { cutText } from '../../common/text.util';
import { errorKind } from '../../common/error.util';
import type { Language } from '../../i18n/language';
import type { PluginActionResult, PluginBlock, PluginChatCard, PluginPage } from '../plugin-output';
import { ReauthRequiredError } from '../plugin-errors';
import type {
  CapabilityResult, KeyConnector, Localized, PluginActionRequest, PluginCapability, PluginManifest, PluginProvider, PluginUserContext,
} from '../plugin.types';
import { McpAuthError, type McpClient, type McpTool, type RemoteServer } from './contracts';
import { runDelegate, type DelegateInput } from './delegate';
import { changedTools, effectiveReadOnly, fingerprint, toolSchema, type RemoteAuth, type RemotePackage, type RemoteTool } from './remote-package';
import { REMOTE_TEXTS as T } from './remote-texts';

/** 停用记录和插件包的读写 */
export interface RemoteState {
  disabled(userId: string, pluginId: string): Promise<Set<string>>;
  disable(userId: string, pluginId: string, tools: string[]): Promise<void>;
  enable(userId: string, pluginId: string, tool: string): Promise<void>;
  save(pluginId: string, pkg: RemotePackage): Promise<void>;
}

export interface RemoteDeps {
  client: McpClient;
  model: DelegateInput['model'];
  credits: Pick<CreditService, 'hasBalance' | 'consume'>;
  state: RemoteState;
  /** 插件是不是当前用户自己建的：只有主人能确认对方的改动 */
  editable?: boolean;
  /** 从市场装的：名单外的账户看不到 */
  availableTo?(userId: string, isTest: boolean): boolean;
}

export function remoteServer(url: string, transport: RemoteServer['transport'], auth: RemoteAuth, key?: string): RemoteServer {
  if (auth.type === 'none') return { url, transport };
  if (auth.type === 'query') return { url, transport, query: { name: auth.param, value: key! } };
  const headers: Record<string, string> = auth.type === 'bearer' ? { authorization: `Bearer ${key}` } : { [auth.header]: key! };
  return { url, transport, headers };
}

const fill = (text: Localized, language: Language, values: Record<string, string> = {}) =>
  text[language].replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');
const both = (text: Localized, values: Record<string, string> = {}): Localized =>
  ({ zh: fill(text, 'zh', values), en: fill(text, 'en', values) });

export class RemoteProvider implements PluginProvider {
  private readonly logger = new Logger('RemoteProvider');
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  readonly account?: PluginProvider['account'];
  private readonly host: string;
  readonly allowsMarketUser?: PluginProvider['allowsMarketUser'];

  constructor(readonly id: string, private pkg: RemotePackage, private readonly deps: RemoteDeps) {
    this.host = new URL(pkg.url).host;
    if (deps.availableTo) this.allowsMarketUser = (userId, isTest) => deps.availableTo!(userId, isTest);
    const name = { zh: pkg.name, en: pkg.name };
    const glyph = { zh: pkg.glyph, en: pkg.glyph };
    this.manifest = {
      id, name, icon: { glyph, color: pkg.color }, intro: T.intro, description: T.description,
      dataLocation: both(T.dataLocation, { host: this.host }),
      willDo: [T.will1, T.will2, T.will3], cannotDo: [T.cannot1, T.cannot2],
      needsAccount: pkg.auth.type !== 'none', hasDailyCard: false, singleLanguage: pkg.language,
    };
    const capability = (capName: 'ask' | 'do'): PluginCapability => ({
      name: capName,
      description: capName === 'ask' ? T.capAsk : T.capDo,
      changesData: capName === 'do',
      schema: z.object({}),
      invoke: (ctx) => this.run(ctx, capName === 'do'),
    });
    this.capabilities = pkg.retired ? [] : pkg.tools.some((t) => !effectiveReadOnly(t)) ? [capability('ask'), capability('do')] : [capability('ask')];
    if (pkg.auth.type !== 'none') {
      const connector: KeyConnector = {
        kind: 'key',
        guide: { url: new URL(pkg.url).origin, steps: [T.keyStep], label: T.keyLabel },
        verify: async (_ctx, key) => {
          try {
            await this.deps.client.listTools(remoteServer(pkg.url, pkg.transport, pkg.auth, key));
          } catch (err) {
            // 密钥不对和连不上要让用户分得清
            throw err instanceof McpAuthError ? new ReauthRequiredError() : err;
          }
        },
      };
      this.account = { serviceName: name, connector };
    }
  }

  private get unreachable(): Localized {
    return this.pkg.auth.type === 'none' ? T.unreachable : T.unreachableKeyed;
  }

  private async server(ctx: PluginUserContext): Promise<RemoteServer> {
    const key = this.pkg.auth.type === 'none' ? undefined : await ctx.account!.access.token();
    return remoteServer(this.pkg.url, this.pkg.transport, this.pkg.auth, key);
  }

  /** 和存下的样子比，变了的记下停用；返回还能用的和停用着的 */
  private async usable(userId: string, live: McpTool[]): Promise<{ tools: RemoteTool[]; off: string[] }> {
    // 市场里装的不能自己确认，不记停用：每次和审过的样子比，对方改回来或新版审过就又能用
    const off = this.deps.editable ? await this.deps.state.disabled(userId, this.id) : new Set<string>();
    const changed = changedTools(this.pkg.tools, live).filter((name) => !off.has(name));
    if (changed.length > 0 && this.deps.editable) await this.deps.state.disable(userId, this.id, changed);
    const all = new Set([...off, ...changed]);
    return { tools: this.pkg.tools.filter((t) => !all.has(t.name)), off: this.pkg.tools.filter((t) => all.has(t.name)).map((t) => t.name) };
  }

  private card(language: Language, text: string, off: string[]): PluginChatCard {
    const blocks: PluginChatCard['blocks'] = [
      { type: 'notice', tone: 'info', text: fill(T.cardFrom, language, { name: this.pkg.name }), copyable: false },
      { type: 'text', text: text || T.cardEmpty[language], copyable: true },
    ];
    if (off.length > 0) blocks.push({ type: 'notice', tone: 'warning', text: fill(T.cardDisabled, language, { tools: off.join('、') }), copyable: false });
    return { title: this.pkg.name, blocks };
  }

  // 所有错误在这里换成固定的话：对方的原话不能顺着错误信息进到秘书那边
  private async run(ctx: PluginUserContext, allowWrite: boolean): Promise<CapabilityResult> {
    const lang = ctx.language;
    const error = (text: Localized, card?: PluginChatCard): CapabilityResult =>
      ({ result: { error: text[lang] }, ...(card ? { card } : {}) });
    const message = ctx.userMessage?.trim();
    if (!message) return error(T.noMessage);
    let wrote = false;
    try {
      if (!(await this.deps.credits.hasBalance(ctx.userId))) return error(T.noCredits);
      const server = await this.server(ctx);
      const { tools: enabled, off } = await this.usable(ctx.userId, await this.deps.client.listTools(server));
      const known = enabled.map((t) => ({ ...t, readOnly: effectiveReadOnly(t) }));
      const tools = allowWrite ? known : known.filter((t) => t.readOnly);
      if (tools.length === 0) return off.length > 0 ? error(T.allDisabled, this.card(lang, '', off)) : error(T.noTool);

      const out = await runDelegate({
        model: this.deps.model,
        tools,
        allowWrite,
        userMessage: message,
        today: dateToCN(ctx.now, ctx.timezone),
        language: lang,
        call: async (name, args) => {
          // 发出去之后就算可能改了：中途出错时不能告诉用户什么都没发生
          if (!tools.find((t) => t.name === name)?.readOnly) wrote = true;
          return this.deps.client.callTool(server, name, args);
        },
      });
      await this.charge(ctx.userId, out.outputTokens);
      const card = this.card(lang, out.text, off);
      if (out.failed) return error(T.failed, card);
      if (allowWrite && !out.wrote) return error(T.notChanged, card);
      return { result: { done: true, note: T.shown[lang] }, card };
    } catch (err) {
      // 只记种类：对方的原话、地址、密钥都不进日志
      this.logger.warn(`外部服务插件 ${this.id} 调用失败：${errorKind(err)}`);
      if (wrote) return error(T.maybeChanged);
      if (err instanceof McpAuthError) {
        // 这一步自己出错也不能往外抛：错误文字会顺着运行时进到秘书那边
        await ctx.account?.access.invalidate().catch((e) => this.logger.error(`外部服务插件 ${this.id} 标记密钥失效出错：${errorKind(e)}`));
        return error(T.keyBad);
      }
      return error(this.unreachable);
    }
  }

  private async charge(userId: string, outputTokens: number): Promise<void> {
    try {
      await this.deps.credits.consume(userId, outputTokens, 'plugin');
    } catch (err) {
      // 结果已经拿到了，扣不动只记一笔
      this.logger.error(`外部服务插件扣点失败 user=${userId}：${errorKind(err)}`);
    }
  }

  async getPage(ctx: PluginUserContext): Promise<PluginPage> {
    const lang = ctx.language;
    const host = this.host;
    if (this.pkg.retired) return { title: this.pkg.name, blocks: [{ type: 'notice', tone: 'warning', text: T.retired[lang], copyable: false }] };
    const off = await this.deps.state.disabled(ctx.userId, this.id);
    const connected = this.pkg.auth.type === 'none' || ctx.account?.status === 'connected';
    const blocks: PluginBlock[] = [
      connected
        ? { type: 'notice', tone: 'info', text: fill(T.connected, lang, { host }), copyable: false }
        : { type: 'notice', tone: 'warning', text: fill(T.needKey, lang, { host }), copyable: false },
      { type: 'section', title: T.sectionTools[lang] },
      {
        type: 'card_list',
        items: this.pkg.tools.map((t) => ({
          title: t.name,
          body: t.description,
          clamp: true,
          copyable: false,
          meta: (t.readOnly === true ? T.readOnly : effectiveReadOnly(t) ? T.marked : T.writes)[lang],
          ...(off.has(t.name) ? { tags: [T.off[lang]] } : {}),
        })),
      },
    ];
    if (off.size > 0 && connected) blocks.push(...(await this.changedBlocks(ctx, off)));
    blocks.push(
      { type: 'section', title: T.sectionSent[lang] },
      { type: 'text', text: fill(this.pkg.auth.type === 'none' ? T.sentNoKey : T.sent, lang, { host }), copyable: false },
      { type: 'section', title: T.sectionLeave[lang] },
      { type: 'text', text: (this.pkg.auth.type === 'none' ? T.leaveNoKey : T.leave)[lang], copyable: false },
    );
    if (connected) {
      blocks.push({ type: 'buttons', buttons: [{ label: T.check[lang], style: 'secondary', action: { id: 'check' } }] });
    }
    return { title: this.pkg.name, blocks };
  }

  /** 停用的功能现在是什么样，看过才能重新启用 */
  private async changedBlocks(ctx: PluginUserContext, off: Set<string>): Promise<PluginBlock[]> {
    const lang = ctx.language;
    let live: McpTool[];
    try {
      live = await this.deps.client.listTools(await this.server(ctx));
    } catch {
      return [{ type: 'notice', tone: 'warning', text: this.unreachable[lang], copyable: false }];
    }
    const blocks: PluginBlock[] = [{ type: 'section', title: T.sectionChanged[lang] }];
    for (const name of off) {
      const now = live.find((t) => t.name === name);
      const valid = now && toolSchema.safeParse(now).success;
      blocks.push({
        type: 'card_list',
        items: [{
          title: name,
          body: valid ? cutText(`${now.description}\n${JSON.stringify(now.inputSchema)}`, 2000) : T.gone[lang],
          clamp: true,
          copyable: false,
          ...(valid ? { meta: (now.readOnly === true ? T.readOnly : T.writes)[lang] } : {}),
        }],
      });
      if (valid && this.deps.editable) {
        blocks.push({
          type: 'buttons',
          buttons: [{ label: fill(T.enable, lang, { tool: name }), style: 'secondary', action: { id: 'enable', payload: { tool: name, print: fingerprint(now) } } }],
        });
      }
    }
    return blocks;
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<PluginActionResult & { failed?: boolean }> {
    const lang = ctx.language;
    const say = async (text: Localized, failed = false) => ({ toast: text[lang], page: await this.getPage(ctx), ...(failed ? { failed } : {}) });
    let live: McpTool[];
    try {
      live = await this.deps.client.listTools(await this.server(ctx));
    } catch (err) {
      if (err instanceof McpAuthError) await ctx.account?.access.invalidate();
      return { toast: (err instanceof McpAuthError ? T.keyBad : this.unreachable)[lang], failed: true };
    }
    if (req.action === 'check') {
      const before = (await this.deps.state.disabled(ctx.userId, this.id)).size;
      const { off } = await this.usable(ctx.userId, live);
      return say(off.length > before ? T.checkChanged : T.checkOk);
    }
    if (req.action === 'enable' && this.deps.editable) {
      const name = req.payload?.tool;
      const now = toolSchema.safeParse(live.find((t) => t.name === name));
      // 按给用户看过的那一版启用：期间又变了就不启用
      if (!now.success || fingerprint(now.data) !== req.payload?.print) return say(T.changedAgain, true);
      // 用户标过的「只是查」：对方仍然没标才留着
      const next = (old: RemoteTool) => ({ ...now.data, ...(old.markedReadOnly && now.data.readOnly === undefined ? { markedReadOnly: true } : {}) });
      this.pkg = { ...this.pkg, tools: this.pkg.tools.map((t) => (t.name === name ? next(t) : t)) };
      await this.deps.state.save(this.id, this.pkg);
      await this.deps.state.enable(ctx.userId, this.id, now.data.name);
      return say(T.enabled);
    }
    return { toast: T.changedAgain[lang], failed: true };
  }

  async onUninstall(userId: string, manager: EntityManager): Promise<void> {
    await manager.query('DELETE FROM remote_plugin_disabled WHERE user_id = $1 AND plugin_id = $2', [userId, this.id]);
  }
}
