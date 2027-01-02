import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import type { Language } from '../i18n/language';
import type { PracticePlan } from './goal-plans/practice-plan';

export type PluginKind = 'plugin' | 'plan' | 'recipe';

export const PLUGIN_PROVIDERS = Symbol('PLUGIN_PROVIDERS');

// 给用户看的文字都要有中文和英文，接口按请求语言取一种（见 plugin/catalog「插件文字的语言」）
export interface Localized { zh: string; en: string }

export function pick(text: Localized, language: Language): string {
  return text[language];
}

export interface PluginIcon { glyph: Localized; color: string }

/** 到点提醒，由手机自己响，服务端不推送。times 是 HH:MM，days 里 1 是周一、7 是周日，都从小到大排好；text 可以有几行 */
export interface PluginReminder { times: string[]; days: number[]; text: string }

export interface PluginManifest {
  id: string; name: Localized; icon: PluginIcon; intro: Localized; description: Localized;
  dataLocation: Localized; willDo: Localized[]; cannotDo: Localized[];
  needsAccount: boolean; hasDailyCard: boolean;
  kind?: PluginKind;
  singleLanguage?: Language;
  /** 从插件市场来的：作者名、在不在市场上；reason 是审核下架的原因 */
  market?: { authorName: string; state: 'listed' | 'delisted' | 'blocked'; reason: string | null };
  /** 移出名单以后还存着东西的：只能断开、卸载、删除（见 unavailable.ts） */
  unavailable?: boolean;
  /** 到点提醒，目前只有自建插件有 */
  reminder?: PluginReminder;
  /** 有练习计划：官方的拆解方案都有，自建插件看插件包里有没有 */
  hasPlan?: boolean;
  /** 想开始练时对秘书说的话。只有自建的计划有；官方方案要先答几个问题，没有这一句 */
  planStart?: string;
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date | null;
  scopes: string | null;
}

export interface AccessHandle {
  /** 返回当前可用的访问凭证；离到期不足 5 分钟时先续期（行锁只续一次）；续不上抛 ReauthRequiredError */
  token(): Promise<string>;
  /**
   * 第三方明确说凭证已失效时调用：把连接标记为需要重新连接并清空两份密文（不删用户在第三方的数据）。
   */
  invalidate(): Promise<void>;
}

export interface AccountConnector {
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string;
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>;
  /** 续期凭证失效时抛 ReauthRequiredError（用户自己的应用没了抛 AppGoneError）；网络和对方故障抛别的错。app 只给用自己应用的连接 */
  refresh(refreshToken: string, app?: OwnApp): Promise<TokenSet>;
  /** 有它的：新连接让用户在对方那里建一个自己的应用（见 plugin/account-link） */
  ownApp?: OwnAppSteps;
  /** 首次连接后准备（飞书：建表或复用）；抛错则整个连接作废 */
  onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void>;
}

export interface OwnApp { appId: string; appSecret: string }

export interface DeviceLink { deviceCode: string; link: string; expiresIn: number; interval: number }

/** 建应用、设备码授权、撤销和连上后的准备。对方的答复归到 OwnAppError 的几类里 */
export interface OwnAppSteps {
  beginApp(): Promise<DeviceLink>;
  pollApp(deviceCode: string): Promise<OwnApp>;
  deviceAuth(app: OwnApp): Promise<DeviceLink>;
  pollAuth(app: OwnApp, deviceCode: string): Promise<TokenSet>;
  /** 授权到手的权限够不够用 */
  enough(tokens: TokenSet): boolean;
  revoke(app: OwnApp, token: string): Promise<void>;
  /** 准备数据（飞书：笔记表）。建到一半的记在 draft 里，经 save 落库，重试接着做 */
  setup(ctx: PluginUserContext, accessToken: string, draft: SetupDraft, save: (draft: SetupDraft) => Promise<void>): Promise<void>;
}

export interface SetupDraft { baseToken: string | null; baseUrl: string | null; requestedAt: Date | null }

/** 「填密钥」的账号连接：用户自己去对方网站生成一串密钥，贴进插件页。密钥存进 plugin_connections，
 *  加密方式和授权凭证一样；ctx.account.access.token() 拿到的就是它 */
export interface KeyConnector {
  kind: 'key';
  /** 去哪里拿密钥、分几步、输入框叫什么。两端照着画，不各写一份 */
  guide: { url: string; steps: Localized[]; label: Localized };
  /** 存之前真的调一次。密钥不对抛 ReauthRequiredError；对方连不上抛别的错，两种要让用户分得清 */
  verify(ctx: PluginUserContext, key: string): Promise<void>;
}

export function isKeyConnector(connector: AccountConnector | KeyConnector): connector is KeyConnector {
  return 'kind' in connector && connector.kind === 'key';
}

export interface PluginAccount {
  serviceName: Localized;
  connector: AccountConnector | KeyConnector;
}

export type ConnectionStatus = 'none' | 'connected' | 'needs_reauth';

export interface PluginUserContext {
  userId: string;
  timezone: string;
  language: Language;
  now: Date;
  /** 当前账户是不是测试账户（飞书笔记据此给标题加前缀）；运行时负责填充 */
  isTestAccount?: boolean;
  /** 用户当前这一句话，只在聊天里调用能力时有；外部服务插件的处理模型只看得到它 */
  userMessage?: string;
  /** 只对 provider.account 存在的插件填充；运行时负责填充 */
  account?: { status: ConnectionStatus; access: AccessHandle };
}

export interface CapabilityResult { result: Record<string, unknown>; card?: unknown }

export interface PluginCapability {
  name: string;
  description: Localized;
  // 会不会改动数据（写第三方、改用户的东西）。true 的成功调用在「声称办好」检查里与任务修改工具同等对待
  changesData: boolean;
  // 成功后有写好的东西交给用户（比如一段周报）。秘书这时说"改好了、写好了"是实话，「声称办好」检查里也算办了事
  delivers?: boolean;
  schema: z.ZodObject<z.ZodRawShape>;
  invoke(ctx: PluginUserContext, args: Record<string, unknown>): Promise<CapabilityResult>;
}

export interface PluginActionRequest { action: string; payload?: Record<string, unknown>; text?: string }

export interface PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  /** manifest.needsAccount 为 true 时必须有；注册器校验一致性 */
  readonly account?: PluginAccount;
  /** 能排进日程的练习计划：官方方案、有计划的自建插件才有 */
  readonly practicePlan?: PracticePlan;
  /** 能记笔记的插件。装了两个以上时，秘书要先问记到哪个 */
  readonly savesNotes?: boolean;
  isAvailableTo?(audience: PluginAudience): boolean;
  /** 市场插件还要过这一道才给这个账户（外部服务有自己的开放名单） */
  allowsMarketUser?(userId: string, isTest: boolean): boolean;
  getPage(ctx: PluginUserContext, name: string): Promise<unknown>;
  handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown>;
  /** 这个页面动作记不记使用统计；没有这个方法就都记 */
  countsAction?(action: string): boolean;
  dailyCard?(ctx: PluginUserContext): Promise<unknown>;
  onUninstall(userId: string, manager: EntityManager): Promise<void>;
}

export interface PluginAudience {
  userId: string;
  language: Language;
  /** 这个账户用过的插件编号（现在装着，或任务记着）；由 PluginDirectory 填 */
  usedPluginIds?: ReadonlySet<string>;
}

export function audienceOf(user: { id: string; language: Language }): PluginAudience {
  return { userId: user.id, language: user.language };
}
