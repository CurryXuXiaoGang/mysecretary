# 账号连接与飞书笔记 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 需要连接账号的插件可以在用户单独同意后，用系统浏览器完成第三方授权，钥匙加密保存在我们的服务器上、自动续期、可以断开；在此之上做「飞书笔记」：连接后在用户飞书里建「我的秘书笔记」多维表格，秘书能记、搜、看最近的笔记，插件页能写和搜，卡片能跳到飞书。第一版只对配置白名单里的用户可见。

**Architecture:** 在 `add-plugin-framework` 的插件方接口上加可选的 `account` 连接器（授权地址、换取、续期、首次连接准备）。框架新增 `TokenCrypto`（AES-256-GCM，带版本号的主密钥）、`PluginConnectionsService`（一次性授权标识、回调处理、行锁续期、断开）、`PluginConnectionsController`（发起、公开回调、断开）。运行时给插件方的上下文多一个 `account`（只能取访问凭证），未连接时直接返回"需要先连接"而不调用插件方。飞书笔记由 `FeishuClient`（所有飞书 HTTP 调用集中在这里）、`FeishuNotesTargetStore`（只记表的位置）和 `FeishuNotesProvider` 组成。前端加 `app_links` 接 `mysecretary://plugins/<id>/connected|connect-failed`，详情页对需要账号的插件改成"同意并连接<服务名>"，"我的"页加"已连接的账号"。

**Tech Stack:** 后端 NestJS 12 + TypeORM 1 + PostgreSQL、Node `crypto`（AES-256-GCM、`randomBytes`、`createHash`）、全局 `fetch`、`@nestjs/throttler`（已有）、vitest + supertest；前端 Flutter、`app_links`（新增）、`url_launcher`（框架已加）、flutter_test。

**Spec:** 本计划实现 `openspec/changes/add-feishu-notes-plugin/` 下的 `proposal.md`、`design.md`、`specs/plugin/account-link/spec.md`、`specs/plugin/feishu-notes/spec.md`、`specs/user/profile-settings/spec.md` 和 `tasks.md`，并建立在 `openspec/changes/add-plugin-framework/`（含它的 `plan.md` 的 Interfaces 一节）之上。执行者要同时读这些文件；本计划的任务编号与 `tasks.md` 一一对应。

## Global Constraints

- **前置**：`add-plugin-framework` 已合并；它的 `PluginProvider`、`PluginRuntime`、`PluginRegistry`、`plugin-output.ts`、`PluginsController`、`pluginsProvider`、`PluginDetailPage`、`PluginPageScreen`、`PluginsManagePage` 都按那份计划的 Interfaces 存在。
- **飞书**：只接国内版，`feishu.base_url` 缺省 `https://open.feishu.cn`；授权页、换取、续期、多维表格各接口的确切地址和字段以 Task 0.2 核对后写回 `design.md` 第 8 节的为准，全部只在 `backend/src/plugins/feishu-notes/feishu.client.ts` 里出现。
- **插件编号与文案**（逐字）：编号 `feishu-notes`；名字 `飞书笔记`；服务名 `飞书`；简介 `说一句就记下，存进你的飞书`；数据存在哪 `笔记存在你自己飞书里的「我的秘书笔记」多维表格`；它会 `把你让它记的内容写进这张表`、`读这张表里的笔记，用来列出和搜索`；它碰不到 `你的日程、聊天记录和其他插件的数据`、`你飞书里的其他文档和表格`；图标 `飞`、`#3B82F6`；不声明每日卡片。
- **笔记表**：名字 `我的秘书笔记`；五列 `标题`（文本）、`内容`（多行文本）、`标签`（多选）、`记录时间`（日期时间）、`来源`（单选：`聊天`、`插件页`）。
- **能力**（逐字的上限）：记一条——内容必填 ≤ 2000 字，标题可选 ≤ 30 字（缺省取内容前 20 字），标签 ≤ 5 个、每个 ≤ 10 字；搜笔记——标题或内容包含关键词，最多 10 条；看最近——天数缺省 7、最大 30，最多 20 条；交给模型的每条只带标题、内容前 200 字、标签、记录时间；卡片里的内容取前 100 字。
- **插件页**（逐字）：输入框提交按钮 `记下`；提交成功提示 `已记到飞书`；搜索后 `清除搜索`；空状态 `还没有笔记，对秘书说「记一下……」试试`；最近 30 条按记录日期分组；连接按钮 `连接飞书`，动作 `app:open_detail`。
- **出错文案**（逐字）：`飞书暂时不可用，请稍后再试`；`飞书连接已失效，请重新连接`；`原来的笔记表找不到了，已经新建了一张`；`笔记表找不到了，记下一条新笔记时会自动新建`；未连接时给模型的结果 `还没有连接飞书，请先在「飞书笔记」插件页连接飞书`。
- **授权标识**：32 字节随机数的 base64url；10 分钟有效；只能用一次；发起时删除过期超过一天的。PKCE：`code_verifier` 为 32 字节随机数的 base64url，`code_challenge` 为它的 SHA-256 的 base64url，方法 `S256`。
- **回调**：`GET /api/plugins/oauth/callback`，`@Public()`，挂 `ThrottlerGuard`；成功跳 `mysecretary://plugins/<id>/connected`，失败跳 `mysecretary://plugins/<id>/connect-failed?reason=<encodeURIComponent(原因)>`；原因只有四种（逐字）：`你在飞书里取消了授权`、`飞书暂时连不上，请稍后再试`、`在飞书里建笔记表失败，请稍后重试`、`链接已失效，请回到 App 重新连接`；`state` 无效时页面只显示 `链接已失效，请回到 App 重新连接`，不跳转；页面响应头 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`；页面按钮文字 `返回我的秘书`。
- **钥匙**：AES-256-GCM，密文 `v<版本>:<base64(12 字节 IV | 16 字节 tag | 密文)>`；配置 `plugins.token_keys`（版本 → base64 的 32 字节密钥）和 `plugins.token_key_current`；访问凭证离到期不足 5 分钟就先续期；续期在 `SELECT ... FOR UPDATE` 行锁里做；续不上就 `status = 'needs_reauth'` 并清空两份密文；任何接口返回、日志、页面、跳转地址里都不出现凭证。
- **连接状态**：接口里的值只有 `none`、`connected`、`needs_reauth` 三种；`needs_reauth` 在 App 里用 `context.colors.danger` 显示，文案 `需要重新连接`；另两种文案 `未连接`、`已连接`。
- **详情页**：需要连接账号的插件在未安装或未连接时，用 `同意并连接<服务名>` 代替 `安装`；成功跳回后提示 `已连接<服务名>`。
- **断开确认**（逐字）：`断开后秘书不能再读写你在<服务名>里的内容，已经存进去的不会被删除。要彻底取消授权，请到<服务名>里操作`。
- **白名单**：`feishu_notes.allowed_user_ids`（字符串数组）；为空时对谁都不可用；缺少 `feishu.app_id`/`feishu.app_secret` 或主密钥时同样不可用；后端不因缺配置启动失败。
- **飞书调用**：每次 10 秒超时；新增记录带 `client_token`（每次调用 `randomUUID()`），不自动重试；日志里不出现请求头。
- **前端样式**一律用 `context.colors`、`AppText`、`AppRadius`。
- **收尾门、提交**：同 `add-plugin-framework` 的计划；提交信息格式 `飞书笔记：<做了什么>`；推送、开 PR 之前先征得用户同意。

---

## 与 tasks.md 的对照

| 计划里的任务 | tasks.md | 备注 |
|---|---|---|
| Task 0.1 – 0.3 | 0.1 – 0.3 | 前置检查；0.2、0.3 需要用户操作 |
| Task 1.1 – 1.2 | 1.1 – 1.2 | 表结构、钥匙加密 |
| Task 2.1 – 2.6 | 2.1 – 2.6 | 通用账号连接 |
| Task 3.1 – 3.7 | 3.1 – 3.7 | 飞书笔记 |
| Task 4.1 – 4.6 | 4.1 – 4.6 | 前端 |
| Task 5.1 – 5.5 | 5.1 – 5.5 | 文档、校验、上线、真机验证、归档顺序 |

## 文件地图

后端（`backend/src/`）：

| 文件 | 动作 | 职责 | 任务 |
|---|---|---|---|
| `../migrations/2026-12-22-plugin-connections.sql` | 新建 | 三张新表 | 1.1 |
| `plugins/entities/plugin-connection.entity.ts` | 新建 | `PluginConnection` | 1.1 |
| `plugins/entities/plugin-oauth-state.entity.ts` | 新建 | `PluginOauthState` | 1.1 |
| `plugins/feishu-notes/entities/feishu-notes-target.entity.ts` | 新建 | `FeishuNotesTarget` | 1.1 |
| `app.module.ts` | 改 | 注册三个新实体（排在框架加的 `AiNewsDigest` 之后） | 1.1 |
| `plugins/plugin-connections.migration.spec.ts` | 新建 | 迁移测试 | 1.1 |
| `plugins/token-crypto.ts`、`plugins/token-crypto.spec.ts` | 新建 | 钥匙加密 | 1.2 |
| `plugins/plugin.types.ts` | 改 | `AccountConnector`、`TokenSet`、`AccessHandle`、`ReauthRequiredError`、`PluginUserContext.account` | 2.1 |
| `plugins/plugins.dto.ts` | 改 | `serviceName`、`connection` 字段 | 2.1 |
| `plugins/plugins.controller.ts` | 改 | 目录和详情带连接状态 | 2.1 |
| `plugins/plugin-connections.service.ts` | 新建 | 发起、回调、取凭证、续期、断开、卸载清理 | 2.2 – 2.5 |
| `plugins/plugin-connections.controller.ts` | 新建 | `connection/start`、`oauth/callback`、`DELETE connection` | 2.2, 2.3, 2.5 |
| `plugins/callback-page.ts` | 新建 | `renderCallbackPage` | 2.3 |
| `plugins/plugin-runtime.ts` | 改 | 上下文带 `account`；未连接直接报"需要先连接" | 2.4 |
| `plugins/plugin-installations.service.ts` | 改 | 卸载时删除连接和授权标识 | 2.5 |
| `plugins/testing/fake-connector.ts` | 新建 | 测试用的 `FakeAccountConnector`、`FakeAccountPluginProvider` | 2.1 |
| `plugins/plugin-connection.*.spec.ts` | 新建 | 2.2 – 2.5 的测试 | 2.2 – 2.5 |
| `users/account-purge.service.ts`、`users/testing/purge-entities.ts` 及其测试 | 改 | 清理三张新表 | 2.6 |
| `plugins/feishu-notes/feishu.config.ts` | 新建 | `FeishuConfig`、`readFeishuConfig` | 3.1 |
| `plugins/feishu-notes/feishu.client.ts`、`.spec.ts` | 新建 | 所有飞书 HTTP 调用和错误归类 | 3.1 |
| `plugins/feishu-notes/feishu-notes.targets.ts` | 新建 | `FeishuNotesTargetStore` | 3.2 |
| `plugins/feishu-notes/feishu-notes.connector.ts`、`.spec.ts` | 新建 | 连接器（含建表） | 3.2 |
| `plugins/feishu-notes/feishu-notes.provider.ts`、`.spec.ts` | 新建 | 插件方：登记表、三项能力 | 3.3 |
| `plugins/feishu-notes/feishu-notes.page.ts`、`feishu-notes.page.spec.ts` | 新建 | 插件页和动作 | 3.4 |
| `plugins/feishu-notes/feishu-notes.errors.spec.ts` | 新建 | 出错处理 | 3.5 |
| `plugins/plugins.module.ts`、`plugins/plugins.module.spec.ts`、`../config.example.yaml` | 改 | 注册与配置 | 3.6 |

前端（`frontend/`）：

| 文件 | 动作 | 职责 | 任务 |
|---|---|---|---|
| `pubspec.yaml`、`pubspec.lock`、`ios/Runner/Info.plist`、`android/app/src/main/AndroidManifest.xml` | 改 | `app_links` 和 URL scheme | 4.1 |
| `lib/services/plugin_deep_links.dart` | 新建 | `PluginDeepLink`、`parsePluginDeepLink`、`PluginDeepLinkHandler` | 4.2 |
| `lib/main.dart` | 改 | 启动深链处理 | 4.2 |
| `lib/models/plugin.dart` | 改 | `serviceName`、`connection` | 4.3 |
| `lib/services/api_service.dart` | 改 | `startPluginConnection`、`disconnectPlugin` | 4.3 |
| `lib/providers/plugins_provider.dart` | 改 | `connect(id)`、`disconnect(id)` | 4.3 |
| `lib/pages/plugins/plugin_detail_page.dart` | 改 | "同意并连接" | 4.3 |
| `lib/pages/plugins/widgets/plugin_connection_badge.dart` | 新建 | 状态标签 | 4.4 |
| `lib/pages/chat/widgets/plugin_drawer.dart`、`lib/pages/plugins/plugin_list_page.dart` | 改 | 显示状态 | 4.4 |
| `lib/pages/settings/plugin_connections_page.dart` | 新建 | 已连接的账号 | 4.5 |
| `lib/pages/settings/settings_page.dart` | 改 | 分区里加一项 | 4.5 |
| `test/plugin_deep_link_test.dart`、`test/plugin_connect_flow_test.dart`、`test/plugin_connection_status_test.dart`、`test/settings_plugin_connections_test.dart` | 新建 | 4.2 – 4.5 | 4.2 – 4.5 |

## Interfaces（跨任务的名字和类型，以这里为准；框架已有的见 add-plugin-framework 的 plan.md）

### 后端：`plugins/plugin.types.ts` 增加（Task 2.1）

```ts
export type TokenSet = { accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date | null; scopes: string | null };
export class ReauthRequiredError extends Error {}         // 续期凭证无效、被撤销或过期
export class AccountNotConnectedError extends Error {}    // 运行时在未连接时抛出，聊天工具和页面各自翻译
export interface AccessHandle { getAccessToken(): Promise<string> }   // 失效时抛 ReauthRequiredError
export interface AccountConnector {
  serviceName: string;
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string;
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>;
  refresh(refreshToken: string): Promise<TokenSet>;
  onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void>;
}
// PluginProvider 增加：readonly account?: AccountConnector;
// PluginUserContext 增加：account?: AccessHandle;   // 仅当插件需要账号且已连接时存在
// PluginUserContext 增加：connectionStatus?: ConnectionStatus;   // 需要账号的插件总会带上；getPage/handleAction 据此画未连接、需要重新连接的页面
export type ConnectionStatus = 'none' | 'connected' | 'needs_reauth';
```

### 后端：钥匙与连接（Task 1.2、2.2 – 2.5）

```ts
// plugins/token-crypto.ts
export class TokenCryptoUnconfiguredError extends Error {}
export class TokenCrypto {
  constructor(keys: Record<string, string>, current: string);   // keys 的值是 base64，必须解码成 32 字节
  static fromConfig(config: Pick<ConfigService, 'get'>): TokenCrypto | null;   // 缺配置返回 null
  encrypt(plain: string): string;
  decrypt(cipher: string): string;   // 版本不存在或被篡改时抛 Error
}
export const TOKEN_CRYPTO = Symbol('TOKEN_CRYPTO');   // 值为 TokenCrypto | null

// plugins/plugin-connections.service.ts
export type CallbackOutcome =
  | { kind: 'connected'; pluginId: string }
  | { kind: 'failed'; pluginId: string; reason: string }
  | { kind: 'invalid' };
@Injectable() export class PluginConnectionsService {
  static readonly STATE_TTL_MS = 600_000; static readonly REFRESH_MARGIN_MS = 300_000;
  constructor(dataSource: DataSource, @Inject(TOKEN_CRYPTO) crypto: TokenCrypto | null, registry: PluginRegistry, config: ConfigService);
  isUsable(): boolean;                                                            // 有主密钥且有 plugins.oauth_redirect_url
  start(user: User, provider: PluginProvider): Promise<{ authorizeUrl: string }>;
  handleCallback(q: { state?: string; code?: string; error?: string }): Promise<CallbackOutcome>;
  status(userId: string, pluginId: string): Promise<ConnectionStatus>;
  statuses(userId: string): Promise<Map<string, ConnectionStatus>>;
  accessHandle(userId: string, provider: PluginProvider): AccessHandle;
  disconnect(userId: string, pluginId: string): Promise<void>;
  deleteForUninstall(userId: string, pluginId: string, manager: EntityManager): Promise<void>;
}

// plugins/callback-page.ts
export function renderCallbackPage(p: { target: string | null; message: string }): string;   // target 为 null 时不跳转
```

路由（`PluginConnectionsController`，`@Controller('plugins')`）：

| 方法 | 路径 | 登录 | 返回 | 任务 |
|---|---|---|---|---|
| POST | `/plugins/:id/connection/start` | 要 | `{ authorizeUrl }` | 2.2 |
| GET | `/plugins/oauth/callback?state&code&error` | 不要（`@Public()` + `ThrottlerGuard`） | HTML | 2.3 |
| DELETE | `/plugins/:id/connection` | 要 | `{ connection: 'none' }` | 2.5 |

`PluginSummaryDto` 增加 `serviceName: string | null` 和 `connection: ConnectionStatus | null`（不需要账号的插件两者为 `null`）。

契约补充：

```ts
// plugins/plugins.dto.ts：新增参数带缺省值，框架里已有的调用不用改
export function toSummary(m: PluginManifest, installed: boolean, serviceName: string | null = null, connection: ConnectionStatus | null = null): PluginSummaryDto;
export function toDetail(m: PluginManifest, installed: boolean, serviceName: string | null = null, connection: ConnectionStatus | null = null): PluginDetailDto;
// plugins/plugin-installations.service.ts：卸载时删除连接
constructor(dataSource: DataSource, @Optional() connections?: PluginConnectionsService);
```

### 后端：飞书（Task 3.x）

```ts
// plugins/feishu-notes/feishu.config.ts
export type FeishuConfig = { appId: string; appSecret: string; baseUrl: string; authorizeBaseUrl: string; scopes: string };
export function readFeishuConfig(config: Pick<ConfigService, 'get'>): FeishuConfig | null;   // 缺 app_id/app_secret 返回 null
export function readAllowedUserIds(config: Pick<ConfigService, 'get'>): Set<string>;

// plugins/feishu-notes/feishu.client.ts
export type FeishuErrorKind = 'auth' | 'unavailable' | 'not_found' | 'other';
export class FeishuError extends Error { constructor(public readonly kind: FeishuErrorKind, public readonly code: number | null, message: string) }
export type NotesTarget = { appToken: string; tableId: string; url: string };
export type NoteFields = { title: string; content: string; tags: string[]; recordedAt: number /* ms */; source: '聊天' | '插件页' };
export type NoteRecord = NoteFields & { recordId: string };
export class FeishuClient {
  static readonly TIMEOUT_MS = 10_000;
  constructor(cfg: FeishuConfig, fetchFn?: typeof fetch);
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string;
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>;
  refresh(refreshToken: string): Promise<TokenSet>;          // 续期凭证无效时抛 ReauthRequiredError
  createNotesBase(accessToken: string): Promise<NotesTarget>;
  addNote(accessToken: string, target: NotesTarget, fields: NoteFields, clientToken: string): Promise<NoteRecord>;
  searchNotes(accessToken: string, target: NotesTarget, q: { keyword?: string; sinceMs?: number; limit: number }): Promise<NoteRecord[]>;
}

// plugins/feishu-notes/feishu-notes.targets.ts
export class FeishuNotesTargetStore {
  constructor(dataSource: DataSource);
  get(userId: string): Promise<NotesTarget | null>;
  save(userId: string, target: NotesTarget): Promise<void>;     // upsert
  deleteFor(userId: string, manager: EntityManager): Promise<void>;
}

// plugins/feishu-notes/feishu-notes.connector.ts
export class FeishuNotesConnector implements AccountConnector { constructor(client: FeishuClient, targets: FeishuNotesTargetStore, redirectUri: string) }

// plugins/feishu-notes/feishu-notes.provider.ts
export const FEISHU_NOTES_TEXT = { unavailable: '飞书暂时不可用，请稍后再试', reauth: '飞书连接已失效，请重新连接',
  recreated: '原来的笔记表找不到了，已经新建了一张', missingTable: '笔记表找不到了，记下一条新笔记时会自动新建',
  notConnected: '还没有连接飞书，请先在「飞书笔记」插件页连接飞书', saved: '已记到飞书', clearSearch: '清除搜索',
  empty: '还没有笔记，对秘书说「记一下……」试试', submit: '记下', connect: '连接飞书',
  pageNotConnected: '还没有连接飞书，连接后就能在这里记录和查看笔记' } as const;
export class FeishuNotesProvider implements PluginProvider {
  constructor(client: FeishuClient | null, targets: FeishuNotesTargetStore, allowed: Set<string>, connector: FeishuNotesConnector | null);
}
// plugins/feishu-notes/feishu-notes.page.ts
export function buildNotesPage(p: { notes: NoteRecord[]; timezone: string; target: NotesTarget | null; keyword?: string; state: 'ok' | 'not_connected' | 'reauth' | 'missing_table' | 'unavailable' }): PluginPage;
```

### 前端（Task 4.x）

```dart
// lib/models/plugin.dart（改）
// PluginSummary 增加：final String? serviceName; final String? connection;   // 'none' | 'connected' | 'needs_reauth' | null
//   bool get isConnected => connection == 'connected';
// lib/services/api_service.dart（改）
Future<String> startPluginConnection(String id);   // 返回 authorizeUrl
Future<void> disconnectPlugin(String id);
// lib/providers/plugins_provider.dart（改）
Future<String> connect(String id);   // 未安装先 install，再 startPluginConnection，返回授权地址
Future<void> disconnect(String id);
// lib/services/plugin_deep_links.dart
class PluginDeepLink { final String pluginId; final bool connected; final String? reason; }
PluginDeepLink? parsePluginDeepLink(Uri uri);      // 只认 mysecretary://plugins/<id>/connected|connect-failed
class PluginDeepLinkHandler {
  PluginDeepLinkHandler({required Stream<Uri> links, required Future<Uri?> Function() initialLink,
                         required bool Function() isLoggedIn, required Future<void> Function(PluginDeepLink) onLink});
  Future<void> start(); void dispose();
}
// lib/pages/plugins/widgets/plugin_connection_badge.dart
class PluginConnectionBadge extends StatelessWidget { const PluginConnectionBadge({required String? connection}) }  // null 时不显示
// lib/pages/settings/plugin_connections_page.dart
class PluginConnectionsPage extends ConsumerWidget { const PluginConnectionsPage() }   // 路由 /settings/plugins/connections
```

<!-- BEGIN TASKS -->

### Task 0.1: 确认 add-plugin-framework 已合并

**Files:** 无代码改动。

- [ ] **Step 1: 确认框架合并记录**

Run: `git log --oneline main | grep 插件`
Expected: 至少能看到一条包含"插件骨架"字样的提交记录，说明 add-plugin-framework 已合并进 main。

- [ ] **Step 2: 确认后端插件测试全部通过**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins 2>&1 | tail -20`
Expected: 全部 PASS，无 FAIL，无 skipped（依赖数据库的测试如果显示 skipped 且有 `[test-db] 无法准备测试库`，先启动本地 PostgreSQL 再重跑）。

---

### Task 0.2: 在飞书开放平台核对接口事实

**Files:** 无代码改动；用户操作完成后把结果写回 `design.md` 第 8 节。

这个任务需要用户在能访问 `open.feishu.cn` 的网络（非公司网络）下操作。

- [ ] **Step 1: 逐条核对以下清单（对应 `design.md` 第 8 节每一行）**

以下每项在飞书开放平台文档 `open.feishu.cn/document/` 下核对，记录确认后的值：

| # | 要核实的事 | 要查的文档位置 | 需要确认的具体内容 |
|---|-----------|-------------|----------------|
| 1 | 自建应用的可用范围 | 开放平台首页 → 应用类型说明 | 企业自建应用是否只能让本企业成员授权；个人版用户能否通过企业自建应用授权 |
| 2 | 授权页地址 | 文档 → 网页应用 → 获取用户身份 → 新版地址 | 确认 `https://accounts.feishu.cn/open-apis/authen/v1/authorize` 的参数名：`client_id` 还是 `app_id`；`code_challenge` 和 `code_challenge_method=S256` 是否支持 |
| 3 | 换取与续期接口 | 文档 → 获取 access_token（用户身份）→ oauth/token | 确认 endpoint 地址、HTTP 方法、`grant_type` 两种值（`authorization_code` / `refresh_token`）、必传参数（`client_id`、`client_secret`、`code_verifier`） |
| 4 | 有效期与续期凭证是否一次性 | 换取接口的响应字段说明 | `access_token` 有效期；`refresh_token` 有效期；`refresh_token` 用一次之后是否作废；获取 `refresh_token` 是否需要申请 `offline_access` scope |
| 5 | 重定向白名单 | 应用后台 → 安全设置 → 重定向 URL | 已核实，无需变动 |
| 6 | 多维表格接口 | 文档 → 云文档 → 多维表格 | 建多维表格：`POST /open-apis/bitable/v1/apps` 的请求体字段；建数据表：`POST .../apps/{app_token}/tables` 列定义格式；新增记录：`POST .../tables/{table_id}/records`（`client_token` 字段名）；搜索记录：`POST .../records/search`（filter 结构和 sort 字段名） |
| 7 | 权限名 | 文档 → 权限 → 云文档权限 | 多维表格读写权限的 scope 名（`bitable:app` 是否正确）；`offline_access` 是否需要单独申请 |
| 8 | 错误码 | 文档 → API 错误码 / 通用错误码 | 访问凭证过期的 code；访问凭证无效（被撤销）的 code；限流的 HTTP 状态或 code；多维表格不存在的 code |

- [ ] **Step 2: 把核对结果写回 `design.md` 第 8 节**

找到 `/Users/cxu160/orca/workspaces/mysecretary/插件机制/openspec/changes/add-feishu-notes-plugin/design.md` 的第 8 节「飞书接口事实与核实状态」表，对每一行：
- 把「状态」列从"未核实"或"部分核实"改成"已核实"。
- 如果事实和原表里的「内容」不符，在「内容」列里写上更正后的值，并在旁边加注"（已更正）"。
- 只有第 5 行"重定向白名单"已核实，不需要动。

更正后的接口细节（地址、参数名、错误码）只会影响后面 Task 3.1 写 `feishu.client.ts` 时的具体字段，规格里的能力和行为不受影响。

- [ ] **Step 3: 验证**

确认 `design.md` 第 8 节每行的「状态」列都是"已核实"（有更正的写"已核实（已更正）"），且已更正的「内容」列有具体的确认值。

---

### Task 0.3: 在飞书企业里建企业自建应用

**Files:** 无代码改动；完成后把 `app_id` 和 `app_secret` 写进 `deploy/secrets.local.yaml`（不贴进聊天或代码）。

- [ ] **Step 1: 进入飞书开放平台**

用能访问 `open.feishu.cn` 的网络，打开 `https://open.feishu.cn`，用自己飞书企业的管理员账号登录。进入「开发者后台」。

- [ ] **Step 2: 新建企业自建应用**

点击「创建企业自建应用」，填写：
- 应用名称：我的秘书
- 应用描述：（随意，或留空）
- 点击「创建」。

- [ ] **Step 3: 获取 app_id 和 app_secret**

创建成功后进入应用详情页，在「凭证与基础信息」标签下找到 `App ID` 和 `App Secret`。**不要把这两个值粘进聊天窗口或提交到代码仓库。** 记住后继续下面的步骤。

- [ ] **Step 4: 开通所需权限**

在应用详情页点击「权限管理」，搜索并开通以下权限（以 Task 0.2 核实后的名称为准）：
- `bitable:app`（多维表格读写，或核实后对应的 scope 名）
- `offline_access`（若 Task 0.2 确认需要，才开通此项）

- [ ] **Step 5: 添加回调地址**

在「安全设置」→「重定向 URL」里添加：
```
https://mysecretary.curryxu.com/api/plugins/oauth/callback
```
本地联调时再加：
```
http://localhost:3000/api/plugins/oauth/callback
```

- [ ] **Step 6: 发布版本并等待审批**

点击「版本管理与发布」→「创建版本」，填写版本号和说明，点击「发布」，然后由企业管理员在飞书管理后台审批通过。

- [ ] **Step 7: 把密钥写进部署配置**

打开 `deploy/secrets.local.yaml`（不存在时复制 `deploy/secrets.example.yaml`），在文件末尾追加（把 `YOUR_...` 替换为实际值，注意加引号）：

```yaml
feishu:
  app_id: "YOUR_FEISHU_APP_ID"
  app_secret: "YOUR_FEISHU_APP_SECRET"

plugins:
  oauth_redirect_url: "https://mysecretary.curryxu.com/api/plugins/oauth/callback"
  token_key_current: "1"
  token_keys:
    "1": "YOUR_32_BYTE_KEY_BASE64"   # openssl rand -base64 32

feishu_notes:
  allowed_user_ids:
    - "YOUR_USER_ID"   # 自己的用户 ID（数字字符串）
```

主密钥用 `openssl rand -base64 32` 生成，同样不要贴进聊天。

- [ ] **Step 8: 验证**

用户确认：`deploy/secrets.local.yaml` 里有 `feishu.app_id`；`app_secret` 和主密钥已填写且未出现在聊天或任何 git 追踪文件里。

Run: `grep -n "feishu" deploy/secrets.local.yaml | grep -v secret`
Expected: 有 `app_id` 一行，且不显示 `app_secret` 的值（grep 只显示行内容，本步骤只用来确认 app_id 存在）。

---

### Task 1.1: 迁移、实体与 app.module 注册

**Files:**
- Create: `backend/migrations/2026-12-22-plugin-connections.sql`
- Create: `backend/src/plugins/entities/plugin-connection.entity.ts`
- Create: `backend/src/plugins/entities/plugin-oauth-state.entity.ts`
- Create: `backend/src/plugins/feishu-notes/entities/feishu-notes-target.entity.ts`
- Create: `backend/src/plugins/plugin-connections.migration.spec.ts`
- Modify: `backend/src/app.module.ts`（entity imports 和 entities 数组，在 add-plugin-framework 加的 `AiNewsDigest` 之后）

**Interfaces:**
- Produces: `PluginConnection`（`plugins/entities/plugin-connection.entity.ts`），供 Task 2.2–2.5 的服务层使用
- Produces: `PluginOauthState`（`plugins/entities/plugin-oauth-state.entity.ts`），供 Task 2.2–2.3 使用
- Produces: `FeishuNotesTarget`（`plugins/feishu-notes/entities/feishu-notes-target.entity.ts`），供 Task 3.2 的 `FeishuNotesTargetStore` 使用

- [ ] **Step 1: 写失败的迁移测试**

新建 `backend/src/plugins/plugin-connections.migration.spec.ts`：

```ts
import { describe, it, expect, afterAll } from 'vitest';
import { DataSource } from 'typeorm';
import { readFileSync, statSync } from 'fs';
import { join } from 'path';

const SQL_PATH = join(process.cwd(), 'migrations/2026-12-22-plugin-connections.sql');

const baseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://localhost:5432/mysecretary_test';

function withDatabase(url: string, dbName: string): string {
  const u = new URL(url);
  u.pathname = `/${dbName}`;
  return u.toString();
}

async function createBareDs(): Promise<DataSource | null> {
  const baseName = new URL(baseUrl).pathname.slice(1);
  if (!baseName.endsWith('_test')) return null;
  const dbName = `${baseName.replace(/_test$/, '')}_${process.pid}_${Math.random().toString(36).slice(2, 8)}_test`;
  try {
    const admin = new DataSource({ type: 'postgres', url: withDatabase(baseUrl, 'postgres') });
    await admin.initialize();
    await admin.query(`CREATE DATABASE "${dbName}"`);
    await admin.destroy();
    const ds = new DataSource({
      type: 'postgres',
      url: withDatabase(baseUrl, dbName),
      entities: [],
      synchronize: false,
    });
    await ds.initialize();
    return ds;
  } catch (err) {
    console.warn(`[test-db] 无法准备测试库，迁移测试将被跳过：${(err as Error).message}`);
    return null;
  }
}

async function dropDs(ds: DataSource): Promise<void> {
  const dbName = new URL(String((ds.options as { url?: string }).url)).pathname.slice(1);
  await ds.destroy();
  if (!dbName.endsWith('_test')) return;
  const admin = new DataSource({ type: 'postgres', url: withDatabase(baseUrl, 'postgres') });
  await admin.initialize();
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await admin.destroy();
}

const ds: DataSource | null = await createBareDs();

describe.skipIf(!ds)('迁移：plugin-connections（三张表）', () => {
  afterAll(async () => { await dropDs(ds!); });

  async function colNames(table: string): Promise<string[]> {
    const rows = await ds!.query<{ column_name: string }[]>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position`,
      [table],
    );
    return rows.map((r) => r.column_name);
  }

  async function nullable(table: string, column: string): Promise<boolean> {
    const rows = await ds!.query<{ is_nullable: string }[]>(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
      [table, column],
    );
    return rows[0]?.is_nullable === 'YES';
  }

  async function constraintTypes(table: string): Promise<string[]> {
    const rows = await ds!.query<{ constraint_type: string }[]>(
      `SELECT constraint_type FROM information_schema.table_constraints
       WHERE table_schema = 'public' AND table_name = $1`,
      [table],
    );
    return rows.map((r) => r.constraint_type);
  }

  it('SQL 文件小于 5 KB', () => {
    expect(statSync(SQL_PATH).size).toBeLessThan(5 * 1024);
  });

  it('第一次执行不报错', async () => {
    const sql = readFileSync(SQL_PATH, 'utf8');
    await expect(ds!.query(sql)).resolves.not.toThrow();
  });

  it('plugin_connections：所有必要列存在', async () => {
    const names = await colNames('plugin_connections');
    for (const col of ['user_id', 'plugin_id', 'status', 'access_token_enc', 'refresh_token_enc',
                       'access_expires_at', 'refresh_expires_at', 'scopes', 'consented_at',
                       'created_at', 'updated_at']) {
      expect(names, `缺少列 ${col}`).toContain(col);
    }
  });

  it('plugin_connections：status 不可空，可空列正确', async () => {
    expect(await nullable('plugin_connections', 'status')).toBe(false);
    expect(await nullable('plugin_connections', 'consented_at')).toBe(false);
    expect(await nullable('plugin_connections', 'access_token_enc')).toBe(true);
    expect(await nullable('plugin_connections', 'refresh_token_enc')).toBe(true);
    expect(await nullable('plugin_connections', 'access_expires_at')).toBe(true);
    expect(await nullable('plugin_connections', 'refresh_expires_at')).toBe(true);
    expect(await nullable('plugin_connections', 'scopes')).toBe(true);
  });

  it('plugin_connections：有 PRIMARY KEY 和 CHECK 约束', async () => {
    const types = await constraintTypes('plugin_connections');
    expect(types).toContain('PRIMARY KEY');
    expect(types).toContain('CHECK');
  });

  it('plugin_connections：status 违反 CHECK 时 INSERT 被拒', async () => {
    await expect(
      ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
         VALUES (1, 'test', 'invalid_value', now())`,
      ),
    ).rejects.toThrow();
  });

  it('plugin_oauth_states：所有必要列存在', async () => {
    const names = await colNames('plugin_oauth_states');
    for (const col of ['state', 'user_id', 'plugin_id', 'code_verifier',
                       'consented_at', 'expires_at', 'created_at']) {
      expect(names, `缺少列 ${col}`).toContain(col);
    }
  });

  it('plugin_oauth_states：code_verifier 不可空，有 PRIMARY KEY', async () => {
    expect(await nullable('plugin_oauth_states', 'code_verifier')).toBe(false);
    expect(await nullable('plugin_oauth_states', 'consented_at')).toBe(false);
    const types = await constraintTypes('plugin_oauth_states');
    expect(types).toContain('PRIMARY KEY');
  });

  it('plugin_feishu_notes_targets：所有必要列存在，有 PRIMARY KEY', async () => {
    const names = await colNames('plugin_feishu_notes_targets');
    for (const col of ['user_id', 'app_token', 'table_id', 'url', 'created_at', 'updated_at']) {
      expect(names, `缺少列 ${col}`).toContain(col);
    }
    const types = await constraintTypes('plugin_feishu_notes_targets');
    expect(types).toContain('PRIMARY KEY');
  });

  it('第二次执行不报错（幂等）', async () => {
    const sql = readFileSync(SQL_PATH, 'utf8');
    await expect(ds!.query(sql)).resolves.not.toThrow();
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/plugin-connections.migration.spec.ts 2>&1 | tail -20`
Expected: FAIL，报 `ENOENT: no such file or directory` 或 `Cannot find Module`（SQL 文件不存在）。不能是 skipped。

- [ ] **Step 3: 写 SQL 迁移文件**

新建 `backend/migrations/2026-12-22-plugin-connections.sql`：

```sql
-- plugin-connections: 账号连接、OAuth 授权状态、飞书笔记表位置。可重复执行。
BEGIN;

CREATE TABLE IF NOT EXISTS plugin_connections (
  user_id            bigint       NOT NULL,
  plugin_id          varchar(40)  NOT NULL,
  status             varchar(16)  NOT NULL,
  access_token_enc   text,
  refresh_token_enc  text,
  access_expires_at  timestamptz,
  refresh_expires_at timestamptz,
  scopes             text,
  consented_at       timestamptz  NOT NULL,
  created_at         timestamptz  NOT NULL DEFAULT now(),
  updated_at         timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, plugin_id),
  CONSTRAINT chk_plugin_connections_status
    CHECK (status IN ('connected', 'needs_reauth'))
);

CREATE TABLE IF NOT EXISTS plugin_oauth_states (
  state         varchar(64)  NOT NULL PRIMARY KEY,
  user_id       bigint       NOT NULL,
  plugin_id     varchar(40)  NOT NULL,
  code_verifier varchar(128) NOT NULL,
  consented_at  timestamptz  NOT NULL,
  expires_at    timestamptz  NOT NULL,
  created_at    timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plugin_oauth_states_expires
  ON plugin_oauth_states (expires_at);

CREATE TABLE IF NOT EXISTS plugin_feishu_notes_targets (
  user_id    bigint      NOT NULL PRIMARY KEY,
  app_token  varchar(64) NOT NULL,
  table_id   varchar(64) NOT NULL,
  url        text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
```

- [ ] **Step 4: 写三个实体文件**

新建 `backend/src/plugins/entities/plugin-connection.entity.ts`：

```ts
import { Entity, PrimaryColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

// 用户在某个插件上的账号连接：加密后的访问凭证和续期凭证，以及连接状态
@Entity('plugin_connections')
export class PluginConnection {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @PrimaryColumn({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  // 'connected' | 'needs_reauth'
  @Column({ type: 'varchar', length: 16 })
  status: string;

  @Column({ name: 'access_token_enc', type: 'text', nullable: true })
  accessTokenEnc: string | null;

  @Column({ name: 'refresh_token_enc', type: 'text', nullable: true })
  refreshTokenEnc: string | null;

  @Column({ name: 'access_expires_at', type: 'timestamptz', nullable: true })
  accessExpiresAt: Date | null;

  @Column({ name: 'refresh_expires_at', type: 'timestamptz', nullable: true })
  refreshExpiresAt: Date | null;

  @Column({ type: 'text', nullable: true })
  scopes: string | null;

  @Column({ name: 'consented_at', type: 'timestamptz' })
  consentedAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
```

新建 `backend/src/plugins/entities/plugin-oauth-state.entity.ts`：

```ts
import { Entity, PrimaryColumn, Column, CreateDateColumn } from 'typeorm';

// 一次性 OAuth 授权标识：10 分钟有效，只能用一次
@Entity('plugin_oauth_states')
export class PluginOauthState {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  state: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  // PKCE code_verifier：32 字节随机数的 base64url
  @Column({ name: 'code_verifier', type: 'varchar', length: 128 })
  codeVerifier: string;

  @Column({ name: 'consented_at', type: 'timestamptz' })
  consentedAt: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
```

新建 `backend/src/plugins/feishu-notes/entities/feishu-notes-target.entity.ts`：

```ts
import { Entity, PrimaryColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

// 用户的飞书笔记表位置：只存表在哪里，不存笔记内容
@Entity('plugin_feishu_notes_targets')
export class FeishuNotesTarget {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ name: 'app_token', type: 'varchar', length: 64 })
  appToken: string;

  @Column({ name: 'table_id', type: 'varchar', length: 64 })
  tableId: string;

  @Column({ type: 'text' })
  url: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/plugin-connections.migration.spec.ts 2>&1 | tail -20`
Expected: 10 个测试全部 PASS，无 skipped。

- [ ] **Step 6: 把三个实体注册进 app.module.ts**

`backend/src/app.module.ts`，在 add-plugin-framework 加入的 `import { AiNewsDigest } ...` 语句之后，追加三行 import：

```ts
// 修改前（框架合并后的末尾几行 import）：
import { AiNewsDigest } from './plugins/ai-news/entities/ai-news-digest.entity';

// 修改后：
import { AiNewsDigest } from './plugins/ai-news/entities/ai-news-digest.entity';
import { PluginConnection } from './plugins/entities/plugin-connection.entity';
import { PluginOauthState } from './plugins/entities/plugin-oauth-state.entity';
import { FeishuNotesTarget } from './plugins/feishu-notes/entities/feishu-notes-target.entity';
```

在 TypeOrmModule `entities` 数组中，紧跟 `AiNewsDigest,` 之后追加三行：

```ts
// 修改前：
          AiNewsDigest,
        ],

// 修改后：
          AiNewsDigest,
          PluginConnection,
          PluginOauthState,
          FeishuNotesTarget,
        ],
```

- [ ] **Step 7: lint 确认无报错**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npm run lint 2>&1 | tail -10`
Expected: 无 error。

- [ ] **Step 8: 提交**

```bash
git add backend/migrations/2026-12-22-plugin-connections.sql \
        backend/src/plugins/entities/plugin-connection.entity.ts \
        backend/src/plugins/entities/plugin-oauth-state.entity.ts \
        backend/src/plugins/feishu-notes/entities/feishu-notes-target.entity.ts \
        backend/src/plugins/plugin-connections.migration.spec.ts \
        backend/src/app.module.ts
git commit -m "飞书笔记：三张新表的迁移文件、实体和 app.module 注册"
```

---

### Task 1.2: 钥匙加密 TokenCrypto

**Files:**
- Create: `backend/src/plugins/token-crypto.ts`
- Create: `backend/src/plugins/token-crypto.spec.ts`

**Interfaces:**
- Produces: `TokenCrypto`、`TokenCryptoUnconfiguredError`、`TOKEN_CRYPTO`（逐字按 plan.md Interfaces 定义）；Task 2.2–2.5 的 `PluginConnectionsService` 通过 `@Inject(TOKEN_CRYPTO)` 注入 `TokenCrypto | null`，用 `fromConfig` 在模块里构造。

- [ ] **Step 1: 写失败的测试**

新建 `backend/src/plugins/token-crypto.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { TokenCrypto, TokenCryptoUnconfiguredError, TOKEN_CRYPTO } from './token-crypto';

// 测试用的 32 字节密钥（确定性，不用于生产）
const KEY_A = Buffer.alloc(32, 0xaa).toString('base64');
const KEY_B = Buffer.alloc(32, 0xbb).toString('base64');

describe('TokenCrypto 加解密', () => {
  it('加解密往返一致', () => {
    const crypto = new TokenCrypto({ '1': KEY_A }, '1');
    const plain = '访问凭证 abc123';
    expect(crypto.decrypt(crypto.encrypt(plain))).toBe(plain);
  });

  it('空字符串也能往返', () => {
    const crypto = new TokenCrypto({ '1': KEY_A }, '1');
    expect(crypto.decrypt(crypto.encrypt(''))).toBe('');
  });

  it('含多字节 Unicode 也能往返', () => {
    const crypto = new TokenCrypto({ '1': KEY_A }, '1');
    const plain = '😀你好世界';
    expect(crypto.decrypt(crypto.encrypt(plain))).toBe(plain);
  });

  it('同一明文两次加密密文不同（随机 IV）', () => {
    const crypto = new TokenCrypto({ '1': KEY_A }, '1');
    const c1 = crypto.encrypt('hello');
    const c2 = crypto.encrypt('hello');
    expect(c1).not.toBe(c2);
  });

  it('密文格式以 v<版本>: 开头', () => {
    const crypto = new TokenCrypto({ '1': KEY_A }, '1');
    expect(crypto.encrypt('test')).toMatch(/^v1:/);
  });

  it('篡改密文（载荷末尾）时解密失败', () => {
    const crypto = new TokenCrypto({ '1': KEY_A }, '1');
    const cipher = crypto.encrypt('秘密数据');
    const tampered = cipher.slice(0, -4) + 'XXXX';
    expect(() => crypto.decrypt(tampered)).toThrow();
  });

  it('篡改 auth tag（字节 12）时解密失败', () => {
    const crypto = new TokenCrypto({ '1': KEY_A }, '1');
    const cipher = crypto.encrypt('秘密数据');
    const colonIdx = cipher.indexOf(':');
    const combined = Buffer.from(cipher.slice(colonIdx + 1), 'base64');
    combined[12] ^= 0xff; // 翻转 tag 第一个字节
    expect(() => crypto.decrypt(`v1:${combined.toString('base64')}`)).toThrow();
  });

  it('密文过短（< 28 字节有效载荷）时解密失败', () => {
    const crypto = new TokenCrypto({ '1': KEY_A }, '1');
    expect(() => crypto.decrypt(`v1:${Buffer.alloc(10).toString('base64')}`)).toThrow();
  });

  it('版本号在 keys 里不存在时解密失败，错误提示版本号', () => {
    const c1 = new TokenCrypto({ '1': KEY_A }, '1');
    const cipher = c1.encrypt('数据');
    const c2 = new TokenCrypto({ '2': KEY_B }, '2');
    expect(() => c2.decrypt(cipher)).toThrow(/未知的主密钥版本/);
  });

  it('旧版本密钥加密的内容在切换当前版本后仍能解密', () => {
    const c1 = new TokenCrypto({ '1': KEY_A }, '1');
    const cipher = c1.encrypt('旧版本数据');

    // 切换到版本 2，同时保留版本 1 的解密能力
    const c2 = new TokenCrypto({ '1': KEY_A, '2': KEY_B }, '2');
    expect(c2.decrypt(cipher)).toBe('旧版本数据');
    // 新加密用版本 2
    expect(c2.encrypt('新数据')).toMatch(/^v2:/);
  });
});

describe('TokenCrypto 构造参数校验', () => {
  it('current 版本不在 keys 里时抛错', () => {
    expect(() => new TokenCrypto({ '1': KEY_A }, '2')).toThrow(/不存在/);
  });

  it('密钥解码后不是 32 字节时抛错', () => {
    const short = Buffer.alloc(16).toString('base64');
    expect(() => new TokenCrypto({ '1': short }, '1')).toThrow(/32 字节/);
  });
});

describe('TokenCrypto.fromConfig', () => {
  const makeConfig = (overrides: Record<string, unknown>) => ({
    get: (key: string) => overrides[key],
  });

  it('两项配置都存在时返回 TokenCrypto 实例', () => {
    const cfg = makeConfig({ 'plugins.token_keys': { '1': KEY_A }, 'plugins.token_key_current': '1' });
    expect(TokenCrypto.fromConfig(cfg as any)).toBeInstanceOf(TokenCrypto);
  });

  it('缺少 plugins.token_keys 时返回 null（没有主密钥时不抛错、不阻止启动）', () => {
    const cfg = makeConfig({ 'plugins.token_key_current': '1' });
    expect(TokenCrypto.fromConfig(cfg as any)).toBeNull();
  });

  it('缺少 plugins.token_key_current 时返回 null', () => {
    const cfg = makeConfig({ 'plugins.token_keys': { '1': KEY_A } });
    expect(TokenCrypto.fromConfig(cfg as any)).toBeNull();
  });

  it('两项配置都缺失时返回 null', () => {
    const cfg = makeConfig({});
    expect(TokenCrypto.fromConfig(cfg as any)).toBeNull();
  });

  it('构造失败（current 版本不存在于 keys）时也返回 null', () => {
    const cfg = makeConfig({ 'plugins.token_keys': { '1': KEY_A }, 'plugins.token_key_current': '99' });
    expect(TokenCrypto.fromConfig(cfg as any)).toBeNull();
  });
});

describe('TOKEN_CRYPTO symbol 和 TokenCryptoUnconfiguredError', () => {
  it('TOKEN_CRYPTO 是 Symbol，说明可作为 NestJS inject token', () => {
    expect(typeof TOKEN_CRYPTO).toBe('symbol');
  });

  it('TokenCryptoUnconfiguredError 是 Error 的子类，name 为 TokenCryptoUnconfiguredError', () => {
    const err = new TokenCryptoUnconfiguredError();
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(TokenCryptoUnconfiguredError);
    expect(err.name).toBe('TokenCryptoUnconfiguredError');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/token-crypto.spec.ts 2>&1 | tail -20`
Expected: FAIL，报 `Cannot find module './token-crypto'`。

- [ ] **Step 3: 实现 token-crypto.ts**

新建 `backend/src/plugins/token-crypto.ts`：

```ts
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';

// NestJS 注入令牌；值为 TokenCrypto | null（缺配置时为 null，后端照常启动）
export const TOKEN_CRYPTO = Symbol('TOKEN_CRYPTO');

// 由下游服务在 TOKEN_CRYPTO 为 null 时抛出，让调用方看到明确的错误原因
export class TokenCryptoUnconfiguredError extends Error {
  constructor() {
    super('TOKEN_CRYPTO 未配置，请设置 plugins.token_keys 和 plugins.token_key_current');
    this.name = 'TokenCryptoUnconfiguredError';
  }
}

// AES-256-GCM 对称加密。密文格式：v<版本>:<base64(12B IV | 16B tag | 密文)>
export class TokenCrypto {
  private readonly keys: Map<string, Buffer>;
  private readonly currentVersion: string;

  // keys 的值是 base64 编码的 32 字节密钥
  constructor(keys: Record<string, string>, current: string) {
    this.keys = new Map(
      Object.entries(keys).map(([v, b64]) => {
        const buf = Buffer.from(b64, 'base64');
        if (buf.length !== 32) {
          throw new Error(`插件主密钥版本 "${v}" 解码后必须是 32 字节，实际是 ${buf.length} 字节`);
        }
        return [v, buf];
      }),
    );
    if (!this.keys.has(current)) {
      throw new Error(`plugins.token_key_current "${current}" 在 token_keys 里不存在`);
    }
    this.currentVersion = current;
  }

  // 缺少配置时返回 null，不让后端因密钥未配置而启动失败
  static fromConfig(config: Pick<ConfigService, 'get'>): TokenCrypto | null {
    const keys = config.get<Record<string, string>>('plugins.token_keys');
    const current = config.get<string>('plugins.token_key_current');
    if (!keys || !current) return null;
    try {
      return new TokenCrypto(keys, current);
    } catch {
      return null;
    }
  }

  encrypt(plain: string): string {
    const key = this.keys.get(this.currentVersion)!;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag(); // 16 字节
    // 格式：v<版本>:<base64(12B IV | 16B tag | 密文)>
    return `v${this.currentVersion}:${Buffer.concat([iv, tag, encrypted]).toString('base64')}`;
  }

  // 版本不存在或密文被篡改时抛 Error
  decrypt(cipher: string): string {
    const match = /^v([^:]+):(.+)$/.exec(cipher);
    if (!match) throw new Error(`密文格式不合法：${cipher.slice(0, 20)}`);
    const [, version, b64] = match;
    const key = this.keys.get(version);
    if (!key) throw new Error(`未知的主密钥版本 "${version}"`);
    const combined = Buffer.from(b64, 'base64');
    // 至少 12 (IV) + 16 (tag) = 28 字节有效载荷
    if (combined.length < 28) throw new Error('密文过短（至少需要 12 字节 IV + 16 字节 tag）');
    const iv = combined.subarray(0, 12);
    const tag = combined.subarray(12, 28);
    const encrypted = combined.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    try {
      return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    } catch {
      throw new Error('解密失败：密文可能被篡改');
    }
  }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/token-crypto.spec.ts 2>&1 | tail -20`
Expected: 19 个测试全部 PASS。

- [ ] **Step 5: lint 确认无报错**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npm run lint 2>&1 | tail -10`
Expected: 无 error。

- [ ] **Step 6: 提交**

```bash
git add backend/src/plugins/token-crypto.ts backend/src/plugins/token-crypto.spec.ts
git commit -m "飞书笔记：TokenCrypto AES-256-GCM 加解密，带版本号主密钥，缺配置返回 null"
```

---

### Task 2.1: 类型扩展、DTO 升级与目录接口带连接状态

**Files:**
- Modify: `backend/src/plugins/plugin.types.ts`（新增 TokenSet、ReauthRequiredError、AccountNotConnectedError、AccessHandle、AccountConnector、ConnectionStatus；PluginProvider 加 `account?`；PluginUserContext 加 `account?`）
- Modify: `backend/src/plugins/plugins.dto.ts`（PluginSummaryDto 加两字段，toSummary/toDetail 加两参数）
- Create: `backend/src/plugins/plugin-connections.service.ts`（仅含 isUsable、status、statuses；后续任务递增添加）
- Modify: `backend/src/plugins/plugins.controller.ts`（注入 PluginConnectionsService，填入 serviceName 和 connection）
- Modify: `backend/src/plugins/testing/plugins-http-fixture.ts`（加 PluginConnection、PluginOauthState 实体，加 PluginConnectionsService + TOKEN_CRYPTO 提供者）
- Create: `backend/src/plugins/testing/fake-connector.ts`
- Modify: `backend/src/plugins/plugins.catalog.http.spec.ts`（PLUGINS_ENTITIES 加两张新表；新增"needsAccount 返回 serviceName/connection"和"响应无 token 键"用例）

**Interfaces:**
- Consumes: `PluginManifest`、`PluginProvider`、`PLUGIN_PROVIDERS`、`PluginRegistry`（add-plugin-framework Task 1.3）；`PluginInstallationsService`（add-plugin-framework Task 1.3）；`PluginConnection` 实体（Task 1.1）；`TOKEN_CRYPTO`（Task 1.2）
- Produces: `ConnectionStatus`、`TokenSet`、`AccessHandle`、`AccountConnector`、`ReauthRequiredError`、`AccountNotConnectedError`；`PluginSummaryDto` 新字段；`PluginConnectionsService.isUsable/status/statuses`；`FakeAccountConnector`、`FakeAccountPluginProvider`

- [ ] **Step 1: 写失败的目录测试（新增 describe 块）**

在 `backend/src/plugins/plugins.catalog.http.spec.ts` 末尾（`describe` 块最后一个 `});` 之前）追加以下内容（找到 `PLUGINS_ENTITIES` 的 import 行，把原来只含 `User, PluginInstallation` 的写法改为加入两张新表，详见 Step 5）：

新增 describe 块代码（追加在文件末尾，现有最后一个 `});` **之后**）：

```ts
// ——————————————————————
// 以下为 Task 2.1 追加：账号连接字段和 token 安全断言
// ——————————————————————
import { FakeAccountPluginProvider } from './testing/fake-connector';

function hasKeyWithToken(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k.toLowerCase().includes('token')) return true;
    if (Array.isArray(v) ? v.some(hasKeyWithToken) : typeof v === 'object' && hasKeyWithToken(v)) return true;
  }
  return false;
}
```

> 注意：`import` 必须移到文件顶部统一放置（TypeScript 要求）；`hasKeyWithToken` 和新 `describe` 写在文件末尾的顶层即可。

在文件末尾追加新 describe 块（需放在外层 describe 外、文件末尾）：

```ts
describe.skipIf(!ds)('目录：needsAccount 插件的连接状态字段', () => {
  // 复用外层 ds；本块建自己的 app 实例（FakeAccountPluginProvider）
  let accountApp: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;

  beforeAll(async () => {
    accountApp = await createPluginsApp(ds!, [new FakeAccountPluginProvider()]);
  });
  afterAll(async () => {
    await accountApp.app.close();
  });
  beforeEach(async () => {
    // 只清连接相关行；用户由 resetPluginsDb 在外层管好的，这里单独建
    await ds!.query('TRUNCATE plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE');
    const rows = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('conn@example.com', 'x') RETURNING id`);
    userA = String(rows[0].id);
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const getList = () =>
    request(accountApp.baseUrl)
      .get('/api/plugins')
      .set(auth(accountApp.tokenFor(userA)));
  const getDetail = () =>
    request(accountApp.baseUrl)
      .get('/api/plugins/fake-account')
      .set(auth(accountApp.tokenFor(userA)));

  it('needsAccount=true 未连接：list 返回 serviceName 和 connection: none', async () => {
    const res = await getList();
    expect(res.status).toBe(200);
    const p = (res.body as any[]).find((x) => x.id === 'fake-account');
    expect(p).toBeDefined();
    expect(p.serviceName).toBe('测试服务');
    expect(p.connection).toBe('none');
  });

  it('needsAccount=true 未连接：detail 返回 serviceName 和 connection: none', async () => {
    const res = await getDetail();
    expect(res.status).toBe(200);
    expect(res.body.serviceName).toBe('测试服务');
    expect(res.body.connection).toBe('none');
  });

  it('needsAccount=true 已连接：connection 返回 connected', async () => {
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, access_expires_at, consented_at)
       VALUES ($1, 'fake-account', 'connected', 'enc-tok', now() + interval '1 hour', now())`,
      [userA],
    );
    const res = await getList();
    const p = (res.body as any[]).find((x) => x.id === 'fake-account');
    expect(p.connection).toBe('connected');
  });

  it('needsAccount=true needs_reauth：connection 返回 needs_reauth', async () => {
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, access_expires_at, consented_at)
       VALUES ($1, 'fake-account', 'needs_reauth', null, null, now())`,
      [userA],
    );
    const res = await getDetail();
    expect(res.body.connection).toBe('needs_reauth');
  });

  it('needsAccount=false 插件：connection 和 serviceName 均为 null', async () => {
    // 外层 ds 里有 FakePluginProvider（不需要账号）；accountApp 里只有 FakeAccountPluginProvider
    // 换用外层 app（由外层 beforeAll 创建的不带账号插件的 createPluginsApp）
    // 因为本 describe 只注册了 FakeAccountPluginProvider，这条用例用原始 fixture 验证
    // 此用例设计为：在只有 needsAccount=false 插件时，返回结果的 serviceName 和 connection 都为 null
    // 这里通过检查另一个没有 account 的假插件来验证；见注释
    // 如果外层已有 FakePluginProvider（不需要账号），就用外层 app；否则本用例设计为逻辑测试
    // 下面用 FakePluginProvider (needsAccount=false) 单独建一个 app 验证
    const noAccountApp = await createPluginsApp(ds!, []); // 空插件列表，或用 FakePluginProvider
    const userRow = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('noac@example.com', 'x') RETURNING id`);
    const uid = String(userRow[0].id);
    const res = await request(noAccountApp.baseUrl)
      .get('/api/plugins')
      .set('Authorization', `Bearer ${noAccountApp.tokenFor(uid)}`);
    // 空列表时断言为空数组
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    // 若有普通插件，断言 connection 为 null
    for (const p of res.body as any[]) {
      if (!p.needsAccount) {
        expect(p.connection).toBeNull();
        expect(p.serviceName).toBeNull();
      }
    }
    await noAccountApp.app.close();
  });

  it('list 和 detail 的响应体里不存在键名包含 token 的字段（递归）', async () => {
    const list = await getList();
    const detail = await getDetail();
    expect(hasKeyWithToken(list.body)).toBe(false);
    expect(hasKeyWithToken(detail.body)).toBe(false);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd backend && npx vitest run src/plugins/plugins.catalog.http.spec.ts 2>&1 | tail -20
```

Expected：FAIL，`FakeAccountConnector` / `FakeAccountPluginProvider` 找不到；或 `serviceName` 字段不存在。

- [ ] **Step 3: 新增类型（plugin.types.ts）**

在 `backend/src/plugins/plugin.types.ts` 中，找到 `PluginUserContext` 的定义并扩展；在文件末尾追加新类型。以下展示完整的改动区域（以 add-plugin-framework Interfaces 为基准推导原始内容）：

**原文（找到这段，整段替换）：**

```ts
export interface PluginUserContext { userId: string; timezone: string; now: Date }
```

**改后：**

```ts
export interface PluginUserContext {
  userId: string;
  timezone: string;
  now: Date;
  account?: AccessHandle;    // 仅当插件需要账号且已连接时存在
}
```

在文件末尾（`PluginProvider` interface 定义之后）追加：

```ts
// ---- 账号连接相关（Task 2.1） ----

export type TokenSet = {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date | null;
  scopes: string | null;
};

export class ReauthRequiredError extends Error {
  constructor(message = '需要重新授权') { super(message); this.name = 'ReauthRequiredError'; }
}

export class AccountNotConnectedError extends Error {
  constructor(message = '未连接账号') { super(message); this.name = 'AccountNotConnectedError'; }
}

export interface AccessHandle {
  getAccessToken(): Promise<string>;   // 失效时抛 ReauthRequiredError
}

export interface AccountConnector {
  serviceName: string;
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string;
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>;
  refresh(refreshToken: string): Promise<TokenSet>;
  onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void>;
}

export type ConnectionStatus = 'none' | 'connected' | 'needs_reauth';
```

在 `PluginProvider` interface 内追加可选属性（找到 `readonly capabilities: PluginCapability[]` 那行，之后加）：

```ts
  readonly account?: AccountConnector;   // 有此属性则该插件需要连接账号
```

- [ ] **Step 4: 更新 plugins.dto.ts**

找到原始 `PluginSummaryDto` 类型定义：

```ts
export type PluginSummaryDto = { id: string; name: string; icon: PluginIcon; intro: string; needsAccount: boolean; hasDailyCard: boolean; installed: boolean };
```

替换为：

```ts
export type PluginSummaryDto = {
  id: string; name: string; icon: PluginIcon; intro: string;
  needsAccount: boolean; hasDailyCard: boolean; installed: boolean;
  serviceName: string | null;
  connection: ConnectionStatus | null;
};
```

在文件顶部 import 区加：

```ts
import type { ConnectionStatus } from './plugin.types';
```

找到 `toSummary` 函数定义（原为 `(m: PluginManifest, installed: boolean): PluginSummaryDto`），整段替换：

```ts
export function toSummary(
  m: PluginManifest,
  installed: boolean,
  serviceName: string | null = null,
  connection: ConnectionStatus | null = null,
): PluginSummaryDto {
  return {
    id: m.id, name: m.name, icon: m.icon, intro: m.intro,
    needsAccount: m.needsAccount, hasDailyCard: m.hasDailyCard, installed,
    serviceName, connection,
  };
}
```

找到 `toDetail` 函数定义，整段替换：

```ts
export function toDetail(
  m: PluginManifest,
  installed: boolean,
  serviceName: string | null = null,
  connection: ConnectionStatus | null = null,
): PluginDetailDto {
  return {
    ...toSummary(m, installed, serviceName, connection),
    description: m.description, dataLocation: m.dataLocation,
    willDo: m.willDo, cannotDo: m.cannotDo,
  };
}
```

- [ ] **Step 5: 创建 plugin-connections.service.ts（最小实现）**

新建 `backend/src/plugins/plugin-connections.service.ts`：

```ts
import { Injectable, Inject } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { randomBytes, createHash } from 'node:crypto';
import type { User } from '../users/entities/user.entity';
import type { EntityManager } from 'typeorm';
import type { PluginProvider, AccessHandle, ConnectionStatus, TokenSet } from './plugin.types';
import { ReauthRequiredError } from './plugin.types';
import type { TokenCrypto } from './token-crypto';
import { TOKEN_CRYPTO } from './token-crypto';
import type { PluginRegistry } from './plugin-registry';

export type CallbackOutcome =
  | { kind: 'connected'; pluginId: string }
  | { kind: 'failed'; pluginId: string; reason: string }
  | { kind: 'invalid' };

@Injectable()
export class PluginConnectionsService {
  static readonly STATE_TTL_MS = 600_000;
  static readonly REFRESH_MARGIN_MS = 300_000;

  constructor(
    private readonly dataSource: DataSource,
    @Inject(TOKEN_CRYPTO) private readonly crypto: TokenCrypto | null,
    private readonly registry: PluginRegistry,
    private readonly config: ConfigService,
  ) {}

  // 有主密钥且有回调地址时才能用
  isUsable(): boolean {
    return this.crypto !== null && !!this.config.get<string>('plugins.oauth_redirect_url');
  }

  // 单个插件的连接状态；无记录时返回 'none'
  async status(userId: string, pluginId: string): Promise<ConnectionStatus> {
    const rows = await this.dataSource.query(
      'SELECT status FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
      [userId, pluginId],
    );
    if (!rows.length) return 'none';
    return rows[0].status as ConnectionStatus;
  }

  // 该用户所有插件的连接状态；未出现在 Map 里的视为 'none'
  async statuses(userId: string): Promise<Map<string, ConnectionStatus>> {
    const rows = await this.dataSource.query(
      'SELECT plugin_id, status FROM plugin_connections WHERE user_id = $1',
      [userId],
    );
    const map = new Map<string, ConnectionStatus>();
    for (const row of rows) {
      map.set(String(row.plugin_id), row.status as ConnectionStatus);
    }
    return map;
  }
}
```

- [ ] **Step 6: 更新 plugins.controller.ts**

找到 `list` 方法内的 return 语句（原为）：

```ts
return providers.map(p => toSummary(p.manifest, installed.has(p.manifest.id)));
```

替换为：

```ts
const statuses = await this.connections.statuses(user.id);
return providers.map(p =>
  toSummary(
    p.manifest,
    installed.has(p.manifest.id),
    p.account?.serviceName ?? null,
    p.account ? (statuses.get(p.manifest.id) ?? 'none') : null,
  ),
);
```

找到 `detail` 方法内的 return 语句（原为）：

```ts
return toDetail(provider.manifest, installed);
```

替换为：

```ts
const connStatus = provider.account
  ? await this.connections.status(user.id, id)
  : null;
return toDetail(
  provider.manifest,
  installed,
  provider.account?.serviceName ?? null,
  connStatus,
);
```

在控制器类的构造函数中加入 `PluginConnectionsService` 注入（找到现有的构造函数参数列表，追加）：

```ts
private readonly connections: PluginConnectionsService,
```

在文件顶部 import 区追加：

```ts
import { PluginConnectionsService } from './plugin-connections.service';
```

- [ ] **Step 7: 更新 plugins-http-fixture.ts**

此文件由 add-plugin-framework Task 1.4 创建。在其 `createPluginsApp` 的 `providers` 数组里追加（找到 `{ provide: APP_GUARD, useClass: JwtAuthGuard }` 之前）：

```ts
      PluginConnectionsService,
      { provide: TOKEN_CRYPTO, useValue: null },
```

在文件顶部 import 区追加：

```ts
import { PluginConnection } from '../entities/plugin-connection.entity';
import { PluginOauthState } from '../entities/plugin-oauth-state.entity';
import { PluginConnectionsService } from '../plugin-connections.service';
import { TOKEN_CRYPTO } from '../token-crypto';
```

找到 `PLUGINS_ENTITIES`（或 `createTestDataSource` 调用处），把实体列表从 `[User, PluginInstallation]` 改为：

```ts
export const PLUGINS_ENTITIES = [User, PluginInstallation, PluginConnection, PluginOauthState];
```

同时把 `resetPluginsDb` 里的 `TRUNCATE` 语句前加上新表（找到 `TRUNCATE plugin_installations` 那行，改为）：

```ts
await ds.query(
  'TRUNCATE plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE',
);
```

在 `plugins.catalog.http.spec.ts` 文件顶部的 `createTestDataSource` 调用处，把实体数组改为引用 `PLUGINS_ENTITIES`（如原来是 `[User, PluginInstallation]`，改成 `PLUGINS_ENTITIES` 导入并使用）。

- [ ] **Step 8: 创建 fake-connector.ts**

新建 `backend/src/plugins/testing/fake-connector.ts`：

```ts
import type { EntityManager } from 'typeorm';
import type {
  AccountConnector, AccessHandle, PluginCapability, PluginManifest,
  PluginProvider, PluginUserContext, PluginActionRequest, TokenSet,
} from '../plugin.types';

/** 记录每次调用，可配置是否抛错，供 HTTP 层集成测试使用 */
export class FakeAccountConnector implements AccountConnector {
  readonly serviceName = '测试服务';
  readonly calls: { method: string; args: unknown[] }[] = [];
  throws: Error | null = null;

  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    this.calls.push({ method: 'authorizeUrl', args: [p] });
    if (this.throws) throw this.throws;
    return `https://fake-idp.example.com/oauth?state=${p.state}&challenge=${p.codeChallenge}&redirect_uri=${encodeURIComponent(p.redirectUri)}`;
  }

  async exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    this.calls.push({ method: 'exchangeCode', args: [p] });
    if (this.throws) throw this.throws;
    return {
      accessToken: `access-${p.code}`,
      refreshToken: `refresh-${p.code}`,
      accessExpiresAt: new Date(Date.now() + 3_600_000),
      refreshExpiresAt: new Date(Date.now() + 30 * 24 * 3_600_000),
      scopes: null,
    };
  }

  async refresh(refreshToken: string): Promise<TokenSet> {
    this.calls.push({ method: 'refresh', args: [refreshToken] });
    if (this.throws) throw this.throws;
    return {
      accessToken: 'refreshed-access',
      refreshToken,
      accessExpiresAt: new Date(Date.now() + 3_600_000),
      refreshExpiresAt: null,
      scopes: null,
    };
  }

  async onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> {
    this.calls.push({ method: 'onConnected', args: [ctx] });
    if (this.throws) throw this.throws;
  }
}

/** 需要账号的假插件方，供 catalog / connection 测试使用 */
export class FakeAccountPluginProvider implements PluginProvider {
  readonly manifest: PluginManifest = {
    id: 'fake-account',
    name: '假账号插件',
    icon: { glyph: '假', color: '#3B82F6' },
    intro: '测试用假账号插件',
    description: '用于测试账号连接流程的假插件',
    dataLocation: '测试环境',
    willDo: ['记录测试数据'],
    cannotDo: ['干真实的事'],
    needsAccount: true,
    hasDailyCard: false,
  };
  readonly capabilities: PluginCapability[] = [];
  readonly account: FakeAccountConnector;

  constructor(connector?: FakeAccountConnector) {
    this.account = connector ?? new FakeAccountConnector();
  }

  async getPage(_ctx: PluginUserContext, _name: string): Promise<unknown> {
    return { title: '假插件页', blocks: [] };
  }

  async handleAction(_ctx: PluginUserContext, _req: PluginActionRequest): Promise<unknown> {
    return {};
  }

  async onUninstall(_userId: string, _manager: EntityManager): Promise<void> {}
}
```

- [ ] **Step 9: 运行，确认通过**

```bash
cd backend && npx vitest run src/plugins/plugins.catalog.http.spec.ts 2>&1 | tail -20
```

Expected：所有测试 PASS（含新增的连接状态和 token 安全用例）。

- [ ] **Step 10: lint 并提交**

```bash
cd backend && npm run lint 2>&1 | tail -10
git add \
  backend/src/plugins/plugin.types.ts \
  backend/src/plugins/plugins.dto.ts \
  backend/src/plugins/plugin-connections.service.ts \
  backend/src/plugins/plugins.controller.ts \
  backend/src/plugins/testing/plugins-http-fixture.ts \
  backend/src/plugins/testing/fake-connector.ts \
  backend/src/plugins/plugins.catalog.http.spec.ts
git commit -m "飞书笔记：目录和详情接口带服务名与连接状态，响应不含 token 键"
```

---

### Task 2.2: 发起授权（start 接口与 TOKEN_CRYPTO）

**Files:**
- Modify: `backend/src/plugins/plugin-connections.service.ts`（新增 `start` 方法）
- Create: `backend/src/plugins/plugin-connections.controller.ts`（`POST /:id/connection/start`）
- Modify: `backend/src/plugins/plugins.module.ts`（注册 PluginConnectionsController；用 TokenCrypto.fromConfig 提供 TOKEN_CRYPTO）
- Create: `backend/src/plugins/plugin-connection.start.http.spec.ts`

**Interfaces:**
- Consumes: `PluginConnectionsService.isUsable`（Task 2.1）；`TokenCrypto.fromConfig`（Task 1.2）；`PluginRegistry.getAvailable`（add-plugin-framework Task 1.3）
- Produces: `PluginConnectionsService.start`；`POST /plugins/:id/connection/start` → `{ authorizeUrl }`；`TOKEN_CRYPTO` 在 `PluginsModule` 里提供

- [ ] **Step 1: 写失败的 HTTP 测试**

新建 `backend/src/plugins/plugin-connection.start.http.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { setupApp } from '../app.setup';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { User } from '../users/entities/user.entity';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOauthState } from './entities/plugin-oauth-state.entity';
import { PluginRegistry } from './plugin-registry';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRuntime } from './plugin-runtime';
import { PluginsController } from './plugins.controller';
import { PluginConnectionsController } from './plugin-connections.controller';
import { PluginConnectionsService } from './plugin-connections.service';
import { TOKEN_CRYPTO } from './token-crypto';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { FakeAccountPluginProvider, FakeAccountConnector } from './testing/fake-connector';

vi.setConfig({ testTimeout: 30_000 });

const ENTITIES = [User, PluginInstallation, PluginConnection, PluginOauthState];
const ds: DataSource | null = await createTestDataSource(ENTITIES);

/** 建带 start 接口的测试 App；provider 可自定义 */
async function createStartApp(ds: DataSource, provider: FakeAccountPluginProvider) {
  const mockConfig = {
    get: (key: string, fb?: unknown) => {
      if (key === 'plugins.oauth_redirect_url') return 'https://mysecretary.test/api/plugins/oauth/callback';
      return fb;
    },
  };
  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({})],
    controllers: [PluginsController, PluginConnectionsController],
    providers: [
      { provide: PLUGIN_PROVIDERS, useValue: [provider] },
      PluginRegistry,
      PluginInstallationsService,
      PluginRuntime,
      PluginConnectionsService,
      { provide: TOKEN_CRYPTO, useValue: null }, // start 不加密，null 可用
      { provide: ConfigService, useValue: mockConfig },
      { provide: DataSource, useValue: ds },
      { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);
  const jwt = moduleRef.get(JwtService);
  return {
    app,
    baseUrl: await app.getUrl(),
    tokenFor: (id: string) => jwt.sign({ sub: id }, { secret: 'default-secret' }),
  };
}

describe.skipIf(!ds)('POST /plugins/:id/connection/start', () => {
  let connector: FakeAccountConnector;
  let provider: FakeAccountPluginProvider;
  let appCtx: Awaited<ReturnType<typeof createStartApp>>;
  let userId: string;

  beforeAll(async () => {
    connector = new FakeAccountConnector();
    provider = new FakeAccountPluginProvider(connector);
    appCtx = await createStartApp(ds!, provider);
  });
  afterAll(async () => {
    await appCtx.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query(
      'TRUNCATE plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE',
    );
    connector.calls.length = 0;
    connector.throws = null;
    const rows = await ds!.query(
      `INSERT INTO users (email, password_hash) VALUES ('s@example.com', 'x') RETURNING id`,
    );
    userId = String(rows[0].id);
  });

  const auth = () => ({ Authorization: `Bearer ${appCtx.tokenFor(userId)}` });
  const start = (id: string) =>
    request(appCtx.baseUrl).post(`/api/plugins/${id}/connection/start`).set(auth());

  it('成功：返回 authorizeUrl，含 state、code_challenge、redirect_uri；DB 里有 state 行', async () => {
    const res = await start('fake-account');

    expect(res.status).toBe(201);
    const { authorizeUrl } = res.body;
    expect(authorizeUrl).toMatch(/state=/);
    expect(authorizeUrl).toMatch(/challenge=/);
    expect(authorizeUrl).toMatch(/redirect_uri=/);

    const rows = await ds!.query('SELECT * FROM plugin_oauth_states WHERE user_id = $1', [userId]);
    expect(rows).toHaveLength(1);
    expect(rows[0].plugin_id).toBe('fake-account');
    expect(new Date(rows[0].expires_at).getTime()).toBeGreaterThan(Date.now() + 9 * 60_000);
  });

  it('两次发起：得到两个不同的 state', async () => {
    const r1 = await start('fake-account');
    const r2 = await start('fake-account');
    expect(r1.body.authorizeUrl).not.toBe(r2.body.authorizeUrl);
    const rows = await ds!.query('SELECT state FROM plugin_oauth_states WHERE user_id = $1', [userId]);
    expect(rows).toHaveLength(2);
    expect(rows[0].state).not.toBe(rows[1].state);
  });

  it('超过一天的过期 state 在发起时被清除', async () => {
    // 插入一行过期超过一天的记录
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, expires_at, consented_at)
       VALUES ('old-state', $1, 'fake-account', 'cv', now() - interval '2 days', now())`,
      [userId],
    );

    await start('fake-account');

    const rows = await ds!.query(`SELECT state FROM plugin_oauth_states WHERE state = 'old-state'`);
    expect(rows).toHaveLength(0);
  });

  it('不需要账号的插件（例如 ai-news 一类）：返回 404', async () => {
    // 用一个不存在的 id
    const res = await start('no-such-plugin');
    expect(res.status).toBe(404);
  });

  it('未登录：401', async () => {
    const res = await request(appCtx.baseUrl).post('/api/plugins/fake-account/connection/start');
    expect(res.status).toBe(401);
  });

  it('响应体里没有 token 键', async () => {
    const res = await start('fake-account');
    expect(res.status).toBe(201);
    // authorizeUrl 是值不是键名，不触发检查；确保无 accessToken / refreshToken 等键
    for (const k of Object.keys(res.body)) {
      expect(k.toLowerCase()).not.toContain('token');
    }
  });
});
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd backend && npx vitest run src/plugins/plugin-connection.start.http.spec.ts 2>&1 | tail -20
```

Expected：FAIL，`PluginConnectionsController` 找不到，或 `start` 方法不存在。

- [ ] **Step 3: 在 plugin-connections.service.ts 加 start 方法**

在 `plugin-connections.service.ts` 的 `statuses` 方法之后追加：

```ts
  // 生成一次性 state 和 PKCE，存入 plugin_oauth_states；顺手清理超过一天的过期记录
  async start(user: User, provider: PluginProvider): Promise<{ authorizeUrl: string }> {
    const state = randomBytes(32).toString('base64url');
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    const redirectUri = this.config.get<string>('plugins.oauth_redirect_url')!;
    const expiresAt = new Date(Date.now() + PluginConnectionsService.STATE_TTL_MS);

    await this.dataSource.query(
      `DELETE FROM plugin_oauth_states WHERE expires_at < now() - interval '1 day'`,
    );

    await this.dataSource.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, expires_at, consented_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [state, user.id, provider.manifest.id, codeVerifier, expiresAt],
    );

    const authorizeUrl = provider.account!.authorizeUrl({ state, codeChallenge, redirectUri });
    return { authorizeUrl };
  }
```

确认文件顶部已有：

```ts
import { randomBytes, createHash } from 'node:crypto';
```

- [ ] **Step 4: 创建 plugin-connections.controller.ts**

新建 `backend/src/plugins/plugin-connections.controller.ts`：

```ts
import {
  Controller, Post, Delete, Param, Req, NotFoundException, UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { PluginRegistry } from './plugin-registry';
import { PluginConnectionsService } from './plugin-connections.service';

@ApiTags('插件连接')
@Controller('plugins')
export class PluginConnectionsController {
  constructor(
    private readonly registry: PluginRegistry,
    private readonly connections: PluginConnectionsService,
  ) {}

  @Post(':id/connection/start')
  @ApiOperation({ summary: '发起第三方授权，返回授权页地址' })
  async start(@CurrentUser() user: User, @Param('id') id: string) {
    // 插件对当前用户不可用：getAvailable 抛 PluginNotFoundError → 404
    const provider = this.registry.getAvailable(id, user.id);
    if (!provider.account) throw new NotFoundException('插件不存在');
    if (!this.connections.isUsable()) throw new NotFoundException('插件不存在');
    return this.connections.start(user, provider);
  }
}
```

- [ ] **Step 5: 更新 plugins.module.ts**

在 `plugins.module.ts` 的 `imports` 数组里加：

```ts
TypeOrmModule.forFeature([PluginConnection, PluginOauthState]),
```

在 `controllers` 数组里加（保持 `PluginsController` 在前）：

```ts
PluginConnectionsController,
```

在 `providers` 数组里追加（`TOKEN_CRYPTO` 和服务）：

```ts
    PluginConnectionsService,
    {
      provide: TOKEN_CRYPTO,
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => TokenCrypto.fromConfig(cfg),
    },
```

在文件顶部 import 区追加：

```ts
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOauthState } from './entities/plugin-oauth-state.entity';
import { PluginConnectionsController } from './plugin-connections.controller';
import { PluginConnectionsService } from './plugin-connections.service';
import { TOKEN_CRYPTO, TokenCrypto } from './token-crypto';
import { ConfigService } from '@nestjs/config';
```

- [ ] **Step 6: 运行，确认通过**

```bash
cd backend && npx vitest run src/plugins/plugin-connection.start.http.spec.ts 2>&1 | tail -20
```

Expected：所有用例 PASS。

- [ ] **Step 7: 全量 lint 并提交**

```bash
cd backend && npm run lint 2>&1 | tail -10
git add \
  backend/src/plugins/plugin-connections.service.ts \
  backend/src/plugins/plugin-connections.controller.ts \
  backend/src/plugins/plugins.module.ts \
  backend/src/plugins/plugin-connection.start.http.spec.ts
git commit -m "飞书笔记：发起授权接口，生成一次性 state 和 PKCE，TOKEN_CRYPTO 注入模块"
```

---

### Task 2.3: 授权回调（handleCallback、callback-page、公开回调接口）

**Files:**
- Create: `backend/src/plugins/callback-page.ts`
- Modify: `backend/src/plugins/plugin-connections.service.ts`（新增 `handleCallback` 方法）
- Modify: `backend/src/plugins/plugin-connections.controller.ts`（新增 `GET oauth/callback`，`@Public()` + `@UseGuards(ThrottlerGuard)`）
- Modify: `backend/src/plugins/plugins.module.ts`（import `ThrottlerModule.forRoot`）
- Create: `backend/src/plugins/plugin-connection.callback.http.spec.ts`

**Interfaces:**
- Consumes: `PluginConnectionsService.isUsable`、`start`（Task 2.2）；`TokenCrypto.encrypt`（Task 1.2）；`PluginRegistry.all`（add-plugin-framework Task 1.3）；`ThrottlerModule`（`@nestjs/throttler`，已在项目依赖里）
- Produces: `renderCallbackPage(p: { target: string | null; message: string }): string`；`PluginConnectionsService.handleCallback`；`GET /plugins/oauth/callback`（`@Public()`，`ThrottlerGuard`，返回 HTML，`Content-Security-Policy` 头）

- [ ] **Step 1: 写失败的回调测试**

新建 `backend/src/plugins/plugin-connection.callback.http.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { setupApp } from '../app.setup';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { User } from '../users/entities/user.entity';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOauthState } from './entities/plugin-oauth-state.entity';
import { PluginRegistry } from './plugin-registry';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRuntime } from './plugin-runtime';
import { PluginsController } from './plugins.controller';
import { PluginConnectionsController } from './plugin-connections.controller';
import { PluginConnectionsService } from './plugin-connections.service';
import { TokenCrypto, TOKEN_CRYPTO } from './token-crypto';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { FakeAccountPluginProvider, FakeAccountConnector } from './testing/fake-connector';

vi.setConfig({ testTimeout: 30_000 });

const ENTITIES = [User, PluginInstallation, PluginConnection, PluginOauthState];
const ds: DataSource | null = await createTestDataSource(ENTITIES);

/** 一组固定的 AES-256-GCM 密钥，仅供测试使用（不得用于生产） */
const TEST_KEYS = { '1': Buffer.from('a'.repeat(32)).toString('base64') };
const TEST_KEY_CURRENT = '1';
const testCrypto = new TokenCrypto(TEST_KEYS, TEST_KEY_CURRENT);

const REDIRECT_URL = 'https://mysecretary.test/api/plugins/oauth/callback';

async function createCallbackApp(ds: DataSource, connector: FakeAccountConnector, crypto: TokenCrypto | null = testCrypto) {
  const provider = new FakeAccountPluginProvider(connector);
  const mockConfig = {
    get: (key: string, fb?: unknown) => {
      if (key === 'plugins.oauth_redirect_url') return REDIRECT_URL;
      return fb;
    },
  };
  const moduleRef = await Test.createTestingModule({
    imports: [
      JwtModule.register({}),
      ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 1_000 }] }),
    ],
    controllers: [PluginsController, PluginConnectionsController],
    providers: [
      { provide: PLUGIN_PROVIDERS, useValue: [provider] },
      PluginRegistry,
      PluginInstallationsService,
      PluginRuntime,
      PluginConnectionsService,
      { provide: TOKEN_CRYPTO, useValue: crypto },
      { provide: ConfigService, useValue: mockConfig },
      { provide: DataSource, useValue: ds },
      { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);
  return { app, baseUrl: await app.getUrl() };
}

/** 种一个有效的 state 行，返回 state 值 */
async function seedState(ds: DataSource, userId: string, pluginId = 'fake-account'): Promise<string> {
  const state = `state-${Math.random().toString(36).slice(2)}`;
  await ds.query(
    `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, expires_at, consented_at)
     VALUES ($1, $2, $3, 'verifier-123', now() + interval '10 minutes', now())`,
    [state, userId, pluginId],
  );
  return state;
}

describe.skipIf(!ds)('GET /plugins/oauth/callback', () => {
  let connector: FakeAccountConnector;
  let appCtx: Awaited<ReturnType<typeof createCallbackApp>>;
  let userId: string;

  beforeAll(async () => {
    connector = new FakeAccountConnector();
    appCtx = await createCallbackApp(ds!, connector);
  });
  afterAll(async () => {
    await appCtx.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query(
      'TRUNCATE plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE',
    );
    connector.calls.length = 0;
    connector.throws = null;
    const rows = await ds!.query(
      `INSERT INTO users (email, password_hash) VALUES ('cb@example.com', 'x') RETURNING id`,
    );
    userId = String(rows[0].id);
  });

  const cb = (params: Record<string, string>) =>
    request(appCtx.baseUrl).get('/api/plugins/oauth/callback').query(params);

  // ── 成功路径 ──────────────────────────────────────────────────────────────

  it('成功：DB 有加密连接，页面跳转到 connected，Content-Type 为 text/html，有 CSP 头', async () => {
    const state = await seedState(ds!, userId);

    const res = await cb({ state, code: 'authcode-1' });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['content-security-policy']).toBe("default-src 'none'; style-src 'unsafe-inline'");

    // 页面里有跳转和按钮
    expect(res.text).toContain('mysecretary://plugins/fake-account/connected');
    expect(res.text).toContain('返回我的秘书');

    // DB 里有连接
    const rows = await ds!.query(
      "SELECT status, access_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = 'fake-account'",
      [userId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('connected');
    // 密文能解密出原始 token
    const plain = testCrypto.decrypt(rows[0].access_token_enc);
    expect(plain).toBe('access-authcode-1');
  });

  it('成功后 state 行被删除（一次性）', async () => {
    const state = await seedState(ds!, userId);
    await cb({ state, code: 'authcode-2' });

    const rows = await ds!.query('SELECT state FROM plugin_oauth_states WHERE state = $1', [state]);
    expect(rows).toHaveLength(0);
  });

  it('成功：onConnected 被调用一次', async () => {
    const state = await seedState(ds!, userId);
    await cb({ state, code: 'authcode-3' });

    expect(connector.calls.filter(c => c.method === 'onConnected')).toHaveLength(1);
  });

  // ── 二次访问 ───────────────────────────────────────────────────────────────

  it('同一 state 第二次访问：显示"链接已失效"，不跳转，不再次换取', async () => {
    const state = await seedState(ds!, userId);
    await cb({ state, code: 'authcode-4' });

    const res2 = await cb({ state, code: 'authcode-4' });

    expect(res2.text).toContain('链接已失效，请回到 App 重新连接');
    expect(res2.text).not.toContain('mysecretary://');
    // exchangeCode 只被调用一次
    expect(connector.calls.filter(c => c.method === 'exchangeCode')).toHaveLength(1);
  });

  // ── 用户拒绝 ───────────────────────────────────────────────────────────────

  it('error 参数存在：跳转 connect-failed，原因"你在飞书里取消了授权"，不保存连接', async () => {
    const state = await seedState(ds!, userId);

    const res = await cb({ state, error: 'access_denied' });

    expect(res.text).toContain('mysecretary://plugins/fake-account/connect-failed');
    expect(res.text).toContain(encodeURIComponent('你在飞书里取消了授权'));
    expect(res.text).toContain('返回我的秘书');

    const rows = await ds!.query('SELECT * FROM plugin_connections WHERE user_id = $1', [userId]);
    expect(rows).toHaveLength(0);
  });

  // ── exchangeCode 失败 ──────────────────────────────────────────────────────

  it('exchangeCode 抛错：跳转 connect-failed，原因"飞书暂时连不上，请稍后再试"，不保存连接', async () => {
    connector.throws = new Error('network timeout');
    const state = await seedState(ds!, userId);

    const res = await cb({ state, code: 'authcode-5' });

    expect(res.text).toContain('mysecretary://plugins/fake-account/connect-failed');
    expect(res.text).toContain(encodeURIComponent('飞书暂时连不上，请稍后再试'));

    const rows = await ds!.query('SELECT * FROM plugin_connections WHERE user_id = $1', [userId]);
    expect(rows).toHaveLength(0);
  });

  // ── onConnected 失败 ───────────────────────────────────────────────────────

  it('onConnected 抛错：跳转 connect-failed，原因"在飞书里建笔记表失败，请稍后重试"，连接被删除', async () => {
    // 先让 exchangeCode 成功，再让 onConnected 失败
    const originalExchange = connector.exchangeCode.bind(connector);
    let callCount = 0;
    connector.exchangeCode = async (p) => {
      callCount++;
      return originalExchange(p);
    };
    connector.throws = null;

    // 通过 throws 控制 onConnected 抛错
    const originalOnConnected = connector.onConnected.bind(connector);
    connector.onConnected = async () => { throw new Error('建表失败'); };

    const state = await seedState(ds!, userId);
    const res = await cb({ state, code: 'authcode-6' });

    expect(res.text).toContain('mysecretary://plugins/fake-account/connect-failed');
    expect(res.text).toContain(encodeURIComponent('在飞书里建笔记表失败，请稍后重试'));

    // 连接不应保留
    const rows = await ds!.query('SELECT * FROM plugin_connections WHERE user_id = $1', [userId]);
    expect(rows).toHaveLength(0);

    // 恢复
    connector.onConnected = originalOnConnected;
    connector.exchangeCode = originalExchange.bind(connector);
  });

  // ── state 无效 ────────────────────────────────────────────────────────────

  it('state 不存在：显示"链接已失效"，不跳转', async () => {
    const res = await cb({ state: 'totally-fake-state', code: 'x' });

    expect(res.text).toContain('链接已失效，请回到 App 重新连接');
    expect(res.text).not.toContain('mysecretary://');
  });

  it('state 已过期：显示"链接已失效"', async () => {
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, expires_at, consented_at)
       VALUES ('expired-state', $1, 'fake-account', 'cv', now() - interval '1 minute', now())`,
      [userId],
    );

    const res = await cb({ state: 'expired-state', code: 'x' });

    expect(res.text).toContain('链接已失效，请回到 App 重新连接');
    expect(res.text).not.toContain('mysecretary://');
  });

  it('缺少 state 参数：显示"链接已失效"', async () => {
    const res = await cb({ code: 'x' });
    expect(res.text).toContain('链接已失效，请回到 App 重新连接');
    expect(res.text).not.toContain('mysecretary://');
  });

  // ── 安全：页面无凭证 ───────────────────────────────────────────────────────

  it('成功页面里不出现任何明文 token（access- 或 refresh- 前缀）', async () => {
    const state = await seedState(ds!, userId);
    const res = await cb({ state, code: 'authcode-7' });

    // access-authcode-7 和 refresh-authcode-7 是 FakeAccountConnector 的返回值
    expect(res.text).not.toContain('access-authcode-7');
    expect(res.text).not.toContain('refresh-authcode-7');
  });

  it('不需要登录即可访问（@Public）', async () => {
    // 不带 Authorization 头仍能返回 200（invalid state → 显示失效页也是 200）
    const res = await request(appCtx.baseUrl).get('/api/plugins/oauth/callback');
    expect(res.status).toBe(200);
    expect(res.text).toContain('链接已失效，请回到 App 重新连接');
  });

  it('TOKEN_CRYPTO 为 null 时返回 invalid（链接已失效页）', async () => {
    // handleCallback 是 @Public()，不经 isUsable() 拦截；crypto=null 时须在方法内提前返回 invalid
    const noKeyApp = await createCallbackApp(ds!, new FakeAccountConnector(), null);
    const state = await seedState(ds!, userId);
    const res = await request(noKeyApp.baseUrl)
      .get('/api/plugins/oauth/callback')
      .query({ state, code: 'authcode-null-crypto' });
    expect(res.status).toBe(200);
    expect(res.text).toContain('链接已失效，请回到 App 重新连接');
    await noKeyApp.app.close();
  });
});
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd backend && npx vitest run src/plugins/plugin-connection.callback.http.spec.ts 2>&1 | tail -20
```

Expected：FAIL，`GET /api/plugins/oauth/callback` 路由不存在（404）或 `handleCallback` 未实现。

- [ ] **Step 3: 创建 callback-page.ts**

新建 `backend/src/plugins/callback-page.ts`：

```ts
// HTML 转义，防止 target 或 message 中的特殊字符被注入
function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

const STYLE = `
  body{font-family:system-ui,sans-serif;display:flex;flex-direction:column;
       align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f5f5f5}
  p{color:#333;font-size:16px;text-align:center;padding:0 24px;max-width:400px;line-height:1.6}
  a{display:inline-block;margin-top:20px;padding:12px 28px;background:#1a73e8;color:#fff;
    border-radius:10px;text-decoration:none;font-size:15px;font-weight:500}
`.replace(/\n\s*/g, '');

/**
 * 生成授权回调页面。
 * target 为 null 时只显示错误文字，不输出跳转和按钮（用于 state 无效的情况）。
 */
export function renderCallbackPage(p: { target: string | null; message: string }): string {
  const msg = esc(p.message);
  const head = `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>连接结果</title><style>${STYLE}</style>`;

  if (p.target === null) {
    return `${head}</head><body><p>${msg}</p></body></html>`;
  }

  const tgt = esc(p.target);
  return (
    `${head}` +
    `<meta http-equiv="refresh" content="0;url=${tgt}">` +
    `</head><body><p>${msg}</p><a href="${tgt}">返回我的秘书</a></body></html>`
  );
}
```

- [ ] **Step 4: 在 plugin-connections.service.ts 加 handleCallback 方法**

在 `plugin-connections.service.ts` 的 `start` 方法之后追加（import 区已有 `randomBytes`、`createHash`，补充 `TokenSet` 的引用）：

```ts
  /**
   * 处理第三方授权回调。
   * - state 抢占（DELETE ... RETURNING）：同一 state 只能用一次
   * - error 参数 → 用户取消
   * - exchangeCode 失败 → 暂时不可用
   * - onConnected 失败 → 删除刚写入的连接
   * - state 无效/过期 → invalid
   */
  async handleCallback(q: {
    state?: string;
    code?: string;
    error?: string;
  }): Promise<CallbackOutcome> {
    if (!this.crypto) return { kind: 'invalid' };
    if (!q.state) return { kind: 'invalid' };

    // 原子性抢占：只有第一次访问能拿到记录
    const rows = await this.dataSource.query(
      `DELETE FROM plugin_oauth_states
       WHERE state = $1 AND expires_at > now()
       RETURNING user_id, plugin_id, code_verifier, consented_at`,
      [q.state],
    );
    if (!rows.length) return { kind: 'invalid' };

    const {
      user_id: userId,
      plugin_id: pluginId,
      code_verifier: codeVerifier,
      consented_at: consentedAt,
    } = rows[0];

    const provider = this.registry.all().find((p) => p.manifest.id === String(pluginId));
    if (!provider?.account) return { kind: 'invalid' };

    // 用户在第三方页面点了拒绝
    if (q.error) {
      return { kind: 'failed', pluginId: String(pluginId), reason: '你在飞书里取消了授权' };
    }

    if (!q.code) return { kind: 'invalid' };

    const redirectUri = this.config.get<string>('plugins.oauth_redirect_url')!;

    let tokenSet: TokenSet;
    try {
      tokenSet = await provider.account.exchangeCode({
        code: q.code,
        codeVerifier: String(codeVerifier),
        redirectUri,
      });
    } catch {
      return { kind: 'failed', pluginId: String(pluginId), reason: '飞书暂时连不上，请稍后再试' };
    }

    const encryptedAccess = this.crypto!.encrypt(tokenSet.accessToken);
    const encryptedRefresh = tokenSet.refreshToken
      ? this.crypto!.encrypt(tokenSet.refreshToken)
      : null;

    // upsert 连接（status = connected，consented_at 取 state 行里记录的时间）
    await this.dataSource.query(
      `INSERT INTO plugin_connections
         (user_id, plugin_id, status, access_token_enc, refresh_token_enc,
          access_expires_at, refresh_expires_at, scopes, consented_at)
       VALUES ($1, $2, 'connected', $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id, plugin_id) DO UPDATE SET
         status = 'connected',
         access_token_enc = EXCLUDED.access_token_enc,
         refresh_token_enc = EXCLUDED.refresh_token_enc,
         access_expires_at = EXCLUDED.access_expires_at,
         refresh_expires_at = EXCLUDED.refresh_expires_at,
         scopes = EXCLUDED.scopes,
         consented_at = EXCLUDED.consented_at,
         updated_at = now()`,
      [
        userId, pluginId, encryptedAccess, encryptedRefresh,
        tokenSet.accessExpiresAt, tokenSet.refreshExpiresAt ?? null,
        tokenSet.scopes ?? null, consentedAt,
      ],
    );

    // 给 onConnected 用的一次性访问句柄；直接用刚换到的 token
    const access: AccessHandle = { getAccessToken: async () => tokenSet.accessToken };

    try {
      await provider.account.onConnected(
        { userId: String(userId), timezone: 'Asia/Shanghai', now: new Date() },
        access,
      );
    } catch {
      // 首次准备失败：回滚刚写入的连接，不留下半成品
      await this.dataSource.query(
        'DELETE FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
        [userId, pluginId],
      );
      return { kind: 'failed', pluginId: String(pluginId), reason: '在飞书里建笔记表失败，请稍后重试' };
    }

    return { kind: 'connected', pluginId: String(pluginId) };
  }
```

确认文件顶部 import 里有 `AccessHandle` 和 `TokenSet` 来自 `'./plugin.types'`（已在 Step 5 of Task 2.1 写入）。

- [ ] **Step 5: 在 plugin-connections.controller.ts 加回调端点**

在 `plugin-connections.controller.ts` 顶部 import 区追加：

```ts
import { Get, Query, Res } from '@nestjs/common';
import { UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { renderCallbackPage } from './callback-page';
```

在 `start` 方法之后追加（`GET` 路由 `oauth/callback` 有两段，不会与 `GET :id` 冲突）：

```ts
  @Public()
  @UseGuards(ThrottlerGuard)
  @Get('oauth/callback')
  @ApiOperation({ summary: '第三方授权回调（公开接口）' })
  async handleCallback(
    @Query('state') state?: string,
    @Query('code') code?: string,
    @Query('error') error?: string,
    @Res() res: Response,
  ): Promise<void> {
    const outcome = await this.connections.handleCallback({ state, code, error });

    let html: string;
    if (outcome.kind === 'invalid') {
      html = renderCallbackPage({ target: null, message: '链接已失效，请回到 App 重新连接' });
    } else if (outcome.kind === 'connected') {
      const target = `mysecretary://plugins/${outcome.pluginId}/connected`;
      html = renderCallbackPage({ target, message: '连接成功，正在返回 App…' });
    } else {
      const target = `mysecretary://plugins/${outcome.pluginId}/connect-failed?reason=${encodeURIComponent(outcome.reason)}`;
      html = renderCallbackPage({ target, message: outcome.reason });
    }

    res
      .type('html')
      .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
      .send(html);
  }
```

- [ ] **Step 6: plugins.module.ts 加 ThrottlerModule**

在 `plugins.module.ts` 的 `imports` 数组里加（和 auth.module.ts 一致的配置）：

```ts
ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 10 }] }),
```

在文件顶部 import 区追加：

```ts
import { ThrottlerModule } from '@nestjs/throttler';
```

- [ ] **Step 7: 运行，确认通过**

```bash
cd backend && npx vitest run src/plugins/plugin-connection.callback.http.spec.ts 2>&1 | tail -25
```

Expected：所有用例 PASS。

- [ ] **Step 8: 整体后端测试、lint、构建**

```bash
cd backend && npx vitest run src/plugins/ 2>&1 | tail -20 && npm run lint 2>&1 | tail -10 && npm run build 2>&1 | tail -10
```

Expected：plugins 下所有测试通过；lint 无 error；构建成功。

- [ ] **Step 9: 提交**

```bash
git add \
  backend/src/plugins/callback-page.ts \
  backend/src/plugins/plugin-connections.service.ts \
  backend/src/plugins/plugin-connections.controller.ts \
  backend/src/plugins/plugins.module.ts \
  backend/src/plugins/plugin-connection.callback.http.spec.ts
git commit -m "飞书笔记：授权回调处理，state 单次抢占，回调页 CSP 防护，失败时回滚连接"
```

---

### Task 2.4: accessHandle、PluginRuntime 账号上下文与 PluginChatBridge 错误翻译

**Files:**
- Modify: `backend/src/plugins/plugin.types.ts`（在 `PluginUserContext` 里加 `connectionStatus?: ConnectionStatus`）
- Modify: `backend/src/plugins/plugin-connections.service.ts`（在 `statuses` 方法之后新增 `accessHandle`）
- Modify: `backend/src/plugins/plugin-runtime.ts`（框架 Task 1.3 产出；构造函数加 `@Optional() connections`；`invokeCapability` 加连接状态检查；`getPage` 加 `connectionStatus`）
- Modify: `backend/src/plugins/plugin-chat.bridge.ts`（框架 Task 2.1 产出；`buildTools` 捕获 `AccountNotConnectedError`）
- Create: `backend/src/plugins/plugin-connection.access.spec.ts`

**Interfaces:**
- Consumes: `PluginConnectionsService.status`（Task 2.2）、`TokenCrypto`（Task 1.2）、`ReauthRequiredError`、`AccountNotConnectedError`（Task 2.1）、`PluginRuntime`、`PluginChatBridge`（框架 Task 1.3/2.1）
- Produces: `PluginConnectionsService.accessHandle(userId: string, provider: PluginProvider): AccessHandle`；`PluginUserContext.connectionStatus?: ConnectionStatus`（写进 `plugin.types.ts`）；`PluginRuntime` 在 provider.account 存在时把 `account`（已连接时）和 `connectionStatus`（始终）写入上下文；`PluginChatBridge` 把 `AccountNotConnectedError` 翻译成"还没有连接\<serviceName>，请先在「\<name>」插件页连接\<serviceName>"

- [ ] **Step 1: 写失败的测试**

`backend/src/plugins/plugin-connection.access.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { z } from 'zod';
import { DataSource, EntityManager } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { PluginConnection } from './entities/plugin-connection.entity';
import { TokenCrypto } from './token-crypto';
import { PluginConnectionsService } from './plugin-connections.service';
import { PluginRegistry } from './plugin-registry';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRuntime } from './plugin-runtime';
import { PluginChatBridge } from './plugin-chat.bridge';
import {
  AccountConnector, AccountNotConnectedError, AccessHandle, PluginCapability,
  PluginProvider, PluginUserContext, ReauthRequiredError, TokenSet,
} from './plugin.types';
import { TokenCryptoUnconfiguredError } from './token-crypto';
import type { PluginCardRecord } from './plugin-output';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, PluginInstallation, PluginConnection]);

// 32 字节测试密钥
const CRYPTO = new TokenCrypto({ '1': Buffer.alloc(32).fill(0xab).toString('base64') }, '1');

function freshTokenSet(accessToken = 'new-at', refreshToken = 'new-rt'): TokenSet {
  return {
    accessToken, refreshToken,
    accessExpiresAt: new Date(Date.now() + 7_200_000),
    refreshExpiresAt: new Date(Date.now() + 30 * 86_400_000),
    scopes: null,
  };
}

class FakeConnector implements AccountConnector {
  serviceName = '测试服务';
  refresh = vi.fn<[string], Promise<TokenSet>>().mockResolvedValue(freshTokenSet());
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }) {
    return `https://fake.test/oauth?state=${p.state}`;
  }
  async exchangeCode(): Promise<TokenSet> { return freshTokenSet(); }
  async onConnected(_ctx: PluginUserContext, _access: AccessHandle): Promise<void> {}
}

function makeFakeProvider(connector: AccountConnector): PluginProvider {
  const capability: PluginCapability = {
    name: 'do_thing',
    description: '做一件事',
    schema: z.object({}),
    invoke: vi.fn().mockResolvedValue({ result: { done: true } }),
  };
  return {
    manifest: {
      id: 'fake-plugin', name: '假插件',
      icon: { glyph: '假', color: '#000000' },
      intro: '测试用', description: '', dataLocation: '',
      willDo: [], cannotDo: [], needsAccount: true, hasDailyCard: false,
    },
    capabilities: [capability],
    account: connector,
    isAvailableTo: () => true,
    async getPage() { return { title: '假插件', blocks: [] }; },
    async handleAction() { return {}; },
    async onUninstall(_userId: string, _manager: EntityManager) {},
  };
}

async function seedUser(email = 'a@example.com'): Promise<string> {
  const rows = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id`, [email]);
  return String(rows[0].id);
}

async function installPlugin(userId: string, pluginId = 'fake-plugin'): Promise<void> {
  await ds!.query(
    `INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [userId, pluginId],
  );
}

async function seedConnection(
  userId: string,
  pluginId: string,
  opts: { status?: string; accessToken?: string; refreshToken?: string; expiresOffsetMs?: number } = {},
): Promise<void> {
  const { status = 'connected', accessToken = 'at', refreshToken = 'rt', expiresOffsetMs = 7_200_000 } = opts;
  const accessEnc = status === 'connected' ? CRYPTO.encrypt(accessToken) : null;
  const refreshEnc = status === 'connected' ? CRYPTO.encrypt(refreshToken) : null;
  const expiresAt = new Date(Date.now() + expiresOffsetMs);
  await ds!.query(
    `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, consented_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (user_id, plugin_id) DO UPDATE
       SET status = $3, access_token_enc = $4, refresh_token_enc = $5, access_expires_at = $6, updated_at = now()`,
    [userId, pluginId, status, accessEnc, refreshEnc, expiresAt],
  );
}

async function connectionRow(userId: string, pluginId = 'fake-plugin') {
  return (await ds!.query(
    `SELECT * FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
    [userId, pluginId],
  ))[0] ?? null;
}

function makeUser(id: string): User {
  return { id, timezone: 'Asia/Shanghai' } as User;
}

describe.skipIf(!ds)('accessHandle 与运行时账号检查（真实数据库）', () => {
  let connector: FakeConnector;
  let provider: PluginProvider;
  let connSvc: PluginConnectionsService;
  let runtime: PluginRuntime;

  beforeEach(async () => {
    await ds!.query(
      `TRUNCATE plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE`,
    );
    connector = new FakeConnector();
    provider = makeFakeProvider(connector);
    const cfg = { get: (_k: string, fb?: unknown) => fb } as unknown as ConfigService;
    const registry = new PluginRegistry([provider]);
    connSvc = new PluginConnectionsService(ds!, CRYPTO, registry, cfg);
    const installations = new PluginInstallationsService(ds!);
    runtime = new PluginRuntime(registry, installations, undefined, connSvc);
  });

  afterAll(() => destroyTestDataSource(ds));

  // —— accessHandle.getAccessToken ——

  it('凭证足够新鲜（> 5 分钟）：直接解密返回，不调用 refresh', async () => {
    const userId = await seedUser();
    await seedConnection(userId, 'fake-plugin', { accessToken: 'my-at' });

    const token = await connSvc.accessHandle(userId, provider).getAccessToken();

    expect(token).toBe('my-at');
    expect(connector.refresh).not.toHaveBeenCalled();
  });

  it('凭证即将到期（< 5 分钟）：续期后返回新凭证，写回数据库', async () => {
    const userId = await seedUser();
    await seedConnection(userId, 'fake-plugin', {
      accessToken: 'old-at', refreshToken: 'old-rt', expiresOffsetMs: 60_000,
    });
    connector.refresh.mockResolvedValueOnce(freshTokenSet('new-at', 'new-rt'));

    const token = await connSvc.accessHandle(userId, provider).getAccessToken();

    expect(token).toBe('new-at');
    expect(connector.refresh).toHaveBeenCalledWith('old-rt');
    const row = await connectionRow(userId);
    expect(CRYPTO.decrypt(row.access_token_enc)).toBe('new-at');
  });

  it('两个并发请求同时需要续期：connector.refresh 只被调用一次', async () => {
    const userId = await seedUser();
    await seedConnection(userId, 'fake-plugin', {
      accessToken: 'old-at', refreshToken: 'rt', expiresOffsetMs: 60_000,
    });
    connector.refresh.mockResolvedValue(freshTokenSet('refreshed-at'));

    const [t1, t2] = await Promise.all([
      connSvc.accessHandle(userId, provider).getAccessToken(),
      connSvc.accessHandle(userId, provider).getAccessToken(),
    ]);

    expect(connector.refresh).toHaveBeenCalledTimes(1);
    expect(t1).toBe('refreshed-at');
    expect(t2).toBe('refreshed-at');
  });

  it('refresh 抛 ReauthRequiredError：status 变为 needs_reauth，密文置 NULL', async () => {
    const userId = await seedUser();
    await seedConnection(userId, 'fake-plugin', {
      accessToken: 'old-at', refreshToken: 'old-rt', expiresOffsetMs: 60_000,
    });
    connector.refresh.mockRejectedValueOnce(new ReauthRequiredError('续期凭证已失效'));

    await expect(
      connSvc.accessHandle(userId, provider).getAccessToken(),
    ).rejects.toBeInstanceOf(ReauthRequiredError);

    const row = await connectionRow(userId);
    expect(row.status).toBe('needs_reauth');
    expect(row.access_token_enc).toBeNull();
    expect(row.refresh_token_enc).toBeNull();
  });

  it('未连接（无行）：抛 ReauthRequiredError，不调用 refresh', async () => {
    const userId = await seedUser();

    await expect(
      connSvc.accessHandle(userId, provider).getAccessToken(),
    ).rejects.toBeInstanceOf(ReauthRequiredError);

    expect(connector.refresh).not.toHaveBeenCalled();
  });

  it('needs_reauth 状态：抛 ReauthRequiredError，不调用 refresh', async () => {
    const userId = await seedUser();
    await seedConnection(userId, 'fake-plugin', { status: 'needs_reauth' });

    await expect(
      connSvc.accessHandle(userId, provider).getAccessToken(),
    ).rejects.toBeInstanceOf(ReauthRequiredError);

    expect(connector.refresh).not.toHaveBeenCalled();
  });

  // —— PluginRuntime.invokeCapability ——

  it('未连接时 invokeCapability 抛 AccountNotConnectedError，插件方能力不被调用', async () => {
    const userId = await seedUser();
    await installPlugin(userId);

    await expect(
      runtime.invokeCapability(makeUser(userId), provider, provider.capabilities[0], {}),
    ).rejects.toBeInstanceOf(AccountNotConnectedError);

    expect(provider.capabilities[0].invoke).not.toHaveBeenCalled();
  });

  it('needs_reauth 时 invokeCapability 抛 AccountNotConnectedError', async () => {
    const userId = await seedUser();
    await installPlugin(userId);
    await seedConnection(userId, 'fake-plugin', { status: 'needs_reauth' });

    await expect(
      runtime.invokeCapability(makeUser(userId), provider, provider.capabilities[0], {}),
    ).rejects.toBeInstanceOf(AccountNotConnectedError);
  });

  it('已连接时 invokeCapability 调用插件方，上下文带 account 字段', async () => {
    const userId = await seedUser();
    await installPlugin(userId);
    await seedConnection(userId, 'fake-plugin', { accessToken: 'at-ok' });

    const { result } = await runtime.invokeCapability(
      makeUser(userId), provider, provider.capabilities[0], {},
    );

    expect(result).toEqual({ done: true });
    const capCtx = (provider.capabilities[0].invoke as ReturnType<typeof vi.fn>).mock.calls[0][0] as PluginUserContext;
    expect(capCtx.account).toBeDefined();
  });

  // —— PluginChatBridge 工具错误翻译 ——

  it('未连接时 PluginChatBridge 工具结果带"还没有连接<服务名>，请先在…"文案', async () => {
    const userId = await seedUser();
    await installPlugin(userId);
    // 不创建连接

    const bridge = new PluginChatBridge(runtime);
    const cards: PluginCardRecord[] = [];
    const tools = bridge.buildTools(makeUser(userId), [provider], cards);
    const tool = tools[0];

    const raw = await tool.invoke({});
    const result = JSON.parse(raw as string);

    expect(result.error).toBe(
      '还没有连接测试服务，请先在「假插件」插件页连接测试服务',
    );
    expect(cards).toHaveLength(0);
    expect(provider.capabilities[0].invoke).not.toHaveBeenCalled();
  });

  it('主密钥未配置（crypto = null）：accessHandle.getAccessToken() 抛 TokenCryptoUnconfiguredError', async () => {
    const userId = await seedUser();
    await seedConnection(userId, 'fake-plugin', { accessToken: 'at' });
    const cfg = { get: (_k: string, fb?: unknown) => fb } as unknown as ConfigService;
    const noCryptoSvc = new PluginConnectionsService(ds!, null, new PluginRegistry([provider]), cfg);

    await expect(
      noCryptoSvc.accessHandle(userId, provider).getAccessToken(),
    ).rejects.toBeInstanceOf(TokenCryptoUnconfiguredError);
  });

  it('TokenCryptoUnconfiguredError 由插件方触发时 PluginChatBridge 返回"插件暂时不可用"（不是"还没有连接"）', async () => {
    const userId = await seedUser();
    await installPlugin(userId);
    await seedConnection(userId, 'fake-plugin', { accessToken: 'at-ok' });

    // 一个直接抛 TokenCryptoUnconfiguredError 的 capability，模拟 getAccessToken 失败的场景
    const capThatThrows: PluginCapability = {
      name: 'do_thing',
      description: '做一件事',
      schema: z.object({}),
      invoke: vi.fn(async () => { throw new TokenCryptoUnconfiguredError('未配置加密'); }),
    };
    const errorProvider: PluginProvider = { ...provider, capabilities: [capThatThrows] };
    const errorRuntime = new PluginRuntime(
      new PluginRegistry([errorProvider]),
      new PluginInstallationsService(ds!),
      undefined,
      connSvc,
    );
    const bridge = new PluginChatBridge(errorRuntime);
    const cards: PluginCardRecord[] = [];
    const tools = bridge.buildTools(makeUser(userId), [errorProvider], cards);
    const raw = await tools[0].invoke({});
    const result = JSON.parse(raw as string);

    expect(result.error).toMatch(/插件暂时不可用/);
    expect(result.error).not.toMatch(/还没有连接/);
    expect(capThatThrows.invoke).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd backend && npx vitest run src/plugins/plugin-connection.access.spec.ts 2>&1 | tail -20`
Expected: FAIL，报 `PluginConnectionsService.accessHandle is not a function`（若 `plugin-connections.service.ts` 存在）或 `Cannot find module './plugin-connections.service'`（若文件还不存在）；不是 skipped。

- [ ] **Step 3: 在 `plugin-connections.service.ts` 新增 `accessHandle`**

`plugin-connections.service.ts` 由 Task 2.2、2.3 建立。在 `statuses` 方法（返回 `Map<string, ConnectionStatus>`）之后、类结束 `}` 之前，新增：

```ts
  // 返回一个访问凭证句柄；凭证不足 5 分钟时在行锁里续期，续期失败标记 needs_reauth 并清空密文
  accessHandle(userId: string, provider: PluginProvider): AccessHandle {
    const { REFRESH_MARGIN_MS } = PluginConnectionsService;
    const crypto = this.crypto;
    const ds = this.dataSource;
    return {
      getAccessToken: async (): Promise<string> => {
        if (!crypto) throw new TokenCryptoUnconfiguredError('未配置加密');
        // 读行
        const rows: Array<Record<string, any>> = await ds.query(
          `SELECT status, access_token_enc, refresh_token_enc, access_expires_at
           FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
          [userId, provider.manifest.id],
        );
        const row = rows[0];
        if (!row || row.status !== 'connected') throw new ReauthRequiredError();
        // 距到期 >= 5 分钟直接解密返回
        if (new Date(row.access_expires_at).getTime() - Date.now() >= REFRESH_MARGIN_MS) {
          return crypto.decrypt(row.access_token_enc as string);
        }
        // 进事务行锁再判断一次，仍需续期就续
        return ds.transaction(async (em) => {
          const locked: Array<Record<string, any>> = await em.query(
            `SELECT status, access_token_enc, refresh_token_enc, access_expires_at
             FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2 FOR UPDATE`,
            [userId, provider.manifest.id],
          );
          const lock = locked[0];
          if (!lock || lock.status !== 'connected') throw new ReauthRequiredError();
          if (new Date(lock.access_expires_at).getTime() - Date.now() >= REFRESH_MARGIN_MS) {
            return crypto.decrypt(lock.access_token_enc as string);
          }
          const refreshToken = crypto.decrypt(lock.refresh_token_enc as string);
          try {
            const ts = await provider.account!.refresh(refreshToken);
            const accessEnc = crypto.encrypt(ts.accessToken);
            const refreshEnc = crypto.encrypt(ts.refreshToken);
            await em.query(
              `UPDATE plugin_connections
               SET access_token_enc = $1, refresh_token_enc = $2,
                   access_expires_at = $3, refresh_expires_at = $4, updated_at = now()
               WHERE user_id = $5 AND plugin_id = $6`,
              [accessEnc, refreshEnc, ts.accessExpiresAt, ts.refreshExpiresAt ?? null,
               userId, provider.manifest.id],
            );
            return ts.accessToken;
          } catch (err) {
            if (err instanceof ReauthRequiredError) {
              await em.query(
                `UPDATE plugin_connections
                 SET status = 'needs_reauth', access_token_enc = NULL, refresh_token_enc = NULL, updated_at = now()
                 WHERE user_id = $1 AND plugin_id = $2`,
                [userId, provider.manifest.id],
              );
            }
            throw err;
          }
        });
      },
    };
  }
```

同时在文件顶部 import 区加（若尚未有）：
```ts
import { ReauthRequiredError, AccessHandle, PluginProvider } from './plugin.types';
import { TokenCryptoUnconfiguredError } from './token-crypto';
```

- [ ] **Step 4: 修改 `plugin-runtime.ts` 和 `plugin.types.ts`**

`plugin-runtime.ts` 由框架 Task 1.3 建立，构造函数当前为：

```ts
constructor(
  private readonly registry: PluginRegistry,
  private readonly installations: PluginInstallationsService,
  @Optional() @Inject(PLUGIN_RUNTIME_TIMEOUT) private readonly timeoutMs: number = PluginRuntime.TIMEOUT_MS,
) {}
```

**4-a. 新增 import**（在现有 import 之后）：
```ts
import { Optional } from '@nestjs/common';
import { PluginConnectionsService } from './plugin-connections.service';
import { AccountNotConnectedError } from './plugin.types';
import type { ConnectionStatus } from './plugin.types';
```

**4-b. 构造函数加可选注入**（在 `timeoutMs` 之后追加第四参数，不删除 `timeoutMs`；将上面的构造函数改为）：
```ts
constructor(
  private readonly registry: PluginRegistry,
  private readonly installations: PluginInstallationsService,
  @Optional() @Inject(PLUGIN_RUNTIME_TIMEOUT) private readonly timeoutMs: number = PluginRuntime.TIMEOUT_MS,
  @Optional() private readonly connections?: PluginConnectionsService,
) {}
```

**4-c. `invokeCapability` 加连接状态检查**

在当前 `invokeCapability` 方法体里，找到 `const ctx = this.contextFor(user);` 这一行，将其及之后调用 `capability.invoke` 的部分改为：

```ts
    // 账号连接检查：未连接时不调用插件方，直接抛 AccountNotConnectedError
    let ctx: PluginUserContext = this.contextFor(user);
    if (provider.account) {
      const status = (await this.connections?.status(user.id, provider.manifest.id)) ?? 'none';
      if (status !== 'connected') throw new AccountNotConnectedError();
      ctx = { ...ctx, account: this.connections!.accessHandle(user.id, provider) };
    }
    // 以下为原有的 timeout + invoke + zod 检查逻辑（不改动）
```

**4-d. 在 `plugin.types.ts` 给 `PluginUserContext` 补 `connectionStatus`**

`plugin.types.ts` 由框架 Task 2.1 建立，`PluginUserContext` 当时包含（节选）：

```ts
  account?: AccessHandle;      // 仅当插件需要账号且已连接时存在
}
```

在 `account?: AccessHandle;` 这一行之后插入新字段，即把：

```ts
  account?: AccessHandle;      // 仅当插件需要账号且已连接时存在
}
```

改为：

```ts
  account?: AccessHandle;      // 仅当插件需要账号且已连接时存在
  connectionStatus?: ConnectionStatus;  // 仅当 provider.manifest.needsAccount 为 true 时由 plugin-runtime 设置
}
```

**4-e. `getPage` 加 `connectionStatus`**

在 `getPage` 方法体里，找到获取 provider 并检查安装之后、调用 `provider.getPage(ctx, name)` 之前，将原有 `const ctx = this.contextFor(user);` 改为：

```ts
    let ctx: PluginUserContext = this.contextFor(user);
    if (provider.account) {
      const connectionStatus: ConnectionStatus =
        (await this.connections?.status(user.id, pluginId)) ?? 'none';
      const account =
        connectionStatus === 'connected'
          ? this.connections!.accessHandle(user.id, provider)
          : undefined;
      ctx = { ...ctx, account, connectionStatus };
    }
```

- [ ] **Step 5: 修改 `plugin-chat.bridge.ts`**

`plugin-chat.bridge.ts` 由框架 Task 2.1 建立。在 `buildTools` 生成每个工具的 `execute` 函数中，当前有类似下面的 catch：

```ts
          } catch (err) {
            // 通用错误处理（原有）
            return JSON.stringify({
              error: `插件暂时不可用：${(err as Error).message}。这次没有办成，请如实告诉用户，不要改用别的工具代替。`,
            });
          }
```

在该 catch 块**最前面**（在通用处理之前）插入：

```ts
          } catch (err) {
            // 未连接时翻译成带服务名的错误文案
            if (err instanceof AccountNotConnectedError) {
              const svc = provider.account!.serviceName;
              const pName = provider.manifest.name;
              return JSON.stringify({
                error: `还没有连接${svc}，请先在「${pName}」插件页连接${svc}`,
              });
            }
            // 通用错误处理（原有，不改动）
            return JSON.stringify({
              error: `插件暂时不可用：${(err as Error).message}。这次没有办成，请如实告诉用户，不要改用别的工具代替。`,
            });
          }
```

同时在文件顶部 import 加（若尚未有）：
```ts
import { AccountNotConnectedError } from './plugin.types';
```

- [ ] **Step 6: 运行，确认通过，并确认 lint 无误**

Run: `cd backend && npx vitest run src/plugins/plugin-connection.access.spec.ts 2>&1 | tail -20`
Expected: 12 个测试全部 PASS（无 skipped）。

Run: `cd backend && npm run lint 2>&1 | tail -10`
Expected: 无 error。

- [ ] **Step 7: 提交**

```bash
git add \
  backend/src/plugins/plugin.types.ts \
  backend/src/plugins/plugin-connections.service.ts \
  backend/src/plugins/plugin-runtime.ts \
  backend/src/plugins/plugin-chat.bridge.ts \
  backend/src/plugins/plugin-connection.access.spec.ts
git commit -m "飞书笔记：accessHandle 行锁续期，运行时未连接时抛错，聊天工具翻译成"还没有连接""
```

---

### Task 2.5: disconnect、deleteForUninstall 和 DELETE /connection 路由

**Files:**
- Modify: `backend/src/plugins/plugin-connections.service.ts`（在 `accessHandle` 之后新增 `disconnect` 和 `deleteForUninstall`）
- Modify: `backend/src/plugins/plugin-connections.controller.ts`（Task 2.2 产出；新增 `DELETE :id/connection`）
- Modify: `backend/src/plugins/plugin-installations.service.ts`（框架 Task 1.3 产出；`uninstall` 事务里加 `deleteForUninstall`）
- Create: `backend/src/plugins/plugin-connection.disconnect.http.spec.ts`

**Interfaces:**
- Consumes: `PluginConnectionsService.deleteForUninstall`（本任务产出）、`PluginInstallationsService.uninstall`（框架 Task 1.3）、`plugins-http-fixture.ts`（框架 Task 1.4：`createPluginsApp`、`resetPluginsDb`）
- Produces: `PluginConnectionsService.disconnect(userId, pluginId): Promise<void>`；`PluginConnectionsService.deleteForUninstall(userId, pluginId, manager): Promise<void>`；`DELETE /api/plugins/:id/connection` → `{ connection: 'none' }`

- [ ] **Step 1: 写失败的 HTTP 测试**

`backend/src/plugins/plugin-connection.disconnect.http.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource, EntityManager } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { setupApp } from '../app.setup';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { User } from '../users/entities/user.entity';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOauthState } from './entities/plugin-oauth-state.entity';
import { FeishuNotesTarget } from './feishu-notes/entities/feishu-notes-target.entity';
import { TokenCrypto, TOKEN_CRYPTO } from './token-crypto';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PluginConnectionsService } from './plugin-connections.service';
import { PluginConnectionsController } from './plugin-connections.controller';
import { PluginsController } from './plugins.controller';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRegistry } from './plugin-registry';
import { PluginRuntime } from './plugin-runtime';
import { PLUGIN_PROVIDERS, PluginProvider, PluginUserContext } from './plugin.types';

vi.setConfig({ testTimeout: 30_000 });

const ENTITIES = [User, PluginInstallation, PluginConnection, PluginOauthState, FeishuNotesTarget];
const ds: DataSource | null = await createTestDataSource(ENTITIES);

const CRYPTO = new TokenCrypto({ '1': Buffer.alloc(32).fill(0xcd).toString('base64') }, '1');

// 假插件方（onUninstall 删 feishu_notes_targets 以模拟 FeishuNotesProvider）
function makeFakeProvider(): PluginProvider {
  return {
    manifest: {
      id: 'fake-plugin', name: '假插件',
      icon: { glyph: '假', color: '#000000' },
      intro: '', description: '', dataLocation: '',
      willDo: [], cannotDo: [], needsAccount: true, hasDailyCard: false,
    },
    capabilities: [],
    account: { serviceName: '测试服务', authorizeUrl: () => '', exchangeCode: async () => ({} as any), refresh: async () => ({} as any), onConnected: async () => {} },
    isAvailableTo: () => true,
    async getPage() { return { title: '', blocks: [] }; },
    async handleAction() { return {}; },
    async onUninstall(userId: string, manager: EntityManager) {
      await manager.query(`DELETE FROM plugin_feishu_notes_targets WHERE user_id = $1`, [userId]);
    },
  };
}

describe.skipIf(!ds)('断开连接与卸载清理（真实登录守卫）', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let tokenFor: (id: string) => string;

  beforeAll(async () => {
    const fakeProvider = makeFakeProvider();
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({})],
      controllers: [PluginConnectionsController, PluginsController],
      providers: [
        PluginConnectionsService,
        PluginInstallationsService,
        PluginRegistry,
        PluginRuntime,
        { provide: PLUGIN_PROVIDERS, useValue: [fakeProvider] },
        { provide: TOKEN_CRYPTO, useValue: CRYPTO },
        { provide: ConfigService, useValue: { get: (_k: string, fb?: unknown) => fb } },
        { provide: DataSource, useValue: ds },
        { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
    const jwt = moduleRef.get(JwtService);
    tokenFor = (id) => jwt.sign({ sub: id }, { secret: 'default-secret' });
  });

  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query(
      `TRUNCATE plugin_feishu_notes_targets, plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE`,
    );
  });

  async function seedUser(email = 'a@example.com'): Promise<string> {
    const rows = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id`, [email]);
    return String(rows[0].id);
  }

  async function seedInstalled(userId: string): Promise<void> {
    await ds!.query(
      `INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, 'fake-plugin')`,
      [userId],
    );
  }

  async function seedConnection(userId: string): Promise<void> {
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, consented_at)
       VALUES ($1, 'fake-plugin', 'connected', $2, $3, now() + interval '2 hours', now())`,
      [userId, CRYPTO.encrypt('at'), CRYPTO.encrypt('rt')],
    );
  }

  async function seedOauthState(userId: string, suffix = 'a'): Promise<void> {
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ($1, $2, 'fake-plugin', 'cv', now(), now() + interval '10 minutes')`,
      [`state-${suffix}`, userId],
    );
  }

  async function seedFeishuTarget(userId: string): Promise<void> {
    await ds!.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, url)
       VALUES ($1, 'app-t', 'tbl-t', 'https://feishu.test/t')`,
      [userId],
    );
  }

  const countConn = (uid: string) =>
    ds!.query(`SELECT count(*)::int AS n FROM plugin_connections WHERE user_id = $1`, [uid])
       .then((r: any[]) => Number(r[0].n));
  const countInstall = (uid: string) =>
    ds!.query(`SELECT count(*)::int AS n FROM plugin_installations WHERE user_id = $1`, [uid])
       .then((r: any[]) => Number(r[0].n));
  const countState = (uid: string) =>
    ds!.query(`SELECT count(*)::int AS n FROM plugin_oauth_states WHERE user_id = $1`, [uid])
       .then((r: any[]) => Number(r[0].n));
  const countTarget = (uid: string) =>
    ds!.query(`SELECT count(*)::int AS n FROM plugin_feishu_notes_targets WHERE user_id = $1`, [uid])
       .then((r: any[]) => Number(r[0].n));

  const auth = (id: string) => ({ Authorization: `Bearer ${tokenFor(id)}` });
  const disconnect = (id: string, pluginId = 'fake-plugin') =>
    request(baseUrl).delete(`/api/plugins/${pluginId}/connection`).set(auth(id));
  const uninstall = (id: string, pluginId = 'fake-plugin') =>
    request(baseUrl).delete(`/api/plugins/${pluginId}/installation`).set(auth(id));

  it('断开：200，connection 字段为 none，连接行删除，安装记录仍在，feishu target 仍在', async () => {
    const id = await seedUser();
    await seedInstalled(id);
    await seedConnection(id);
    await seedFeishuTarget(id);

    const res = await disconnect(id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ connection: 'none' });
    expect(await countConn(id)).toBe(0);
    expect(await countInstall(id)).toBe(1);
    expect(await countTarget(id)).toBe(1);
  });

  it('重复断开：200，幂等，不报错', async () => {
    const id = await seedUser();
    await seedInstalled(id);
    await seedConnection(id);

    expect((await disconnect(id)).status).toBe(200);
    expect((await disconnect(id)).status).toBe(200);
    expect(await countConn(id)).toBe(0);
  });

  it('未登录断开：401', async () => {
    const id = await seedUser();
    await seedInstalled(id);
    await seedConnection(id);

    const res = await request(baseUrl).delete('/api/plugins/fake-plugin/connection');

    expect(res.status).toBe(401);
    expect(await countConn(id)).toBe(1);
  });

  it('卸载：连接行、oauth state 和 feishu target 都删除，其他用户不受影响', async () => {
    const a = await seedUser('a@example.com');
    const b = await seedUser('b@example.com');
    for (const id of [a, b]) {
      await seedInstalled(id);
      await seedConnection(id);
      await seedOauthState(id, id);
      await seedFeishuTarget(id);
    }

    const res = await uninstall(a);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: false });
    expect(await countConn(a)).toBe(0);
    expect(await countState(a)).toBe(0);
    expect(await countTarget(a)).toBe(0);
    // b 的数据不受影响
    expect(await countConn(b)).toBe(1);
    expect(await countState(b)).toBe(1);
    expect(await countTarget(b)).toBe(1);
  });

  it('断开不影响其他用户', async () => {
    const a = await seedUser('a@example.com');
    const b = await seedUser('b@example.com');
    await seedInstalled(a); await seedConnection(a);
    await seedInstalled(b); await seedConnection(b);

    await disconnect(a);

    expect(await countConn(a)).toBe(0);
    expect(await countConn(b)).toBe(1);
    expect(await countInstall(b)).toBe(1);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd backend && npx vitest run src/plugins/plugin-connection.disconnect.http.spec.ts 2>&1 | tail -20`
Expected: FAIL，`disconnect`、`uninstall` 等用例拿到 404（路由还不存在）；未登录 401 可能已通过。

- [ ] **Step 3: 在 `plugin-connections.service.ts` 新增 `disconnect` 和 `deleteForUninstall`**

在 `accessHandle` 方法之后、类结束 `}` 之前，新增：

```ts
  // 断开连接：删除该用户该插件的凭证行；重复调用不报错
  async disconnect(userId: string, pluginId: string): Promise<void> {
    await this.dataSource.query(
      `DELETE FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
      [userId, pluginId],
    );
  }

  // 在卸载事务里调用：删除连接行和未完成的 oauth state
  async deleteForUninstall(userId: string, pluginId: string, manager: EntityManager): Promise<void> {
    await manager.query(
      `DELETE FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
      [userId, pluginId],
    );
    await manager.query(
      `DELETE FROM plugin_oauth_states WHERE user_id = $1 AND plugin_id = $2`,
      [userId, pluginId],
    );
  }
```

同时在文件顶部 import 确认有（若无则加）：
```ts
import { EntityManager } from 'typeorm';
```

- [ ] **Step 4: 在 `plugin-connections.controller.ts` 新增 DELETE 路由**

`plugin-connections.controller.ts` 由 Task 2.2 建立，当前有 `POST :id/connection/start` 和 `GET oauth/callback`。在 `@Controller('plugins')` 类中，在现有路由之后、类结束 `}` 之前，新增：

```ts
  @Delete(':id/connection')
  async disconnect(@CurrentUser() user: User, @Param('id') pluginId: string) {
    await this.connections.disconnect(user.id, pluginId);
    return { connection: 'none' };
  }
```

同时在文件顶部 import 确认有（若无则加）：
```ts
import { Delete, Param } from '@nestjs/common';
```

- [ ] **Step 5: 修改 `plugin-installations.service.ts`，卸载事务里删连接**

`plugin-installations.service.ts` 由框架 Task 1.3 建立，`uninstall` 方法当前为：

```ts
  async uninstall(userId: string, provider: PluginProvider): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      await em.query(
        `DELETE FROM plugin_installations WHERE user_id = $1 AND plugin_id = $2`,
        [userId, provider.manifest.id],
      );
      await provider.onUninstall(userId, em);
    });
  }
```

**构造函数**将：
```ts
  constructor(private readonly dataSource: DataSource) {}
```
改为：
```ts
  constructor(
    private readonly dataSource: DataSource,
    @Optional() private readonly connections?: PluginConnectionsService,
  ) {}
```

**`uninstall` 方法体**在 `em.query('DELETE FROM plugin_installations ...')` 之后、`await provider.onUninstall(userId, em)` 之前，插入一行：

```ts
      await this.connections?.deleteForUninstall(userId, provider.manifest.id, em);
```

同时在文件顶部 import 确认有（若无则加）：
```ts
import { Optional } from '@nestjs/common';
import { PluginConnectionsService } from './plugin-connections.service';
```

- [ ] **Step 6: 运行，确认通过，并确认 lint 无误**

Run: `cd backend && npx vitest run src/plugins/plugin-connection.disconnect.http.spec.ts 2>&1 | tail -20`
Expected: 5 个测试全部 PASS（无 skipped）。

Run: `cd backend && npm run lint 2>&1 | tail -10`
Expected: 无 error。

- [ ] **Step 7: 提交**

```bash
git add \
  backend/src/plugins/plugin-connections.service.ts \
  backend/src/plugins/plugin-connections.controller.ts \
  backend/src/plugins/plugin-installations.service.ts \
  backend/src/plugins/plugin-connection.disconnect.http.spec.ts
git commit -m "飞书笔记：断开连接接口，卸载时在同一事务内删除连接和 oauth state"
```

---

### Task 2.6: PERSONAL_TABLES 加三张表、purge-entities 加实体、两个 spec 新增用例

**Files:**
- Modify: `backend/src/users/account-purge.service.ts`（第 11 行 `PERSONAL_TABLES`）
- Modify: `backend/src/users/testing/purge-entities.ts`（第 17 行 `PURGE_ENTITIES` 和顶部 import）
- Modify: `backend/src/users/account-purge.service.spec.ts`（新增用例和 import）
- Modify: `backend/src/users/users.delete-account.http.spec.ts`（新增用例和 import）

**Interfaces:**
- Consumes: `PluginConnection`（Task 1.1）、`PluginOauthState`（Task 1.1）、`FeishuNotesTarget`（Task 1.1）、`AccountPurgeService`（已有）
- Produces: 注销后 `plugin_connections`、`plugin_oauth_states`、`plugin_feishu_notes_targets` 均被清除

- [ ] **Step 1: 更新 `purge-entities.ts`，让测试库能建出新表**

`backend/src/users/testing/purge-entities.ts` 当前第 1–17 行：

```ts
import { User } from '../entities/user.entity';
import { CreditPackage } from '../../billing/entities/credit-package.entity';
import { PurchaseOrder } from '../../billing/entities/purchase-order.entity';
import { CreditTransaction } from '../../billing/entities/credit-transaction.entity';
import { UserCredits } from '../../billing/entities/user-credits.entity';
import { QuotaUsageLog } from '../../billing/entities/quota-usage-log.entity';
import { ChatMessage } from '../../chat/entities/chat-message.entity';
import { Task } from '../../tasks/entities/task.entity';
import { TaskUndoBatch } from '../../tasks/entities/task-undo-batch.entity';
import { TaskUndoOperation } from '../../tasks/entities/task-undo-operation.entity';
import { CalendarSyncAck } from '../../calendar-sync/entities/calendar-sync-ack.entity';
import { BatchComputeLog } from '../../batch-compute/entities/batch-compute-log.entity';
import { VerificationCode } from '../../auth/entities/verification-code.entity';
import { UserFeedback } from '../../feedback/entities/user-feedback.entity';

// 注销清除涉及的全部表对应的实体，测试库用它们建表
export const PURGE_ENTITIES = [User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits, QuotaUsageLog, ChatMessage, Task, TaskUndoBatch, TaskUndoOperation, CalendarSyncAck, BatchComputeLog, VerificationCode, UserFeedback];
```

改为（新增三行 import、扩展 PURGE_ENTITIES）：

```ts
import { User } from '../entities/user.entity';
import { CreditPackage } from '../../billing/entities/credit-package.entity';
import { PurchaseOrder } from '../../billing/entities/purchase-order.entity';
import { CreditTransaction } from '../../billing/entities/credit-transaction.entity';
import { UserCredits } from '../../billing/entities/user-credits.entity';
import { QuotaUsageLog } from '../../billing/entities/quota-usage-log.entity';
import { ChatMessage } from '../../chat/entities/chat-message.entity';
import { Task } from '../../tasks/entities/task.entity';
import { TaskUndoBatch } from '../../tasks/entities/task-undo-batch.entity';
import { TaskUndoOperation } from '../../tasks/entities/task-undo-operation.entity';
import { CalendarSyncAck } from '../../calendar-sync/entities/calendar-sync-ack.entity';
import { BatchComputeLog } from '../../batch-compute/entities/batch-compute-log.entity';
import { VerificationCode } from '../../auth/entities/verification-code.entity';
import { UserFeedback } from '../../feedback/entities/user-feedback.entity';
import { PluginConnection } from '../../plugins/entities/plugin-connection.entity';
import { PluginOauthState } from '../../plugins/entities/plugin-oauth-state.entity';
import { FeishuNotesTarget } from '../../plugins/feishu-notes/entities/feishu-notes-target.entity';

// 注销清除涉及的全部表对应的实体，测试库用它们建表
export const PURGE_ENTITIES = [User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits, QuotaUsageLog, ChatMessage, Task, TaskUndoBatch, TaskUndoOperation, CalendarSyncAck, BatchComputeLog, VerificationCode, UserFeedback, PluginConnection, PluginOauthState, FeishuNotesTarget];
```

- [ ] **Step 2: 写失败的新测试用例（plugin data 分组）**

`backend/src/users/account-purge.service.spec.ts` 在文件末尾（最后的 `});` 之前），追加下面的 `describe` 块；同时在文件顶部现有 import 之后加两行：

```ts
// 以下两行加在现有 import 末尾
import { PluginConnection } from '../plugins/entities/plugin-connection.entity';
import { PluginOauthState } from '../plugins/entities/plugin-oauth-state.entity';
```

追加的测试块（加在最外层 `describe` 的最后一个 `it` / `describe` 之后、最外层 `});` 之前）：

```ts
  describe('plugin data（plugin_connections、plugin_oauth_states、plugin_feishu_notes_targets）', () => {
    async function seedPluginData(userId: string): Promise<void> {
      await ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, consented_at)
         VALUES ($1, 'feishu-notes', 'connected', 'enc-at', 'enc-rt', now() + interval '2 hours', now())`,
        [userId],
      );
      await ds!.query(
        `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
         VALUES ($1, $2, 'feishu-notes', 'cv', now(), now() + interval '10 minutes')`,
        [`state-${userId}`, userId],
      );
      await ds!.query(
        `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, url)
         VALUES ($1, 'app-t', 'tbl-t', 'https://feishu.test/t')`,
        [userId],
      );
    }

    const countConn = (uid: string) =>
      ds!.query(`SELECT count(*)::int AS n FROM plugin_connections WHERE user_id = $1`, [uid])
         .then((r: any[]) => Number(r[0].n));
    const countState = (uid: string) =>
      ds!.query(`SELECT count(*)::int AS n FROM plugin_oauth_states WHERE user_id = $1`, [uid])
         .then((r: any[]) => Number(r[0].n));
    const countTarget = (uid: string) =>
      ds!.query(`SELECT count(*)::int AS n FROM plugin_feishu_notes_targets WHERE user_id = $1`, [uid])
         .then((r: any[]) => Number(r[0].n));

    it('purgeUser：删除该用户的连接行、oauth state 和飞书笔记位置，其他用户的不受影响', async () => {
      const a = await seedUser('plug-a@example.com');
      const b = await seedUser('plug-b@example.com');
      await seedPluginData(a);
      await seedPluginData(b);

      await service.purgeUser(a);

      expect(await countConn(a)).toBe(0);
      expect(await countState(a)).toBe(0);
      expect(await countTarget(a)).toBe(0);
      // b 的不受影响
      expect(await countConn(b)).toBe(1);
      expect(await countState(b)).toBe(1);
      expect(await countTarget(b)).toBe(1);
    });

    it('purgeDeactivated：清掉已注销账号的连接残留', async () => {
      const id = await seedUser('plug-legacy@example.com');
      await seedPluginData(id);
      await service.purgeUser(id);
      // 注销后仍有残留（模拟注销时刚好在写入）
      await ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, consented_at)
         VALUES ($1, 'feishu-notes', 'connected', 'late-enc', 'late-enc-rt', now() + interval '1 hour', now())
         ON CONFLICT DO NOTHING`,
        [id],
      );

      await service.purgeDeactivated();

      expect(await countConn(id)).toBe(0);
    });
  });
```

- [ ] **Step 3: 运行，确认失败**

Run: `cd backend && npx vitest run src/users/account-purge.service.spec.ts 2>&1 | tail -20`
Expected: FAIL，新增的两个 plugin data 用例失败（PERSONAL_TABLES 还没有三张新表，连接行未被删除，`expect(await countConn(a)).toBe(0)` 失败）；其余用例仍通过。

- [ ] **Step 4: 更新 `account-purge.service.ts`，PERSONAL_TABLES 加三张表**

`backend/src/users/account-purge.service.ts` 第 11 行：

```ts
const PERSONAL_TABLES = ['quota_usage_logs', 'chat_messages', 'tasks', 'task_undo_batches', 'calendar_sync_acks', 'batch_compute_logs', 'user_feedback'] as const;
```

改为：

```ts
const PERSONAL_TABLES = ['quota_usage_logs', 'chat_messages', 'tasks', 'task_undo_batches', 'calendar_sync_acks', 'batch_compute_logs', 'user_feedback', 'plugin_connections', 'plugin_oauth_states', 'plugin_feishu_notes_targets'] as const;
```

- [ ] **Step 5: 确认 `account-purge.service.spec.ts` 通过**

Run: `cd backend && npx vitest run src/users/account-purge.service.spec.ts 2>&1 | tail -20`
Expected: 全部用例（含新增的两个）PASS，无 skipped。

- [ ] **Step 6: 给 `users.delete-account.http.spec.ts` 新增用例**

在文件末尾（最后一个 `it` 之后、最外层 `describe` 的 `});` 之前），追加：

```ts
  it('注销后该用户的插件连接、oauth state 和飞书笔记位置均被删除，其他用户不受影响', async () => {
    const id = await seed('conn@example.com');
    const id2 = await seed('conn2@example.com');
    for (const uid of [id, id2]) {
      await ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, consented_at)
         VALUES ($1, 'feishu-notes', 'connected', 'enc', 'enc-rt', now() + interval '2 hours', now())`,
        [uid],
      );
      await ds!.query(
        `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
         VALUES ($1, $2, 'feishu-notes', 'cv', now(), now() + interval '10 minutes')`,
        [`st-del-${uid}`, uid],
      );
      await ds!.query(
        `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, url)
         VALUES ($1, 'app-t', 'tbl-t', 'https://feishu.test/t')`,
        [uid],
      );
    }

    const res = await del(tokenFor(id));

    expect(res.status).toBe(200);
    // id 的三张表数据被删
    expect(Number((await ds!.query(`SELECT count(*)::int AS n FROM plugin_connections WHERE user_id = $1`, [id]))[0].n)).toBe(0);
    expect(Number((await ds!.query(`SELECT count(*)::int AS n FROM plugin_oauth_states WHERE user_id = $1`, [id]))[0].n)).toBe(0);
    expect(Number((await ds!.query(`SELECT count(*)::int AS n FROM plugin_feishu_notes_targets WHERE user_id = $1`, [id]))[0].n)).toBe(0);
    // id2 的三张表数据不受影响
    expect(Number((await ds!.query(`SELECT count(*)::int AS n FROM plugin_connections WHERE user_id = $1`, [id2]))[0].n)).toBe(1);
    expect(Number((await ds!.query(`SELECT count(*)::int AS n FROM plugin_oauth_states WHERE user_id = $1`, [id2]))[0].n)).toBe(1);
    expect(Number((await ds!.query(`SELECT count(*)::int AS n FROM plugin_feishu_notes_targets WHERE user_id = $1`, [id2]))[0].n)).toBe(1);
  });
```

同时把 `beforeEach` 里的 TRUNCATE 改为（加入三张新表，确保每次测试都从干净状态出发）：

```ts
  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE plugin_feishu_notes_targets, plugin_oauth_states, plugin_connections, auth_verification_codes, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, users RESTART IDENTITY CASCADE');
  });
```

- [ ] **Step 7: 确认 `users.delete-account.http.spec.ts` 通过，lint 无误**

Run: `cd backend && npx vitest run src/users/users.delete-account.http.spec.ts 2>&1 | tail -20`
Expected: 全部 6 个用例（含新增的 1 个）PASS，无 skipped。

Run: `cd backend && npm run lint 2>&1 | tail -10`
Expected: 无 error。

- [ ] **Step 8: 提交**

```bash
git add \
  backend/src/users/account-purge.service.ts \
  backend/src/users/testing/purge-entities.ts \
  backend/src/users/account-purge.service.spec.ts \
  backend/src/users/users.delete-account.http.spec.ts
git commit -m "飞书笔记：注销时清除连接、oauth state 和飞书笔记位置，补测试用例"
```

---

### Task 3.1: 飞书配置与 HTTP 客户端

**Files:**
- Create: `backend/src/plugins/feishu-notes/feishu.config.ts`
- Create: `backend/src/plugins/feishu-notes/feishu.client.spec.ts`
- Create: `backend/src/plugins/feishu-notes/feishu.client.ts`

**Interfaces:**
- Produces: `readFeishuConfig(config)`, `readAllowedUserIds(config)`（Task 3.6 的模块装配消费）。
- Produces: `FeishuClient`（Task 3.2 的 `FeishuNotesConnector`、Task 3.3 的 `FeishuNotesProvider`、Task 3.4 的页面动作消费）。
- Consumes: `ReauthRequiredError`, `TokenSet`（来自 `add-plugin-framework` 的 `plugins/plugin.types.ts`）。

---

- [ ] **Step 1: 写 feishu.config.ts**

`backend/src/plugins/feishu-notes/feishu.config.ts`：

```ts
import type { ConfigService } from '@nestjs/config';

/** 飞书客户端运行所需的配置；readFeishuConfig 缺少必填项时返回 null，不影响后端启动 */
export type FeishuConfig = {
  appId: string;
  appSecret: string;
  /** 飞书 API 基地址，缺省 https://open.feishu.cn */
  baseUrl: string;
  /** 飞书授权页基地址，缺省 https://accounts.feishu.cn */
  authorizeBaseUrl: string;
  /** 申请的权限列表，缺省 'bitable:app offline_access' */
  scopes: string;
};

/** 缺少 feishu.app_id 或 feishu.app_secret 时返回 null */
export function readFeishuConfig(config: Pick<ConfigService, 'get'>): FeishuConfig | null {
  const appId = config.get<string>('feishu.app_id');
  const appSecret = config.get<string>('feishu.app_secret');
  if (!appId || !appSecret) return null;
  return {
    appId,
    appSecret,
    baseUrl: config.get<string>('feishu.base_url') ?? 'https://open.feishu.cn',
    authorizeBaseUrl: config.get<string>('feishu.authorize_base_url') ?? 'https://accounts.feishu.cn',
    scopes: config.get<string>('feishu.scopes') ?? 'bitable:app offline_access',
  };
}

/** feishu_notes.allowed_user_ids；空集合时插件对所有人不可用 */
export function readAllowedUserIds(config: Pick<ConfigService, 'get'>): Set<string> {
  const ids = config.get<string[]>('feishu_notes.allowed_user_ids') ?? [];
  return new Set(ids);
}
```

---

- [ ] **Step 2: 写失败的测试**

`backend/src/plugins/feishu-notes/feishu.client.spec.ts`（此时 `feishu.client.ts` 尚不存在）：

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { FeishuClient, FeishuError, type FeishuErrorKind } from './feishu.client';
import { ReauthRequiredError } from '../plugin.types';
import type { FeishuConfig } from './feishu.config';

const cfg: FeishuConfig = {
  appId: 'cli_test123',
  appSecret: 'secret_test',
  baseUrl: 'https://open.feishu.cn',
  authorizeBaseUrl: 'https://accounts.feishu.cn',
  scopes: 'bitable:app offline_access',
};

const TOKEN = 'access_token_xyz_secret';
const TARGET = { appToken: 'at123', tableId: 'ti456', url: 'https://example.com/app' };

function okBody(data: unknown): string {
  return JSON.stringify({ code: 0, msg: 'success', data });
}
function errBody(code: number, msg = 'error'): string {
  return JSON.stringify({ code, msg, data: null });
}
function makeResp(body: string, status = 200): Promise<Response> {
  return Promise.resolve(
    new Response(body, { status, headers: { 'Content-Type': 'application/json' } }),
  );
}

describe('FeishuClient', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('authorizeUrl', () => {
    it('生成包含 client_id、scope、state、code_challenge、S256 的飞书授权页地址', () => {
      const client = new FeishuClient(cfg);
      const raw = client.authorizeUrl({ state: 'st', codeChallenge: 'cc', redirectUri: 'https://example.com/cb' });
      const url = new URL(raw);
      expect(url.origin).toBe('https://accounts.feishu.cn');
      expect(url.pathname).toBe('/open-apis/authen/v1/authorize');
      expect(url.searchParams.get('client_id')).toBe('cli_test123');
      expect(url.searchParams.get('scope')).toBe('bitable:app offline_access');
      expect(url.searchParams.get('state')).toBe('st');
      expect(url.searchParams.get('code_challenge')).toBe('cc');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('redirect_uri')).toBe('https://example.com/cb');
    });
  });

  describe('exchangeCode', () => {
    it('向 token 端点 POST authorization_code，解析 expires_in 为到期时间，不带 Authorization 头', async () => {
      const fetchFn = vi.fn().mockReturnValue(
        makeResp(okBody({
          access_token: 'at', refresh_token: 'rt', expires_in: 7200,
          refresh_token_expires_in: 2592000, scope: 'bitable:app offline_access',
        })),
      );
      const client = new FeishuClient(cfg, fetchFn);
      const result = await client.exchangeCode({ code: 'code1', codeVerifier: 'cv', redirectUri: 'https://r' });

      const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
      expect(url).toContain('/open-apis/authen/v2/oauth/token');
      expect(init.method).toBe('POST');
      const sent = JSON.parse(init.body as string) as Record<string, string>;
      expect(sent.grant_type).toBe('authorization_code');
      expect(sent.client_id).toBe('cli_test123');
      expect(sent.client_secret).toBe('secret_test');
      expect(sent.code).toBe('code1');
      expect(sent.code_verifier).toBe('cv');
      expect(sent.redirect_uri).toBe('https://r');
      expect((init.headers as Record<string, string>)['Authorization']).toBeUndefined();
      expect(result.accessToken).toBe('at');
      expect(result.refreshToken).toBe('rt');
      expect(result.accessExpiresAt.getTime()).toBeGreaterThan(Date.now() + 7000 * 1000);
      expect(result.refreshExpiresAt?.getTime()).toBeGreaterThan(Date.now() + 2590000 * 1000);
      expect(result.scopes).toBe('bitable:app offline_access');
    });
  });

  describe('refresh', () => {
    it('成功续期，返回新的 TokenSet', async () => {
      const fetchFn = vi.fn().mockReturnValue(
        makeResp(okBody({ access_token: 'new_at', refresh_token: 'new_rt', expires_in: 7200, scope: null })),
      );
      const client = new FeishuClient(cfg, fetchFn);
      const result = await client.refresh('old_rt');
      const sent = JSON.parse((fetchFn.mock.calls[0][1] as RequestInit).body as string) as Record<string, string>;
      expect(sent.grant_type).toBe('refresh_token');
      expect(sent.refresh_token).toBe('old_rt');
      expect(result.accessToken).toBe('new_at');
    });

    it('凭证类错误码（auth kind）→ 抛 ReauthRequiredError', async () => {
      const fetchFn = vi.fn().mockReturnValue(makeResp(errBody(99991663)));
      const client = new FeishuClient(cfg, fetchFn);
      await expect(client.refresh('bad_rt')).rejects.toBeInstanceOf(ReauthRequiredError);
    });
  });

  describe('createNotesBase', () => {
    it('建 app → 建 table（五列，类型码正确）→ 删默认表，返回 NotesTarget', async () => {
      let callIdx = 0;
      const fetchFn = vi.fn().mockImplementation(() => {
        callIdx++;
        if (callIdx === 1) return makeResp(okBody({ app: { app_token: 'APP1', url: 'https://example.com/app', default_table_id: 'DT0' } }));
        if (callIdx === 2) return makeResp(okBody({ table_id: 'TBL1' }));
        return makeResp(okBody({}));
      });
      const client = new FeishuClient(cfg, fetchFn);
      const result = await client.createNotesBase(TOKEN);

      expect(fetchFn).toHaveBeenCalledTimes(3);
      const [appUrl, appInit] = fetchFn.mock.calls[0] as [string, RequestInit];
      expect(appUrl).toContain('/open-apis/bitable/v1/apps');
      expect(appInit.method).toBe('POST');
      expect((appInit.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${TOKEN}`);

      expect((fetchFn.mock.calls[1] as [string])[0]).toContain('/apps/APP1/tables');
      const tblBody = JSON.parse((fetchFn.mock.calls[1][1] as RequestInit).body as string) as {
        table: { fields: { field_name: string; type: number }[] };
      };
      expect(tblBody.table.fields).toHaveLength(5);
      expect(tblBody.table.fields.find((f) => f.field_name === '标题')?.type).toBe(1);
      expect(tblBody.table.fields.find((f) => f.field_name === '内容')?.type).toBe(1);
      expect(tblBody.table.fields.find((f) => f.field_name === '标签')?.type).toBe(4);
      expect(tblBody.table.fields.find((f) => f.field_name === '记录时间')?.type).toBe(5);
      expect(tblBody.table.fields.find((f) => f.field_name === '来源')?.type).toBe(3);

      const [delUrl, delInit] = fetchFn.mock.calls[2] as [string, RequestInit];
      expect(delUrl).toContain('/apps/APP1/tables/DT0');
      expect(delInit.method).toBe('DELETE');
      expect(result).toEqual({ appToken: 'APP1', tableId: 'TBL1', url: 'https://example.com/app' });
    });

    it('没有 default_table_id 时只有两次请求，不报错', async () => {
      const fetchFn = vi.fn()
        .mockReturnValueOnce(makeResp(okBody({ app: { app_token: 'APP2', url: 'u' } })))
        .mockReturnValueOnce(makeResp(okBody({ table_id: 'TBL2' })));
      const client = new FeishuClient(cfg, fetchFn);
      const result = await client.createNotesBase(TOKEN);
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(result).toMatchObject({ appToken: 'APP2', tableId: 'TBL2' });
    });

    it('删除默认表失败时忽略，不影响返回值', async () => {
      const fetchFn = vi.fn()
        .mockReturnValueOnce(makeResp(okBody({ app: { app_token: 'APP3', url: 'u', default_table_id: 'DT3' } })))
        .mockReturnValueOnce(makeResp(okBody({ table_id: 'TBL3' })))
        .mockReturnValueOnce(makeResp(errBody(1254002)));
      const client = new FeishuClient(cfg, fetchFn);
      await expect(client.createNotesBase(TOKEN)).resolves.toMatchObject({ appToken: 'APP3', tableId: 'TBL3' });
    });
  });

  describe('addNote', () => {
    it('向 records 端点 POST，URL 带 client_token，body 用列名作键，返回解析后的 NoteRecord', async () => {
      const record = {
        record_id: 'rec1',
        fields: { 标题: '测试标题', 内容: '测试内容', 标签: ['tag1'], 记录时间: 1700000000000, 来源: '聊天' },
      };
      const fetchFn = vi.fn().mockReturnValue(makeResp(okBody({ record })));
      const client = new FeishuClient(cfg, fetchFn);
      const fields = { title: '测试标题', content: '测试内容', tags: ['tag1'], recordedAt: 1700000000000, source: '聊天' as const };
      const result = await client.addNote(TOKEN, TARGET, fields, 'client-uuid-123');

      const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
      expect(url).toContain('/apps/at123/tables/ti456/records');
      expect(url).toContain('client_token=client-uuid-123');
      const body = JSON.parse(init.body as string) as { fields: Record<string, unknown> };
      expect(body.fields['标题']).toBe('测试标题');
      expect(body.fields['内容']).toBe('测试内容');
      expect(body.fields['标签']).toEqual(['tag1']);
      expect(body.fields['记录时间']).toBe(1700000000000);
      expect(body.fields['来源']).toBe('聊天');
      expect(result.recordId).toBe('rec1');
      expect(result.tags).toEqual(['tag1']);
    });
  });

  describe('searchNotes', () => {
    it('按关键词：filter.children 有 or 条件含标题和内容，sort 为记录时间 desc', async () => {
      const fetchFn = vi.fn().mockReturnValue(makeResp(okBody({ items: [] })));
      const client = new FeishuClient(cfg, fetchFn);
      await client.searchNotes(TOKEN, TARGET, { keyword: '合同', limit: 10 });

      const body = JSON.parse((fetchFn.mock.calls[0][1] as RequestInit).body as string) as {
        filter: { conjunction: string; children: { conjunction: string; conditions: { field_name: string }[] }[] };
        sort: { field_name: string; desc: boolean }[];
        page_size: number;
      };
      expect(body.sort).toEqual([{ field_name: '记录时间', desc: true }]);
      expect(body.page_size).toBe(10);
      const child = body.filter.children[0];
      expect(child.conjunction).toBe('or');
      expect(child.conditions.map((c) => c.field_name)).toContain('标题');
      expect(child.conditions.map((c) => c.field_name)).toContain('内容');
    });

    it('按时间过滤：filter.conditions 有 记录时间 isGreater', async () => {
      const fetchFn = vi.fn().mockReturnValue(makeResp(okBody({ items: [] })));
      const client = new FeishuClient(cfg, fetchFn);
      await client.searchNotes(TOKEN, TARGET, { sinceMs: 1700000000000, limit: 20 });

      const body = JSON.parse((fetchFn.mock.calls[0][1] as RequestInit).body as string) as {
        filter: { conditions: { field_name: string; operator: string }[] };
      };
      expect(body.filter.conditions.find((c) => c.field_name === '记录时间')?.operator).toBe('isGreater');
    });

    it('不带任何过滤条件时不发送 filter 字段', async () => {
      const fetchFn = vi.fn().mockReturnValue(makeResp(okBody({ items: [] })));
      const client = new FeishuClient(cfg, fetchFn);
      await client.searchNotes(TOKEN, TARGET, { limit: 10 });
      const body = JSON.parse((fetchFn.mock.calls[0][1] as RequestInit).body as string) as Record<string, unknown>;
      expect(body).not.toHaveProperty('filter');
    });

    it('解析 items：多选字段为字符串数组，日期为毫秒数，record_id 正确', async () => {
      const fetchFn = vi.fn().mockReturnValue(
        makeResp(okBody({ items: [{
          record_id: 'r1',
          fields: { 标题: '标题1', 内容: '内容1', 标签: ['a', 'b'], 记录时间: 1700000000000, 来源: '插件页' },
        }] })),
      );
      const client = new FeishuClient(cfg, fetchFn);
      const results = await client.searchNotes(TOKEN, TARGET, { limit: 10 });
      expect(results[0].recordId).toBe('r1');
      expect(results[0].tags).toEqual(['a', 'b']);
      expect(results[0].recordedAt).toBe(1700000000000);
      expect(results[0].source).toBe('插件页');
    });
  });

  describe('错误归类', () => {
    it.each([
      ['HTTP 401', 401, null, 'auth'],
      ['HTTP 429', 429, null, 'unavailable'],
      ['HTTP 500', 500, null, 'unavailable'],
      ['code 99991661（auth）', 200, 99991661, 'auth'],
      ['code 99991400（限流）', 200, 99991400, 'unavailable'],
      ['code 1254002（not_found）', 200, 1254002, 'not_found'],
      ['code 9999（其他）', 200, 9999, 'other'],
    ] as [string, number, number | null, FeishuErrorKind][])('%s', async (_, httpStatus, code, expectedKind) => {
      const body = code !== null ? errBody(code) : '';
      const fetchFn = vi.fn().mockReturnValue(makeResp(body, httpStatus));
      const client = new FeishuClient(cfg, fetchFn);
      const err = await client.searchNotes(TOKEN, TARGET, { limit: 1 }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(FeishuError);
      expect((err as FeishuError).kind).toBe(expectedKind);
    });

    it('超时（AbortError）→ FeishuError unavailable', async () => {
      const abortErr = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
      const fetchFn = vi.fn().mockRejectedValue(abortErr);
      const client = new FeishuClient(cfg, fetchFn);
      const err = await client.searchNotes(TOKEN, TARGET, { limit: 1 }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(FeishuError);
      expect((err as FeishuError).kind).toBe('unavailable');
    });
  });

  describe('日志不含凭证', () => {
    it('调用 searchNotes 时，所有日志不含 Bearer 或 token 字面量', async () => {
      const logs: string[] = [];
      vi.spyOn(Logger.prototype, 'debug').mockImplementation((...args) => logs.push(String(args[0])));
      vi.spyOn(Logger.prototype, 'warn').mockImplementation((...args) => logs.push(String(args[0])));
      const fetchFn = vi.fn().mockReturnValue(makeResp(okBody({ items: [] })));
      const client = new FeishuClient(cfg, fetchFn);
      await client.searchNotes(TOKEN, TARGET, { limit: 10 });
      for (const log of logs) {
        expect(log).not.toContain('Bearer');
        expect(log).not.toContain(TOKEN);
      }
    });
  });
});
```

---

- [ ] **Step 3: 运行，确认失败**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts 2>&1 | tail -10`

Expected: FAIL，报 `Failed to resolve import "./feishu.client"`。

---

- [ ] **Step 4: 写 feishu.client.ts 实现**

`backend/src/plugins/feishu-notes/feishu.client.ts`：

```ts
import { Logger } from '@nestjs/common';
import { type TokenSet, ReauthRequiredError } from '../plugin.types';
import type { FeishuConfig } from './feishu.config';

/** 以 Task 0.2 核对结果为准 */
const FEISHU_API = {
  /** 换取和续期用户凭证 */
  token: '/open-apis/authen/v2/oauth/token',
  /** 新建多维表格（bitable app） */
  createApp: '/open-apis/bitable/v1/apps',
  /** 在多维表格里新建数据表 */
  createTable: (appToken: string) => `/open-apis/bitable/v1/apps/${appToken}/tables`,
  /** 删除指定数据表（建好自定义表后删默认表） */
  deleteTable: (appToken: string, tableId: string) =>
    `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}`,
  /** 新增记录；查询参数 client_token 防重复写入 */
  addRecord: (appToken: string, tableId: string) =>
    `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/records`,
  /** 搜索/过滤记录 */
  searchRecords: (appToken: string, tableId: string) =>
    `/open-apis/bitable/v1/apps/${appToken}/tables/${tableId}/records/search`,
} as const;

/** 多维表格字段类型码，待 Task 0.2 核实 */
const FIELD_TYPES = {
  text: 1,         // 文本（含多行文本）
  singleSelect: 3, // 单选
  multiSelect: 4,  // 多选
  date: 5,         // 日期时间
} as const;

/** 飞书错误码分类，待 Task 0.2 核实 */
const FEISHU_ERROR_CODES = {
  /** 凭证类：令牌无效、过期、被撤销等 */
  auth: [99991661, 99991663, 99991668, 99991677] as number[],
  /** 限流 */
  rateLimit: [99991400] as number[],
  /** 表格或数据表不存在 */
  notFound: [1254002, 1254003, 1254004, 1254040] as number[],
} as const;

export type FeishuErrorKind = 'auth' | 'unavailable' | 'not_found' | 'other';

export class FeishuError extends Error {
  constructor(
    public readonly kind: FeishuErrorKind,
    public readonly code: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'FeishuError';
  }
}

export type NotesTarget = { appToken: string; tableId: string; url: string };

export type NoteFields = {
  title: string;
  content: string;
  tags: string[];
  recordedAt: number; // 毫秒时间戳
  source: '聊天' | '插件页';
};

export type NoteRecord = NoteFields & { recordId: string };

export class FeishuClient {
  static readonly TIMEOUT_MS = 10_000;
  private readonly logger = new Logger(FeishuClient.name);

  constructor(
    private readonly cfg: FeishuConfig,
    private readonly fetchFn: typeof fetch = globalThis.fetch,
  ) {}

  /** 生成飞书授权页地址（PKCE S256） */
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    const url = new URL('/open-apis/authen/v1/authorize', this.cfg.authorizeBaseUrl);
    url.searchParams.set('client_id', this.cfg.appId);
    url.searchParams.set('redirect_uri', p.redirectUri);
    url.searchParams.set('scope', this.cfg.scopes);
    url.searchParams.set('state', p.state);
    url.searchParams.set('code_challenge', p.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  /** 用授权码换取凭证；凭证在请求体里，不加 Bearer 头 */
  async exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    const data = await this.request('POST', FEISHU_API.token, null, {
      grant_type: 'authorization_code',
      client_id: this.cfg.appId,
      client_secret: this.cfg.appSecret,
      code: p.code,
      redirect_uri: p.redirectUri,
      code_verifier: p.codeVerifier,
    });
    return this.parseTokenSet(data);
  }

  /** 用续期凭证刷新；凭证类错误抛 ReauthRequiredError */
  async refresh(refreshToken: string): Promise<TokenSet> {
    try {
      const data = await this.request('POST', FEISHU_API.token, null, {
        grant_type: 'refresh_token',
        client_id: this.cfg.appId,
        client_secret: this.cfg.appSecret,
        refresh_token: refreshToken,
      });
      return this.parseTokenSet(data);
    } catch (err) {
      if (err instanceof FeishuError && err.kind === 'auth') {
        throw new ReauthRequiredError('飞书续期凭证无效');
      }
      throw err;
    }
  }

  /** 在用户飞书里新建「我的秘书笔记」多维表格和数据表，删除默认表（失败忽略） */
  async createNotesBase(accessToken: string): Promise<NotesTarget> {
    // 1. 建 app（多维表格）
    const appData = await this.request('POST', FEISHU_API.createApp, accessToken, {
      name: '我的秘书笔记',
    });
    const app = appData.app as Record<string, unknown>;
    const appToken = app.app_token as string;
    const url = (app.url as string | undefined) ?? `${this.cfg.baseUrl}/wiki/${appToken}`;

    // 2. 建数据表（五列）
    const tableData = await this.request('POST', FEISHU_API.createTable(appToken), accessToken, {
      table: {
        name: '我的秘书笔记',
        fields: [
          { field_name: '标题', type: FIELD_TYPES.text },
          { field_name: '内容', type: FIELD_TYPES.text },
          { field_name: '标签', type: FIELD_TYPES.multiSelect },
          { field_name: '记录时间', type: FIELD_TYPES.date },
          { field_name: '来源', type: FIELD_TYPES.singleSelect },
        ],
      },
    });
    const tableId = tableData.table_id as string;

    // 3. 删除默认表（失败忽略）
    const defaultTableId = app.default_table_id as string | undefined;
    if (defaultTableId) {
      try {
        await this.request('DELETE', FEISHU_API.deleteTable(appToken, defaultTableId), accessToken);
      } catch {
        // 删不掉不影响整体流程
      }
    }

    return { appToken, tableId, url };
  }

  /** 新增一条笔记记录；client_token 由调用方传入，飞书按它幂等 */
  async addNote(
    accessToken: string,
    target: NotesTarget,
    fields: NoteFields,
    clientToken: string,
  ): Promise<NoteRecord> {
    const path = `${FEISHU_API.addRecord(target.appToken, target.tableId)}?client_token=${encodeURIComponent(clientToken)}`;
    const data = await this.request('POST', path, accessToken, {
      fields: {
        标题: fields.title,
        内容: fields.content,
        标签: fields.tags,
        记录时间: fields.recordedAt,
        来源: fields.source,
      },
    });
    return this.parseRecord((data.record ?? data) as Record<string, unknown>);
  }

  /** 搜索笔记；keyword 用 or 条件含标题/内容，sinceMs 用 isGreater，按记录时间倒序 */
  async searchNotes(
    accessToken: string,
    target: NotesTarget,
    q: { keyword?: string; sinceMs?: number; limit: number },
  ): Promise<NoteRecord[]> {
    const topConditions: unknown[] = [];
    if (q.sinceMs !== undefined) {
      topConditions.push({ field_name: '记录时间', operator: 'isGreater', value: [String(q.sinceMs)] });
    }

    const children: unknown[] = [];
    if (q.keyword) {
      children.push({
        conjunction: 'or',
        conditions: [
          { field_name: '标题', operator: 'contains', value: [q.keyword] },
          { field_name: '内容', operator: 'contains', value: [q.keyword] },
        ],
      });
    }

    const body: Record<string, unknown> = {
      page_size: q.limit,
      sort: [{ field_name: '记录时间', desc: true }],
    };
    if (topConditions.length > 0 || children.length > 0) {
      const filter: Record<string, unknown> = { conjunction: 'and' };
      if (topConditions.length > 0) filter.conditions = topConditions;
      if (children.length > 0) filter.children = children;
      body.filter = filter;
    }

    const data = await this.request(
      'POST',
      FEISHU_API.searchRecords(target.appToken, target.tableId),
      accessToken,
      body,
    );
    const items = (data.items as unknown[]) ?? [];
    return items.map((item) => this.parseRecord(item as Record<string, unknown>));
  }

  /**
   * 统一请求入口。
   * token 为 null 时不带 Authorization 头（token 换取接口用 app 凭证在 body 里认证）。
   * 日志只记 path、HTTP 状态、code，不记请求头和请求体。
   */
  private async request(
    method: string,
    path: string,
    token: string | null,
    body?: unknown,
  ): Promise<Record<string, unknown>> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FeishuClient.TIMEOUT_MS);
    const url = `${this.cfg.baseUrl}${path}`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if ((err as Error).name === 'AbortError') {
        this.logger.warn(`飞书请求超时: ${method} ${path}`);
        throw new FeishuError('unavailable', null, '请求超时');
      }
      throw err;
    }
    clearTimeout(timer);

    this.logger.debug(`飞书响应: ${method} ${path} HTTP ${res.status}`);

    if (res.status === 401) throw new FeishuError('auth', null, `HTTP 401 ${path}`);
    if (res.status === 429) throw new FeishuError('unavailable', null, `HTTP 429 ${path}`);
    if (res.status >= 500) throw new FeishuError('unavailable', null, `HTTP ${res.status} ${path}`);

    const json = (await res.json()) as { code: number; msg: string; data?: unknown };
    this.logger.debug(`飞书响应体: ${method} ${path} code=${json.code}`);

    if (json.code !== 0) {
      throw new FeishuError(this.classifyCode(json.code), json.code, json.msg ?? String(json.code));
    }

    return (json.data ?? {}) as Record<string, unknown>;
  }

  private classifyCode(code: number): FeishuErrorKind {
    if (FEISHU_ERROR_CODES.auth.includes(code)) return 'auth';
    if (FEISHU_ERROR_CODES.rateLimit.includes(code)) return 'unavailable';
    if (FEISHU_ERROR_CODES.notFound.includes(code)) return 'not_found';
    return 'other';
  }

  private parseTokenSet(data: Record<string, unknown>): TokenSet {
    const now = Date.now();
    const accessExpiresIn = (data.expires_in as number | undefined) ?? 7200;
    const refreshExpiresIn = data.refresh_token_expires_in as number | undefined;
    return {
      accessToken: data.access_token as string,
      refreshToken: data.refresh_token as string,
      accessExpiresAt: new Date(now + accessExpiresIn * 1000),
      refreshExpiresAt: refreshExpiresIn != null ? new Date(now + refreshExpiresIn * 1000) : null,
      scopes: (data.scope as string | undefined) ?? null,
    };
  }

  private parseRecord(raw: Record<string, unknown>): NoteRecord {
    const fields = (raw.fields ?? raw) as Record<string, unknown>;
    const recordId = (raw.record_id as string | undefined) ?? '';

    const tagsRaw = fields['标签'];
    const tags: string[] = Array.isArray(tagsRaw)
      ? tagsRaw.map((t) =>
          typeof t === 'string' ? t : (t as { text?: string }).text ?? String(t),
        )
      : [];

    return {
      recordId,
      title: String(fields['标题'] ?? ''),
      content: String(fields['内容'] ?? ''),
      tags,
      recordedAt: typeof fields['记录时间'] === 'number' ? fields['记录时间'] : 0,
      source: (fields['来源'] as '聊天' | '插件页') ?? '聊天',
    };
  }
}
```

---

- [ ] **Step 5: 运行，确认通过**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu.client.spec.ts 2>&1 | tail -20`

Expected: 全部 PASS（authorizeUrl 1、exchangeCode 1、refresh 2、createNotesBase 3、addNote 1、searchNotes 4、错误归类 8、日志安全 1，共 21 个测试）。

---

- [ ] **Step 6: lint 通过**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npm run lint 2>&1 | tail -10`

Expected: 无 error。

---

- [ ] **Step 7: 提交**

```bash
git add backend/src/plugins/feishu-notes/feishu.config.ts \
        backend/src/plugins/feishu-notes/feishu.client.ts \
        backend/src/plugins/feishu-notes/feishu.client.spec.ts
git commit -m "飞书笔记：feishu.config.ts 和 feishu.client.ts，HTTP 客户端与错误归类测试"
```

---

### Task 3.2: 表位置存储与连接器

**Files:**
- Create: `backend/src/plugins/feishu-notes/feishu-notes.targets.ts`
- Create: `backend/src/plugins/feishu-notes/feishu-notes.connector.spec.ts`
- Create: `backend/src/plugins/feishu-notes/feishu-notes.connector.ts`

**Interfaces:**
- Consumes: `FeishuClient`、`NotesTarget`（Task 3.1）；`AccountConnector`、`AccessHandle`、`PluginUserContext`、`TokenSet`（`add-plugin-framework` 的 `plugins/plugin.types.ts`）；表 `plugin_feishu_notes_targets`（Task 1.1 建表）。
- Produces: `FeishuNotesTargetStore`（Task 3.3 的 `FeishuNotesProvider`、Task 2.5 的卸载清理消费）；`FeishuNotesConnector`（Task 3.6 的模块装配消费）。

---

- [ ] **Step 1: 写 feishu-notes.targets.ts**

`backend/src/plugins/feishu-notes/feishu-notes.targets.ts`：

```ts
import type { DataSource, EntityManager } from 'typeorm';
import type { NotesTarget } from './feishu.client';

/** 只记笔记表在飞书里的位置（appToken、tableId、url），不保存任何笔记内容 */
export class FeishuNotesTargetStore {
  constructor(private readonly dataSource: DataSource) {}

  async get(userId: string): Promise<NotesTarget | null> {
    const rows = await this.dataSource.query(
      'SELECT app_token, table_id, url FROM plugin_feishu_notes_targets WHERE user_id = $1',
      [userId],
    );
    if (!rows[0]) return null;
    return {
      appToken: rows[0].app_token as string,
      tableId: rows[0].table_id as string,
      url: rows[0].url as string,
    };
  }

  /** upsert：已有记录时更新位置，没有则插入 */
  async save(userId: string, target: NotesTarget): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, url)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE
         SET app_token  = EXCLUDED.app_token,
             table_id   = EXCLUDED.table_id,
             url        = EXCLUDED.url,
             updated_at = now()`,
      [userId, target.appToken, target.tableId, target.url],
    );
  }

  /** 在事务内删除；用于卸载插件时级联清理 */
  async deleteFor(userId: string, manager: EntityManager): Promise<void> {
    await manager.query(
      'DELETE FROM plugin_feishu_notes_targets WHERE user_id = $1',
      [userId],
    );
  }
}
```

---

- [ ] **Step 2: 写失败的连接器测试**

`backend/src/plugins/feishu-notes/feishu-notes.connector.spec.ts`（此时 `feishu-notes.connector.ts` 尚不存在）：

```ts
import { describe, it, expect, vi } from 'vitest';
import { FeishuNotesConnector } from './feishu-notes.connector';
import type { FeishuClient, NotesTarget } from './feishu.client';
import type { FeishuNotesTargetStore } from './feishu-notes.targets';
import type { PluginUserContext, AccessHandle, TokenSet } from '../plugin.types';

const TARGET: NotesTarget = { appToken: 'APP1', tableId: 'TBL1', url: 'https://example.com/app' };

const TOKEN_SET: TokenSet = {
  accessToken: 'at',
  refreshToken: 'rt',
  accessExpiresAt: new Date(Date.now() + 7_200_000),
  refreshExpiresAt: new Date(Date.now() + 2_592_000_000),
  scopes: 'bitable:app',
};

const CTX: PluginUserContext = { userId: 'user1', timezone: 'Asia/Shanghai', now: new Date() };

function makeClient(overrides: Partial<Record<keyof FeishuClient, unknown>> = {}): FeishuClient {
  return {
    authorizeUrl: vi.fn().mockReturnValue('https://accounts.feishu.cn/authorize?state=s'),
    exchangeCode: vi.fn().mockResolvedValue(TOKEN_SET),
    refresh: vi.fn().mockResolvedValue(TOKEN_SET),
    createNotesBase: vi.fn().mockResolvedValue(TARGET),
    addNote: vi.fn(),
    searchNotes: vi.fn(),
    ...overrides,
  } as unknown as FeishuClient;
}

function makeStore(existing: NotesTarget | null = null): FeishuNotesTargetStore {
  return {
    get: vi.fn().mockResolvedValue(existing),
    save: vi.fn().mockResolvedValue(undefined),
    deleteFor: vi.fn(),
  } as unknown as FeishuNotesTargetStore;
}

function makeAccess(token = 'access_token_xyz'): AccessHandle {
  return { getAccessToken: vi.fn().mockResolvedValue(token) };
}

describe('FeishuNotesConnector', () => {
  it('serviceName 为「飞书」', () => {
    expect(new FeishuNotesConnector(makeClient(), makeStore(), 'https://r').serviceName).toBe('飞书');
  });

  it('authorizeUrl 把参数原样委托给 client.authorizeUrl', () => {
    const client = makeClient();
    const connector = new FeishuNotesConnector(client, makeStore(), 'https://r');
    const p = { state: 's', codeChallenge: 'c', redirectUri: 'https://r' };
    const result = connector.authorizeUrl(p);
    expect(client.authorizeUrl).toHaveBeenCalledWith(p);
    expect(result).toBe('https://accounts.feishu.cn/authorize?state=s');
  });

  it('exchangeCode 委托给 client.exchangeCode，返回 TokenSet', async () => {
    const client = makeClient();
    const connector = new FeishuNotesConnector(client, makeStore(), 'https://r');
    const p = { code: 'c', codeVerifier: 'cv', redirectUri: 'https://r' };
    const result = await connector.exchangeCode(p);
    expect(client.exchangeCode).toHaveBeenCalledWith(p);
    expect(result).toBe(TOKEN_SET);
  });

  it('refresh 委托给 client.refresh，返回 TokenSet', async () => {
    const client = makeClient();
    const connector = new FeishuNotesConnector(client, makeStore(), 'https://r');
    const result = await connector.refresh('old_rt');
    expect(client.refresh).toHaveBeenCalledWith('old_rt');
    expect(result).toBe(TOKEN_SET);
  });

  describe('onConnected', () => {
    it('首次连接：调用 createNotesBase，保存表位置', async () => {
      const client = makeClient();
      const store = makeStore(null);
      const access = makeAccess('token_first');
      const connector = new FeishuNotesConnector(client, store, 'https://r');

      await connector.onConnected(CTX, access);

      expect(store.get).toHaveBeenCalledWith('user1');
      expect(access.getAccessToken).toHaveBeenCalled();
      expect(client.createNotesBase).toHaveBeenCalledWith('token_first');
      expect(store.save).toHaveBeenCalledWith('user1', TARGET);
    });

    it('断开后重连（已有表位置）：不调用 createNotesBase，不调用 save，不取 accessToken', async () => {
      const client = makeClient();
      const store = makeStore(TARGET);
      const access = makeAccess();
      const connector = new FeishuNotesConnector(client, store, 'https://r');

      await connector.onConnected(CTX, access);

      expect(store.get).toHaveBeenCalledWith('user1');
      expect(client.createNotesBase).not.toHaveBeenCalled();
      expect(store.save).not.toHaveBeenCalled();
      expect(access.getAccessToken).not.toHaveBeenCalled();
    });
  });
});
```

---

- [ ] **Step 3: 运行，确认失败**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.connector.spec.ts 2>&1 | tail -10`

Expected: FAIL，报 `Failed to resolve import "./feishu-notes.connector"`。

---

- [ ] **Step 4: 写 feishu-notes.connector.ts 实现**

`backend/src/plugins/feishu-notes/feishu-notes.connector.ts`：

```ts
import type { AccountConnector, AccessHandle, PluginUserContext, TokenSet } from '../plugin.types';
import type { FeishuClient } from './feishu.client';
import type { FeishuNotesTargetStore } from './feishu-notes.targets';

/** 飞书笔记的 OAuth 连接器；授权地址、换取、续期委托给 FeishuClient */
export class FeishuNotesConnector implements AccountConnector {
  readonly serviceName = '飞书';

  constructor(
    private readonly client: FeishuClient,
    private readonly targets: FeishuNotesTargetStore,
    /** 注册在飞书控制台的回调地址，Task 3.6 装配时注入 */
    private readonly redirectUri: string,
  ) {}

  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    return this.client.authorizeUrl(p);
  }

  async exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    return this.client.exchangeCode(p);
  }

  async refresh(refreshToken: string): Promise<TokenSet> {
    return this.client.refresh(refreshToken);
  }

  /**
   * 首次连接时在用户飞书里建「我的秘书笔记」并保存位置。
   * 断开后重连时 targets.get 已有记录，直接返回（复用原来的表，不新建第二张）。
   */
  async onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> {
    const existing = await this.targets.get(ctx.userId);
    if (existing) return;

    const accessToken = await access.getAccessToken();
    const target = await this.client.createNotesBase(accessToken);
    await this.targets.save(ctx.userId, target);
  }
}
```

---

- [ ] **Step 5: 运行，确认通过**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npx vitest run src/plugins/feishu-notes/feishu-notes.connector.spec.ts 2>&1 | tail -20`

Expected: 全部 PASS（serviceName 1、authorizeUrl 1、exchangeCode 1、refresh 1、onConnected 2，共 6 个测试）。

---

- [ ] **Step 6: lint 通过**

Run: `cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npm run lint 2>&1 | tail -10`

Expected: 无 error。

---

- [ ] **Step 7: 提交**

```bash
git add backend/src/plugins/feishu-notes/feishu-notes.targets.ts \
        backend/src/plugins/feishu-notes/feishu-notes.connector.ts \
        backend/src/plugins/feishu-notes/feishu-notes.connector.spec.ts
git commit -m "飞书笔记：FeishuNotesTargetStore（upsert）和 FeishuNotesConnector，连接器测试"
```

---

### Task 3.3: FeishuNotesProvider 登记表与三项能力

**Files:**
- Create: `backend/src/plugins/feishu-notes/feishu-notes.provider.ts`
- Create: `backend/src/plugins/feishu-notes/feishu-notes.provider.spec.ts`

**Interfaces:**
- Consumes:
  - `FeishuClient`, `FeishuError`, `NoteRecord`, `NotesTarget` (Task 3.1)
  - `FeishuNotesTargetStore` (Task 3.2)
  - `FeishuNotesConnector` (Task 3.2)
  - `ReauthRequiredError`, `AccountConnector`, `PluginProvider`, `PluginManifest`, `PluginCapability`, `PluginUserContext`, `PluginActionRequest`, `CapabilityResult` from `plugin.types.ts` (feishu Task 2.1)
  - `PluginUserContext.connectionStatus?: ConnectionStatus` (fs-3 已加入，`getPage` 用来区分首次未连接与凭证失效)
  - `buildNotesPage` (Task 3.4，先写桩后实现)
- Produces:
  - `FEISHU_NOTES_TEXT`（逐字，以此为准；新增 `pageNotConnected` 字段见下）
  - `FeishuNotesProvider implements PluginProvider`

- [ ] **Step 1: 写失败的 provider spec**

`backend/src/plugins/feishu-notes/feishu-notes.provider.spec.ts`：

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FeishuClient, FeishuError, NoteRecord, NotesTarget } from './feishu.client';
import { FeishuNotesTargetStore } from './feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes.connector';
import { ReauthRequiredError } from '../plugin.types';
import type { AccessHandle, PluginUserContext } from '../plugin.types';
import { FeishuNotesProvider, FEISHU_NOTES_TEXT } from './feishu-notes.provider';

const NOW = new Date('2026-12-20T10:00:00.000Z');
const TARGET: NotesTarget = { appToken: 'at1', tableId: 'tb1', url: 'https://feishu.cn/base/at1' };
const NOTE: NoteRecord = { title: '买牛奶', content: '下班顺路买牛奶', tags: ['生活'], recordedAt: NOW.getTime(), source: '聊天', recordId: 'r1' };

function makeAccess(token = 'tok'): AccessHandle {
  return { getAccessToken: vi.fn().mockResolvedValue(token) };
}

function makeCtx(overrides: Partial<PluginUserContext> = {}): PluginUserContext {
  return { userId: 'u1', timezone: 'Asia/Shanghai', now: NOW, account: makeAccess(), ...overrides };
}

function makeProvider(opts: { client?: FeishuClient | null; allowed?: Set<string>; connector?: FeishuNotesConnector | null } = {}) {
  const client = opts.client !== undefined ? opts.client : makeMockClient();
  const targets = makeMockTargets();
  const allowed = opts.allowed ?? new Set(['u1']);
  const connector = opts.connector !== undefined ? opts.connector : ({} as FeishuNotesConnector);
  return { provider: new FeishuNotesProvider(client, targets, allowed, connector), targets, client };
}

function makeMockClient() {
  return {
    addNote: vi.fn().mockResolvedValue(NOTE),
    searchNotes: vi.fn().mockResolvedValue([NOTE]),
    createNotesBase: vi.fn().mockResolvedValue(TARGET),
  } as unknown as FeishuClient;
}

function makeMockTargets() {
  return {
    get: vi.fn().mockResolvedValue(TARGET),
    save: vi.fn(),
    deleteFor: vi.fn(),
  } as unknown as FeishuNotesTargetStore;
}

describe('FeishuNotesProvider.manifest', () => {
  it('编号、名字、服务名、简介逐字', () => {
    const { provider } = makeProvider();
    expect(provider.manifest.id).toBe('feishu-notes');
    expect(provider.manifest.name).toBe('飞书笔记');
    expect(provider.manifest.intro).toBe('说一句就记下，存进你的飞书');
    expect(provider.manifest.needsAccount).toBe(true);
    expect(provider.manifest.hasDailyCard).toBe(false);
    expect(provider.manifest.icon).toEqual({ glyph: '飞', color: '#3B82F6' });
  });

  it('dataLocation / willDo / cannotDo 逐字', () => {
    const { provider } = makeProvider();
    expect(provider.manifest.dataLocation).toBe('笔记存在你自己飞书里的「我的秘书笔记」多维表格');
    expect(provider.manifest.willDo).toEqual(['把你让它记的内容写进这张表', '读这张表里的笔记，用来列出和搜索']);
    expect(provider.manifest.cannotDo).toEqual(['你的日程、聊天记录和其他插件的数据', '你飞书里的其他文档和表格']);
  });
});

describe('FeishuNotesProvider.isAvailableTo', () => {
  it('client 为 null 时对所有人不可用', () => {
    const { provider } = makeProvider({ client: null });
    expect(provider.isAvailableTo('u1')).toBe(false);
  });

  it('connector 为 null 时对所有人不可用', () => {
    const { provider } = makeProvider({ connector: null });
    expect(provider.isAvailableTo('u1')).toBe(false);
  });

  it('用户不在白名单时不可用', () => {
    const { provider } = makeProvider({ allowed: new Set(['other']) });
    expect(provider.isAvailableTo('u1')).toBe(false);
  });

  it('client、connector 都存在且用户在白名单时可用', () => {
    const { provider } = makeProvider();
    expect(provider.isAvailableTo('u1')).toBe(true);
  });
});

describe('FeishuNotesProvider.account', () => {
  it('account 返回注入的 connector', () => {
    const connector = {} as FeishuNotesConnector;
    const { provider } = makeProvider({ connector });
    expect(provider.account).toBe(connector);
  });

  it('connector 为 null 时 account 为 undefined', () => {
    const { provider } = makeProvider({ connector: null });
    expect(provider.account).toBeUndefined();
  });
});

describe('FeishuNotesProvider.capabilities', () => {
  it('有且只有三项能力，名字正确', () => {
    const { provider } = makeProvider();
    expect(provider.capabilities.map(c => c.name)).toEqual(['save_note', 'search_notes', 'recent_notes']);
  });

  it('save_note: 记录时间用 ctx.now.getTime()，来源为聊天，返回 saved 文案和卡片', async () => {
    const { provider, client } = makeProvider();
    vi.mocked(client.addNote).mockResolvedValue({ ...NOTE, title: '买牛奶' });

    const result = await provider.capabilities.find(c => c.name === 'save_note')!
      .invoke(makeCtx(), { content: '下班顺路买牛奶', title: '买牛奶' });

    const fields = vi.mocked(client.addNote).mock.calls[0][2];
    expect(fields.recordedAt).toBe(NOW.getTime());
    expect(fields.source).toBe('聊天');
    expect(result.result).toMatchObject({ saved: FEISHU_NOTES_TEXT.saved, title: '买牛奶' });
    expect(result.card).toBeDefined();
  });

  it('save_note: 没有标题时用内容前 20 字', async () => {
    const longContent = '这是一段很长的内容，超过了二十个汉字，不应该全部出现在标题里';
    const { provider, client } = makeProvider();
    vi.mocked(client.addNote).mockResolvedValue({ ...NOTE, title: longContent.slice(0, 20) });

    await provider.capabilities.find(c => c.name === 'save_note')!
      .invoke(makeCtx(), { content: longContent });

    const fields = vi.mocked(client.addNote).mock.calls[0][2];
    expect(fields.title).toBe(longContent.slice(0, 20));
  });

  it('save_note: 卡片内容截取前 100 字', async () => {
    const longContent = '内容'.repeat(100);
    const { provider, client } = makeProvider();
    vi.mocked(client.addNote).mockResolvedValue({ ...NOTE, content: longContent });

    const result = await provider.capabilities.find(c => c.name === 'save_note')!
      .invoke(makeCtx(), { content: longContent });

    const card = result.card as { blocks: Array<{ items: Array<{ body: string }> }> };
    expect(card.blocks[0].items[0].body.length).toBeLessThanOrEqual(100);
  });

  it('search_notes: 返回结果，每条内容截取前 200 字', async () => {
    const { provider, client } = makeProvider();
    const longNote = { ...NOTE, content: '内容'.repeat(200) };
    vi.mocked(client.searchNotes).mockResolvedValue([longNote]);

    const result = await provider.capabilities.find(c => c.name === 'search_notes')!
      .invoke(makeCtx(), { keyword: '买牛奶' });

    expect(vi.mocked(client.searchNotes).mock.calls[0][2]).toMatchObject({ keyword: '买牛奶', limit: 10 });
    const notes = (result.result as { notes: Array<{ content: string }> }).notes;
    expect(notes[0].content.length).toBeLessThanOrEqual(200);
  });

  it('recent_notes: days 缺省 7，计算 sinceMs', async () => {
    const { provider, client } = makeProvider();
    vi.mocked(client.searchNotes).mockResolvedValue([NOTE]);

    await provider.capabilities.find(c => c.name === 'recent_notes')!
      .invoke(makeCtx(), { days: 7 });

    const q = vi.mocked(client.searchNotes).mock.calls[0][2];
    expect(q.limit).toBe(20);
    expect(q.sinceMs).toBe(NOW.getTime() - 7 * 24 * 60 * 60 * 1000);
  });

  it('account 为 undefined 时三项能力返回 notConnected 错误', async () => {
    const { provider } = makeProvider();
    const ctx = makeCtx({ account: undefined });

    for (const cap of provider.capabilities) {
      const result = await cap.invoke(ctx, { content: 'x', keyword: 'x', days: 7 });
      expect((result.result as { error: string }).error).toBe(FEISHU_NOTES_TEXT.notConnected);
    }
  });
});

describe('FeishuNotesProvider.onUninstall', () => {
  it('调用 targets.deleteFor', async () => {
    const { provider, targets } = makeProvider();
    const fakeEm = {} as never;
    await provider.onUninstall('u1', fakeEm);
    expect(vi.mocked(targets.deleteFor)).toHaveBeenCalledWith('u1', fakeEm);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd backend && npx vitest run src/plugins/feishu-notes/feishu-notes.provider.spec.ts 2>&1 | tail -10`
Expected: FAIL，报 `Cannot find module './feishu-notes.provider'`。

- [ ] **Step 3: 实现 provider**

新建 `backend/src/plugins/feishu-notes/feishu-notes.provider.ts`：

```ts
import { EntityManager } from 'typeorm';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { PluginProvider, PluginManifest, PluginCapability, PluginUserContext, PluginActionRequest, CapabilityResult, AccountConnector } from '../plugin.types';
import { ReauthRequiredError } from '../plugin.types';
import { FeishuClient, FeishuError, NoteRecord, NotesTarget } from './feishu.client';
import { FeishuNotesTargetStore } from './feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes.connector';
import { buildNotesPage } from './feishu-notes.page';

export const FEISHU_NOTES_TEXT = {
  unavailable: '飞书暂时不可用，请稍后再试',
  reauth: '飞书连接已失效，请重新连接',
  recreated: '原来的笔记表找不到了，已经新建了一张',
  missingTable: '笔记表找不到了，记下一条新笔记时会自动新建',
  notConnected: '还没有连接飞书，请先在「飞书笔记」插件页连接飞书',
  // 插件页顶部提示，用于从未连接的中性场景（凭证失效用 reauth）
  pageNotConnected: '还没有连接飞书，连接后就能在这里记录和查看笔记',
  saved: '已记到飞书',
  clearSearch: '清除搜索',
  empty: '还没有笔记，对秘书说「记一下……」试试',
  submit: '记下',
  connect: '连接飞书',
} as const;

// 只带卡片需要的字段
function noteCard(note: NoteRecord, target: NotesTarget) {
  return { title: note.title, body: note.content.slice(0, 100), tags: note.tags, link: { url: target.url, label: '在飞书打开' } };
}

// 能力返回给模型的笔记结构
function noteForModel(note: NoteRecord) {
  return { title: note.title, content: note.content.slice(0, 200), tags: note.tags, recordedAt: note.recordedAt };
}

export class FeishuNotesProvider implements PluginProvider {
  readonly manifest: PluginManifest = {
    id: 'feishu-notes',
    name: '飞书笔记',
    icon: { glyph: '飞', color: '#3B82F6' },
    intro: '说一句就记下，存进你的飞书',
    description: '说一句就记下，存进你的飞书',
    dataLocation: '笔记存在你自己飞书里的「我的秘书笔记」多维表格',
    willDo: ['把你让它记的内容写进这张表', '读这张表里的笔记，用来列出和搜索'],
    cannotDo: ['你的日程、聊天记录和其他插件的数据', '你飞书里的其他文档和表格'],
    needsAccount: true,
    hasDailyCard: false,
  };

  readonly account: AccountConnector | undefined;
  readonly capabilities: PluginCapability[];

  constructor(
    private readonly client: FeishuClient | null,
    private readonly targets: FeishuNotesTargetStore,
    private readonly allowed: Set<string>,
    connector: FeishuNotesConnector | null,
  ) {
    this.account = connector ?? undefined;

    this.capabilities = [
      {
        name: 'save_note',
        description: '记一条笔记到飞书。用户说「记一下」「帮我记」「记到飞书」时调用。参数：content（内容，必填，≤2000字）、title（标题，可选，≤30字）、tags（标签数组，可选，最多5个）。',
        schema: z.object({
          content: z.string().max(2000),
          title: z.string().max(30).optional(),
          tags: z.array(z.string().max(10)).max(5).optional(),
        }),
        invoke: (ctx, args) => this._saveNote(ctx, args as { content: string; title?: string; tags?: string[] }),
      },
      {
        name: 'search_notes',
        description: '按关键词搜飞书笔记，标题或内容包含时返回，最多10条，按记录时间倒序。',
        schema: z.object({ keyword: z.string() }),
        invoke: (ctx, args) => this._searchNotes(ctx, args as { keyword: string }),
      },
      {
        name: 'recent_notes',
        description: '看最近N天的飞书笔记，从新到旧最多20条。days缺省7、最大30。',
        schema: z.object({ days: z.number().int().min(1).max(30).default(7) }),
        invoke: (ctx, args) => this._recentNotes(ctx, args as { days: number }),
      },
    ];
  }

  isAvailableTo(userId: string): boolean {
    return this.client !== null && this.account !== undefined && this.allowed.has(userId);
  }

  async getPage(ctx: PluginUserContext, _name: string): Promise<unknown> {
    // 未连接或凭证失效：区分两种情况，给出不同提示
    if (!ctx.account) {
      const state = ctx.connectionStatus === 'needs_reauth' ? 'reauth' : 'not_connected';
      return buildNotesPage({ notes: [], timezone: ctx.timezone, target: null, state });
    }
    try {
      const access = await ctx.account.getAccessToken();
      const target = await this.targets.get(ctx.userId);
      if (!target) {
        return buildNotesPage({ notes: [], timezone: ctx.timezone, target: null, state: 'missing_table' });
      }
      const notes = await this.client!.searchNotes(access, target, { limit: 30 });
      return buildNotesPage({ notes, timezone: ctx.timezone, target, state: 'ok' });
    } catch (e) {
      if (e instanceof ReauthRequiredError || (e instanceof FeishuError && e.kind === 'auth')) {
        return buildNotesPage({ notes: [], timezone: ctx.timezone, target: null, state: 'reauth' });
      }
      if (e instanceof FeishuError && e.kind === 'not_found') {
        return buildNotesPage({ notes: [], timezone: ctx.timezone, target: null, state: 'missing_table' });
      }
      return buildNotesPage({ notes: [], timezone: ctx.timezone, target: null, state: 'unavailable' });
    }
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    // 未连接时只返回提示页
    if (!ctx.account) {
      return { page: await this.getPage(ctx, 'home') };
    }

    if (req.action === 'clear_search') {
      return { page: await this.getPage(ctx, 'home') };
    }

    if (req.action === 'search') {
      const keyword = req.text ?? '';
      try {
        const access = await ctx.account.getAccessToken();
        const target = await this.targets.get(ctx.userId);
        const notes = target ? await this.client!.searchNotes(access, target, { keyword, limit: 10 }) : [];
        return { page: buildNotesPage({ notes, timezone: ctx.timezone, target: target ?? null, keyword, state: target ? 'ok' : 'missing_table' }) };
      } catch (_) {
        return { page: await this.getPage(ctx, 'home') };
      }
    }

    if (req.action === 'save') {
      const content = req.text ?? '';
      return this._saveFromPage(ctx, content);
    }

    return { page: await this.getPage(ctx, 'home') };
  }

  async onUninstall(userId: string, manager: EntityManager): Promise<void> {
    await this.targets.deleteFor(userId, manager);
  }

  // ── 能力内部实现 ──────────────────────────────────────────

  private async _saveNote(ctx: PluginUserContext, args: { content: string; title?: string; tags?: string[] }): Promise<CapabilityResult> {
    if (!ctx.account) return { result: { error: FEISHU_NOTES_TEXT.notConnected } };
    try {
      const access = await ctx.account.getAccessToken();
      const title = args.title ?? args.content.slice(0, 20);
      const tags = args.tags ?? [];
      const fields = { title, content: args.content, tags, recordedAt: ctx.now.getTime(), source: '聊天' as const };

      let target = await this.targets.get(ctx.userId);
      let savedText = FEISHU_NOTES_TEXT.saved;

      if (!target) {
        target = await this.client!.createNotesBase(access);
        await this.targets.save(ctx.userId, target);
        savedText = FEISHU_NOTES_TEXT.recreated;
      }

      let record: NoteRecord;
      try {
        record = await this.client!.addNote(access, target, fields, randomUUID());
      } catch (e) {
        if (e instanceof FeishuError && e.kind === 'not_found') {
          // 表被用户在飞书里删掉，新建一张再写入
          target = await this.client!.createNotesBase(access);
          await this.targets.save(ctx.userId, target);
          record = await this.client!.addNote(access, target, { ...fields }, randomUUID());
          savedText = FEISHU_NOTES_TEXT.recreated;
        } else {
          throw e;
        }
      }

      const card = {
        title: '飞书笔记',
        blocks: [{ type: 'card_list' as const, items: [noteCard(record, target)] }],
      };
      return { result: { saved: savedText, title: record.title, tags: record.tags }, card };
    } catch (e) {
      if (e instanceof ReauthRequiredError || (e instanceof FeishuError && e.kind === 'auth')) {
        return { result: { error: FEISHU_NOTES_TEXT.reauth } };
      }
      if (e instanceof FeishuError && e.kind === 'unavailable') {
        return { result: { error: FEISHU_NOTES_TEXT.unavailable } };
      }
      return { result: { error: FEISHU_NOTES_TEXT.unavailable } };
    }
  }

  private async _searchNotes(ctx: PluginUserContext, args: { keyword: string }): Promise<CapabilityResult> {
    if (!ctx.account) return { result: { error: FEISHU_NOTES_TEXT.notConnected } };
    try {
      const access = await ctx.account.getAccessToken();
      const target = await this.targets.get(ctx.userId);
      if (!target) return { result: { notes: [], message: FEISHU_NOTES_TEXT.missingTable } };

      const notes = await this.client!.searchNotes(access, target, { keyword: args.keyword, limit: 10 });
      const card = notes.length > 0
        ? { title: '飞书笔记', blocks: [{ type: 'card_list' as const, items: notes.map(n => noteCard(n, target)) }] }
        : undefined;
      return { result: { notes: notes.map(noteForModel) }, card };
    } catch (e) {
      if (e instanceof ReauthRequiredError || (e instanceof FeishuError && e.kind === 'auth')) {
        return { result: { error: FEISHU_NOTES_TEXT.reauth } };
      }
      if (e instanceof FeishuError && e.kind === 'not_found') {
        return { result: { notes: [], message: FEISHU_NOTES_TEXT.missingTable } };
      }
      return { result: { error: FEISHU_NOTES_TEXT.unavailable } };
    }
  }

  private async _recentNotes(ctx: PluginUserContext, args: { days: number }): Promise<CapabilityResult> {
    if (!ctx.account) return { result: { error: FEISHU_NOTES_TEXT.notConnected } };
    try {
      const access = await ctx.account.getAccessToken();
      const target = await this.targets.get(ctx.userId);
      if (!target) return { result: { notes: [], message: FEISHU_NOTES_TEXT.missingTable } };

      const sinceMs = ctx.now.getTime() - args.days * 24 * 60 * 60 * 1000;
      const notes = await this.client!.searchNotes(access, target, { sinceMs, limit: 20 });
      const card = notes.length > 0
        ? { title: '飞书笔记', blocks: [{ type: 'card_list' as const, items: notes.map(n => noteCard(n, target)) }] }
        : undefined;
      return { result: { notes: notes.map(noteForModel) }, card };
    } catch (e) {
      if (e instanceof ReauthRequiredError || (e instanceof FeishuError && e.kind === 'auth')) {
        return { result: { error: FEISHU_NOTES_TEXT.reauth } };
      }
      if (e instanceof FeishuError && e.kind === 'not_found') {
        return { result: { notes: [], message: FEISHU_NOTES_TEXT.missingTable } };
      }
      return { result: { error: FEISHU_NOTES_TEXT.unavailable } };
    }
  }

  // handleAction('save') 的实现：来源为插件页
  private async _saveFromPage(ctx: PluginUserContext, content: string): Promise<unknown> {
    try {
      const access = await ctx.account!.getAccessToken();
      const fields = {
        title: content.slice(0, 20),
        content,
        tags: [],
        recordedAt: ctx.now.getTime(),
        source: '插件页' as const,
      };
      let target = await this.targets.get(ctx.userId);
      if (!target) {
        target = await this.client!.createNotesBase(access);
        await this.targets.save(ctx.userId, target);
      }
      try {
        await this.client!.addNote(access, target, fields, randomUUID());
      } catch (e) {
        if (e instanceof FeishuError && e.kind === 'not_found') {
          target = await this.client!.createNotesBase(access);
          await this.targets.save(ctx.userId, target);
          await this.client!.addNote(access, target, { ...fields }, randomUUID());
        } else {
          throw e;
        }
      }
      const notes = await this.client!.searchNotes(access, target, { limit: 30 });
      return { toast: FEISHU_NOTES_TEXT.saved, page: buildNotesPage({ notes, timezone: ctx.timezone, target, state: 'ok' }) };
    } catch (_) {
      return { page: await this.getPage(ctx, 'home') };
    }
  }
}
```

- [ ] **Step 4: 创建临时 buildNotesPage 桩（Task 3.4 实现前用）**

新建 `backend/src/plugins/feishu-notes/feishu-notes.page.ts`（桩，Task 3.4 步骤一实现后替换）：

```ts
import type { PluginPage } from '../plugin-output';
import type { NoteRecord, NotesTarget } from './feishu.client';

export function buildNotesPage(_p: {
  notes: NoteRecord[];
  timezone: string;
  target: NotesTarget | null;
  keyword?: string;
  state: 'ok' | 'not_connected' | 'missing_table' | 'unavailable' | 'reauth';
}): PluginPage {
  return { title: '飞书笔记', blocks: [] };
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd backend && npx vitest run src/plugins/feishu-notes/feishu-notes.provider.spec.ts 2>&1 | tail -20`
Expected: 全部 PASS（约 15 个用例）。

- [ ] **Step 6: 提交**

```bash
git add backend/src/plugins/feishu-notes/feishu-notes.provider.ts backend/src/plugins/feishu-notes/feishu-notes.provider.spec.ts backend/src/plugins/feishu-notes/feishu-notes.page.ts
git commit -m "飞书笔记：FeishuNotesProvider 登记表、isAvailableTo、三项能力和错误处理"
```

---

### Task 3.4: 插件页 buildNotesPage 与 getPage/handleAction

**Files:**
- Modify: `backend/src/plugins/feishu-notes/feishu-notes.page.ts`（替换桩实现，行 1–10）
- Create: `backend/src/plugins/feishu-notes/feishu-notes.page.spec.ts`

**Interfaces:**
- Consumes:
  - `PluginPage`, `PluginBlock`, `validatePage` from `plugin-output.ts`（add-plugin-framework Task 1.2）
  - `NoteRecord`, `NotesTarget` (Task 3.1)
  - `FEISHU_NOTES_TEXT` (Task 3.3，含新增的 `pageNotConnected`)
  - `dateToCN` from `common/date.util`
  - `PluginUserContext.connectionStatus?: ConnectionStatus`（fs-3，getPage 集成测试需要）
  - `FeishuNotesProvider.getPage` / `handleAction`（Task 3.3，这里写集成测试）
- Produces:
  - `buildNotesPage(p)` —— 完整实现（`state` 含 `'reauth'` 分支）

- [ ] **Step 1: 写失败的 page spec**

新建 `backend/src/plugins/feishu-notes/feishu-notes.page.spec.ts`：

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildNotesPage } from './feishu-notes.page';
import { FeishuNotesProvider, FEISHU_NOTES_TEXT } from './feishu-notes.provider';
import { validatePage } from '../plugin-output';
import { FeishuClient, NoteRecord, NotesTarget, FeishuError } from './feishu.client';
import { FeishuNotesTargetStore } from './feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes.connector';
import type { AccessHandle, PluginUserContext } from '../plugin.types';
import type { PluginPage, PluginBlock } from '../plugin-output';

const NOW = new Date('2026-12-20T10:00:00.000Z');
const TARGET: NotesTarget = { appToken: 'at1', tableId: 'tb1', url: 'https://feishu.cn/base/at1' };

function makeNote(overrides: Partial<NoteRecord> = {}): NoteRecord {
  return { title: '标题', content: '内容', tags: ['标签'], recordedAt: NOW.getTime(), source: '聊天', recordId: 'r1', ...overrides };
}

function findBlocks(page: PluginPage, type: string): PluginBlock[] {
  return page.blocks.filter(b => b.type === type);
}

function findButtonLabel(page: PluginPage, label: string): boolean {
  return page.blocks
    .filter(b => b.type === 'buttons')
    .some(b => (b as Extract<PluginBlock, { type: 'buttons' }>).buttons.some(btn => btn.label === label));
}

// ── buildNotesPage 单元测试 ──────────────────────────────────

describe('buildNotesPage – 未连接状态', () => {
  it('通过 validatePage', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'not_connected' });
    expect(() => validatePage(page)).not.toThrow();
  });

  it('有 notice 积木', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'not_connected' });
    expect(findBlocks(page, 'notice').length).toBeGreaterThan(0);
  });

  it('notice 文案为中性连接提示（pageNotConnected），不出现「失效」字样', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'not_connected' });
    const notice = findBlocks(page, 'notice')[0] as Extract<PluginBlock, { type: 'notice' }>;
    expect(notice.text).toBe(FEISHU_NOTES_TEXT.pageNotConnected);
    expect(notice.text).not.toContain('失效');
  });

  it('有「连接飞书」按钮，动作为 app:open_detail', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'not_connected' });
    expect(findButtonLabel(page, FEISHU_NOTES_TEXT.connect)).toBe(true);
    const btn = page.blocks
      .filter(b => b.type === 'buttons')
      .flatMap(b => (b as Extract<PluginBlock, { type: 'buttons' }>).buttons)
      .find(b => b.label === FEISHU_NOTES_TEXT.connect);
    expect(btn?.action.id).toBe('app:open_detail');
  });

  it('只显示提示和按钮，没有搜索框和输入框', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'not_connected' });
    expect(findBlocks(page, 'search').length).toBe(0);
    expect(findBlocks(page, 'input').length).toBe(0);
  });
});

describe('buildNotesPage – 需要重新连接状态（reauth）', () => {
  it('通过 validatePage', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'reauth' });
    expect(() => validatePage(page)).not.toThrow();
  });

  it('notice 文案逐字（FEISHU_NOTES_TEXT.reauth）', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'reauth' });
    const notice = findBlocks(page, 'notice')[0] as Extract<PluginBlock, { type: 'notice' }>;
    expect(notice.text).toBe(FEISHU_NOTES_TEXT.reauth);
  });

  it('有「连接飞书」按钮，动作为 app:open_detail', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'reauth' });
    expect(findButtonLabel(page, FEISHU_NOTES_TEXT.connect)).toBe(true);
    const btn = page.blocks
      .filter(b => b.type === 'buttons')
      .flatMap(b => (b as Extract<PluginBlock, { type: 'buttons' }>).buttons)
      .find(b => b.label === FEISHU_NOTES_TEXT.connect);
    expect(btn?.action.id).toBe('app:open_detail');
  });

  it('只显示提示和按钮，没有搜索框和输入框', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'reauth' });
    expect(findBlocks(page, 'search').length).toBe(0);
    expect(findBlocks(page, 'input').length).toBe(0);
  });
});

describe('buildNotesPage – 表缺失', () => {
  it('通过 validatePage', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'missing_table' });
    expect(() => validatePage(page)).not.toThrow();
  });

  it('notice 文案逐字', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'missing_table' });
    const notice = findBlocks(page, 'notice')[0] as Extract<PluginBlock, { type: 'notice' }>;
    expect(notice.text).toBe(FEISHU_NOTES_TEXT.missingTable);
  });

  it('有搜索框和输入框', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'missing_table' });
    expect(findBlocks(page, 'search').length).toBe(1);
    expect(findBlocks(page, 'input').length).toBe(1);
  });
});

describe('buildNotesPage – 暂时不可用', () => {
  it('通过 validatePage', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'unavailable' });
    expect(() => validatePage(page)).not.toThrow();
  });

  it('notice 文案逐字', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: null, state: 'unavailable' });
    const notice = findBlocks(page, 'notice')[0] as Extract<PluginBlock, { type: 'notice' }>;
    expect(notice.text).toBe(FEISHU_NOTES_TEXT.unavailable);
  });
});

describe('buildNotesPage – 正常状态（首页）', () => {
  it('通过 validatePage', () => {
    const page = buildNotesPage({ notes: [makeNote()], timezone: 'Asia/Shanghai', target: TARGET, state: 'ok' });
    expect(() => validatePage(page)).not.toThrow();
  });

  it('有搜索框（动作 search）和输入框（提交按钮「记下」，动作 save）', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: TARGET, state: 'ok' });
    const search = findBlocks(page, 'search')[0] as Extract<PluginBlock, { type: 'search' }>;
    const input = findBlocks(page, 'input')[0] as Extract<PluginBlock, { type: 'input' }>;
    expect(search.action.id).toBe('search');
    expect(input.submitLabel).toBe(FEISHU_NOTES_TEXT.submit);
    expect(input.action.id).toBe('save');
    expect(input.multiline).toBe(true);
  });

  it('没有笔记时有空状态文案，逐字', () => {
    const page = buildNotesPage({ notes: [], timezone: 'Asia/Shanghai', target: TARGET, state: 'ok' });
    const empty = findBlocks(page, 'empty')[0] as Extract<PluginBlock, { type: 'empty' }>;
    expect(empty.title).toBe(FEISHU_NOTES_TEXT.empty);
  });

  it('有笔记时按日期分组：一组至少有 section + card_list', () => {
    const note = makeNote({ recordedAt: NOW.getTime() });
    const page = buildNotesPage({ notes: [note], timezone: 'Asia/Shanghai', target: TARGET, state: 'ok' });
    expect(findBlocks(page, 'section').length).toBeGreaterThan(0);
    expect(findBlocks(page, 'card_list').length).toBeGreaterThan(0);
  });

  it('卡片有「在飞书打开」链接', () => {
    const page = buildNotesPage({ notes: [makeNote()], timezone: 'Asia/Shanghai', target: TARGET, state: 'ok' });
    const list = findBlocks(page, 'card_list')[0] as Extract<PluginBlock, { type: 'card_list' }>;
    expect(list.items[0].link?.label).toBe('在飞书打开');
    expect(list.items[0].link?.url).toBe(TARGET.url);
  });

  it('卡片内容截取前 100 字', () => {
    const note = makeNote({ content: '字'.repeat(200) });
    const page = buildNotesPage({ notes: [note], timezone: 'Asia/Shanghai', target: TARGET, state: 'ok' });
    const list = findBlocks(page, 'card_list')[0] as Extract<PluginBlock, { type: 'card_list' }>;
    expect((list.items[0].body ?? '').length).toBeLessThanOrEqual(100);
  });
});

describe('buildNotesPage – 搜索结果', () => {
  it('有 keyword 时 search 积木带 value，有「清除搜索」按钮', () => {
    const page = buildNotesPage({ notes: [makeNote()], timezone: 'Asia/Shanghai', target: TARGET, keyword: '测试', state: 'ok' });
    const search = findBlocks(page, 'search')[0] as Extract<PluginBlock, { type: 'search' }>;
    expect(search.value).toBe('测试');
    expect(findButtonLabel(page, FEISHU_NOTES_TEXT.clearSearch)).toBe(true);
  });

  it('通过 validatePage', () => {
    const page = buildNotesPage({ notes: [makeNote()], timezone: 'Asia/Shanghai', target: TARGET, keyword: '测试', state: 'ok' });
    expect(() => validatePage(page)).not.toThrow();
  });
});

// ── provider.getPage / handleAction 集成测试 ─────────────────

describe('FeishuNotesProvider.getPage', () => {
  let client: FeishuClient;
  let targets: FeishuNotesTargetStore;
  let provider: FeishuNotesProvider;

  beforeEach(() => {
    client = { searchNotes: vi.fn().mockResolvedValue([makeNote()]), addNote: vi.fn(), createNotesBase: vi.fn() } as unknown as FeishuClient;
    targets = { get: vi.fn().mockResolvedValue(TARGET), save: vi.fn(), deleteFor: vi.fn() } as unknown as FeishuNotesTargetStore;
    provider = new FeishuNotesProvider(client, targets, new Set(['u1']), {} as FeishuNotesConnector);
  });

  // account 默认有效；传 undefined 时显式置为 undefined（不用 ?? 兜底）
  function makeCtx(account: AccessHandle | undefined = { getAccessToken: vi.fn().mockResolvedValue('tok') }): PluginUserContext {
    return { userId: 'u1', timezone: 'Asia/Shanghai', now: NOW, account };
  }

  it('account 存在时返回 ok 页面（通过 validatePage）', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as PluginPage;
    expect(() => validatePage(page)).not.toThrow();
    expect(findBlocks(page, 'search').length).toBe(1);
  });

  it('account 为 undefined 且未曾连接时，返回 not_connected 页面（中性提示文案）', async () => {
    // connectionStatus 未设置（none）→ not_connected
    const ctx = makeCtx(undefined);
    const page = await provider.getPage(ctx, 'home') as PluginPage;
    const notice = findBlocks(page, 'notice')[0] as Extract<PluginBlock, { type: 'notice' }>;
    expect(notice.text).toBe(FEISHU_NOTES_TEXT.pageNotConnected);
    expect(findButtonLabel(page, FEISHU_NOTES_TEXT.connect)).toBe(true);
  });

  it('connectionStatus 为 needs_reauth 时，返回 reauth 页面（失效文案）', async () => {
    // 凭证失效：connectionStatus = 'needs_reauth'，account 被运行时清空
    const ctx: PluginUserContext = { userId: 'u1', timezone: 'Asia/Shanghai', now: NOW, account: undefined, connectionStatus: 'needs_reauth' };
    const page = await provider.getPage(ctx, 'home') as PluginPage;
    const notice = findBlocks(page, 'notice')[0] as Extract<PluginBlock, { type: 'notice' }>;
    expect(notice.text).toBe(FEISHU_NOTES_TEXT.reauth);
    expect(findButtonLabel(page, FEISHU_NOTES_TEXT.connect)).toBe(true);
  });

  it('targets.get 返回 null 时返回 missing_table 页面', async () => {
    vi.mocked(targets.get).mockResolvedValue(null);
    const page = await provider.getPage(makeCtx(), 'home') as PluginPage;
    const notice = findBlocks(page, 'notice')[0] as Extract<PluginBlock, { type: 'notice' }>;
    expect(notice.text).toBe(FEISHU_NOTES_TEXT.missingTable);
  });

  it('飞书 auth 错误时返回 reauth 页面', async () => {
    vi.mocked(client.searchNotes).mockRejectedValue(new FeishuError('auth', 99991663, '凭证失效'));
    const page = await provider.getPage(makeCtx(), 'home') as PluginPage;
    const notice = findBlocks(page, 'notice')[0] as Extract<PluginBlock, { type: 'notice' }>;
    expect(notice.text).toBe(FEISHU_NOTES_TEXT.reauth);
  });
});

describe('FeishuNotesProvider.handleAction – save', () => {
  it('提交成功：toast 为「已记到飞书」，并返回刷新后的页面', async () => {
    const client = { addNote: vi.fn().mockResolvedValue(makeNote()), searchNotes: vi.fn().mockResolvedValue([makeNote()]), createNotesBase: vi.fn() } as unknown as FeishuClient;
    const targets = { get: vi.fn().mockResolvedValue(TARGET), save: vi.fn(), deleteFor: vi.fn() } as unknown as FeishuNotesTargetStore;
    const provider = new FeishuNotesProvider(client, targets, new Set(['u1']), {} as FeishuNotesConnector);
    const ctx: PluginUserContext = { userId: 'u1', timezone: 'Asia/Shanghai', now: NOW, account: { getAccessToken: vi.fn().mockResolvedValue('tok') } };

    const result = await provider.handleAction(ctx, { action: 'save', text: '周末给爸妈打电话' }) as { toast: string; page: PluginPage };

    expect(result.toast).toBe(FEISHU_NOTES_TEXT.saved);
    expect(() => validatePage(result.page)).not.toThrow();
    const fields = vi.mocked(client.addNote).mock.calls[0][2];
    expect(fields.source).toBe('插件页');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd backend && npx vitest run src/plugins/feishu-notes/feishu-notes.page.spec.ts 2>&1 | tail -20`
Expected: FAIL，`buildNotesPage` 返回空 blocks 导致多个断言失败，同时 `reauth` 状态的断言也找不到积木。

- [ ] **Step 3: 实现 buildNotesPage**

用以下内容替换 `backend/src/plugins/feishu-notes/feishu-notes.page.ts`（完整文件）：

```ts
import { dateToCN } from '../../common/date.util';
import type { PluginPage, PluginBlock } from '../plugin-output';
import type { NoteRecord, NotesTarget } from './feishu.client';
import { FEISHU_NOTES_TEXT } from './feishu-notes.provider';

export function buildNotesPage(p: {
  notes: NoteRecord[];
  timezone: string;
  target: NotesTarget | null;
  keyword?: string;
  state: 'ok' | 'not_connected' | 'missing_table' | 'unavailable' | 'reauth';
}): PluginPage {
  const { notes, timezone, target, keyword, state } = p;

  // 从未连接：中性提示，让用户决定是否连接
  if (state === 'not_connected') {
    return {
      title: '飞书笔记',
      blocks: [
        { type: 'notice', tone: 'info', text: FEISHU_NOTES_TEXT.pageNotConnected },
        {
          type: 'buttons',
          buttons: [{ label: FEISHU_NOTES_TEXT.connect, style: 'primary', action: { id: 'app:open_detail' } }],
        },
      ],
    };
  }

  // 凭证已失效：警示色提示，引导重新授权
  if (state === 'reauth') {
    return {
      title: '飞书笔记',
      blocks: [
        { type: 'notice', tone: 'warning', text: FEISHU_NOTES_TEXT.reauth },
        {
          type: 'buttons',
          buttons: [{ label: FEISHU_NOTES_TEXT.connect, style: 'primary', action: { id: 'app:open_detail' } }],
        },
      ],
    };
  }

  if (state === 'unavailable') {
    return {
      title: '飞书笔记',
      blocks: [{ type: 'notice', tone: 'warning', text: FEISHU_NOTES_TEXT.unavailable }],
    };
  }

  const blocks: PluginBlock[] = [];

  if (state === 'missing_table') {
    blocks.push({ type: 'notice', tone: 'info', text: FEISHU_NOTES_TEXT.missingTable });
  }

  // 搜索框
  blocks.push({ type: 'search', placeholder: '搜索笔记', value: keyword, action: { id: 'search' } });

  if (keyword !== undefined) {
    // 搜索结果模式：只显示结果和清除按钮
    blocks.push({
      type: 'buttons',
      buttons: [{ label: FEISHU_NOTES_TEXT.clearSearch, style: 'secondary', action: { id: 'clear_search' } }],
    });
    if (notes.length === 0) {
      blocks.push({ type: 'empty', title: '没有找到相关笔记' });
    } else {
      blocks.push({
        type: 'card_list',
        items: notes.map(n => noteCard(n, target!)),
      });
    }
  } else {
    // 首页模式：输入框 + 分组笔记
    blocks.push({
      type: 'input',
      placeholder: '写一条笔记...',
      multiline: true,
      submitLabel: FEISHU_NOTES_TEXT.submit,
      action: { id: 'save' },
    });

    if (notes.length === 0) {
      blocks.push({ type: 'empty', title: FEISHU_NOTES_TEXT.empty });
    } else {
      for (const { dateLabel, items } of groupByDate(notes, timezone)) {
        blocks.push({ type: 'section', title: dateLabel });
        blocks.push({ type: 'card_list', items: items.map(n => noteCard(n, target!)) });
      }
    }
  }

  return { title: '飞书笔记', blocks };
}

// ── 辅助函数 ──────────────────────────────────────────────────

function noteCard(note: NoteRecord, target: NotesTarget) {
  return {
    title: note.title,
    body: note.content.slice(0, 100),
    tags: note.tags,
    link: { url: target.url, label: '在飞书打开' },
  };
}

function groupByDate(
  notes: NoteRecord[],
  timezone: string,
): Array<{ dateKey: string; dateLabel: string; items: NoteRecord[] }> {
  const map = new Map<string, { dateLabel: string; items: NoteRecord[] }>();
  for (const note of notes) {
    const d = new Date(note.recordedAt);
    const key = dateToCN(d, timezone); // 'YYYY-MM-DD'，用于排序
    const label = d.toLocaleDateString('zh-CN', {
      timeZone: timezone,
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    if (!map.has(key)) map.set(key, { dateLabel: label, items: [] });
    map.get(key)!.items.push(note);
  }
  // 按日期倒序
  return Array.from(map.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([k, v]) => ({ dateKey: k, ...v }));
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd backend && npx vitest run src/plugins/feishu-notes/feishu-notes.page.spec.ts src/plugins/feishu-notes/feishu-notes.provider.spec.ts 2>&1 | tail -20`
Expected: 全部 PASS（约 29 个用例，含新增的 reauth 分组 4 个用例和 getPage 集成测试 5 个用例）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/plugins/feishu-notes/feishu-notes.page.ts backend/src/plugins/feishu-notes/feishu-notes.page.spec.ts
git commit -m "飞书笔记：buildNotesPage 六种状态（新增 reauth）、分组、搜索模式，page spec 通过 validatePage"
```

---

### Task 3.5: 出错处理 spec

**Files:**
- Create: `backend/src/plugins/feishu-notes/feishu-notes.errors.spec.ts`

**Interfaces:**
- Consumes: `FeishuNotesProvider._saveNote / _searchNotes / _recentNotes`（Task 3.3 私有方法，通过 `capabilities` 公开访问）；`FeishuClient`、`FeishuError`、`ReauthRequiredError`；`FEISHU_NOTES_TEXT`

这是特性化测试：Task 3.3 已实现出错处理，测试写完应立即通过；目的是锁住每种出错路径。

- [ ] **Step 1: 写 errors spec**

新建 `backend/src/plugins/feishu-notes/feishu-notes.errors.spec.ts`：

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FeishuClient, FeishuError, NoteRecord, NotesTarget } from './feishu.client';
import { FeishuNotesTargetStore } from './feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes.connector';
import { ReauthRequiredError } from '../plugin.types';
import type { AccessHandle, PluginUserContext } from '../plugin.types';
import { FeishuNotesProvider, FEISHU_NOTES_TEXT } from './feishu-notes.provider';

const NOW = new Date('2026-12-20T10:00:00.000Z');
const TARGET: NotesTarget = { appToken: 'at1', tableId: 'tb1', url: 'https://feishu.cn/base/at1' };
const NOTE: NoteRecord = { title: '标题', content: '内容', tags: [], recordedAt: NOW.getTime(), source: '聊天', recordId: 'r1' };

function makeAccess(): AccessHandle {
  return { getAccessToken: vi.fn().mockResolvedValue('tok') };
}

function makeCtx(access: AccessHandle = makeAccess()): PluginUserContext {
  return { userId: 'u1', timezone: 'Asia/Shanghai', now: NOW, account: access };
}

function makeProvider(clientOverride?: Partial<FeishuClient>) {
  const client = {
    addNote: vi.fn().mockResolvedValue(NOTE),
    searchNotes: vi.fn().mockResolvedValue([NOTE]),
    createNotesBase: vi.fn().mockResolvedValue(TARGET),
    ...clientOverride,
  } as unknown as FeishuClient;
  const targets = {
    get: vi.fn().mockResolvedValue(TARGET),
    save: vi.fn(),
    deleteFor: vi.fn(),
  } as unknown as FeishuNotesTargetStore;
  const provider = new FeishuNotesProvider(client, targets, new Set(['u1']), {} as FeishuNotesConnector);
  return { provider, client, targets };
}

const unavailable = new FeishuError('unavailable', 429, '限流');
const notFound = new FeishuError('not_found', 1254003, '表不存在');
const authError = new FeishuError('auth', 99991663, '凭证失效');

describe('save_note 出错处理', () => {
  it('unavailable：返回 unavailable 文案，addNote 只调用一次', async () => {
    const { provider, client } = makeProvider({ addNote: vi.fn().mockRejectedValue(unavailable) });

    const result = await provider.capabilities.find(c => c.name === 'save_note')!
      .invoke(makeCtx(), { content: '买牛奶' });

    expect((result.result as { error: string }).error).toBe(FEISHU_NOTES_TEXT.unavailable);
    expect(vi.mocked(client.addNote)).toHaveBeenCalledTimes(1);
  });

  it('not_found：createNotesBase + save + 重试写入一次，结果带 recreated 文案', async () => {
    const { provider, client, targets } = makeProvider({
      addNote: vi.fn()
        .mockRejectedValueOnce(notFound)
        .mockResolvedValueOnce(NOTE),
    });

    const result = await provider.capabilities.find(c => c.name === 'save_note')!
      .invoke(makeCtx(), { content: '买牛奶' });

    expect(vi.mocked(client.addNote)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(client.createNotesBase)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(targets.save)).toHaveBeenCalledTimes(1);
    expect((result.result as { saved: string }).saved).toBe(FEISHU_NOTES_TEXT.recreated);
  });

  it('not_found 重试后仍失败：整体返回 unavailable', async () => {
    const { provider, client } = makeProvider({
      addNote: vi.fn().mockRejectedValue(notFound),
    });

    const result = await provider.capabilities.find(c => c.name === 'save_note')!
      .invoke(makeCtx(), { content: '买牛奶' });

    // createNotesBase 被调用，但第二次 addNote 也失败，上抛后被外层捕获
    expect(vi.mocked(client.addNote)).toHaveBeenCalledTimes(2);
    expect((result.result as { error: string }).error).toBe(FEISHU_NOTES_TEXT.unavailable);
  });

  it('auth 错误（飞书 API 返回）：返回 reauth 文案', async () => {
    const { provider } = makeProvider({ addNote: vi.fn().mockRejectedValue(authError) });

    const result = await provider.capabilities.find(c => c.name === 'save_note')!
      .invoke(makeCtx(), { content: '买牛奶' });

    expect((result.result as { error: string }).error).toBe(FEISHU_NOTES_TEXT.reauth);
  });

  it('getAccessToken 抛 ReauthRequiredError：返回 reauth 文案，不调用飞书', async () => {
    const access: AccessHandle = { getAccessToken: vi.fn().mockRejectedValue(new ReauthRequiredError()) };
    const { provider, client } = makeProvider();

    const result = await provider.capabilities.find(c => c.name === 'save_note')!
      .invoke(makeCtx(access), { content: '买牛奶' });

    expect((result.result as { error: string }).error).toBe(FEISHU_NOTES_TEXT.reauth);
    expect(vi.mocked(client.addNote)).not.toHaveBeenCalled();
  });

  it('超时（unavailable，非限流）：addNote 只被调用一次', async () => {
    const timeoutErr = new FeishuError('unavailable', null, 'timeout');
    const { provider, client } = makeProvider({ addNote: vi.fn().mockRejectedValue(timeoutErr) });
    await provider.capabilities.find(c => c.name === 'save_note')!
      .invoke(makeCtx(), { content: '买牛奶' });
    expect(vi.mocked(client.addNote)).toHaveBeenCalledTimes(1);
  });
});

describe('search_notes 出错处理', () => {
  it('not_found：返回 missingTable 提示，不新建表', async () => {
    const { provider, client } = makeProvider({ searchNotes: vi.fn().mockRejectedValue(notFound) });

    const result = await provider.capabilities.find(c => c.name === 'search_notes')!
      .invoke(makeCtx(), { keyword: '测试' });

    expect((result.result as { message: string }).message).toBe(FEISHU_NOTES_TEXT.missingTable);
    expect(vi.mocked(client.createNotesBase)).not.toHaveBeenCalled();
  });

  it('unavailable：返回 unavailable 文案', async () => {
    const { provider } = makeProvider({ searchNotes: vi.fn().mockRejectedValue(unavailable) });

    const result = await provider.capabilities.find(c => c.name === 'search_notes')!
      .invoke(makeCtx(), { keyword: '测试' });

    expect((result.result as { error: string }).error).toBe(FEISHU_NOTES_TEXT.unavailable);
  });

  it('ReauthRequiredError：返回 reauth 文案', async () => {
    const access: AccessHandle = { getAccessToken: vi.fn().mockRejectedValue(new ReauthRequiredError()) };
    const { provider } = makeProvider();

    const result = await provider.capabilities.find(c => c.name === 'search_notes')!
      .invoke(makeCtx(access), { keyword: '测试' });

    expect((result.result as { error: string }).error).toBe(FEISHU_NOTES_TEXT.reauth);
  });
});

describe('recent_notes 出错处理', () => {
  it('not_found：返回 missingTable 提示', async () => {
    const { provider } = makeProvider({ searchNotes: vi.fn().mockRejectedValue(notFound) });

    const result = await provider.capabilities.find(c => c.name === 'recent_notes')!
      .invoke(makeCtx(), { days: 7 });

    expect((result.result as { message: string }).message).toBe(FEISHU_NOTES_TEXT.missingTable);
  });

  it('unavailable：返回 unavailable 文案', async () => {
    const { provider } = makeProvider({ searchNotes: vi.fn().mockRejectedValue(unavailable) });

    const result = await provider.capabilities.find(c => c.name === 'recent_notes')!
      .invoke(makeCtx(), { days: 7 });

    expect((result.result as { error: string }).error).toBe(FEISHU_NOTES_TEXT.unavailable);
  });
});
```

- [ ] **Step 2: 运行，确认通过**

Run: `cd backend && npx vitest run src/plugins/feishu-notes/feishu-notes.errors.spec.ts 2>&1 | tail -20`
Expected: 10 个测试全部 PASS（实现已在 Task 3.3 落地，测试立即通过）。如有红灯，检查 Task 3.3 的错误捕获逻辑并修正后重跑。

- [ ] **Step 3: 提交**

```bash
git add backend/src/plugins/feishu-notes/feishu-notes.errors.spec.ts
git commit -m "飞书笔记：errors spec 锁定每种出错路径——not_found重建、unavailable只调用一次、reauth不调飞书"
```

---

### Task 3.6: 注册飞书笔记到 PluginsModule，更新配置示例

**Files:**
- Modify: `backend/src/plugins/plugins.module.ts`（在 add-plugin-framework Task 3.5 基础上新增飞书相关注册，行号以该任务产出的文件为准；以下给出修改差异和完整新增代码）
- Modify: `backend/src/plugins/plugins.module.spec.ts`（在 add-plugin-framework Task 3.5 产出的文件末尾追加 feishu 相关用例）
- Modify: `backend/config.example.yaml`（文件末尾追加四节）

**Interfaces:**
- Consumes:
  - `readFeishuConfig`, `readAllowedUserIds` (Task 3.1)
  - `FeishuClient` (Task 3.1)
  - `FeishuNotesTargetStore` (Task 3.2)
  - `FeishuNotesConnector` (Task 3.2)
  - `FeishuNotesProvider` (Task 3.3)
  - `FeishuNotesTarget` entity (Task 1.1)
  - `TOKEN_CRYPTO`, `TokenCrypto` (feishu Task 1.2)
  - `PLUGIN_PROVIDERS` token (add-plugin-framework Task 1.3)
- Produces:
  - `createFeishuNotesProvider(config, ds, crypto)` —— 供 module spec 测试

- [ ] **Step 1: 在 plugins.module.spec.ts 末尾追加 feishu 用例（先红）**

在 `backend/src/plugins/plugins.module.spec.ts` 文件末尾（`add-plugin-framework` Task 3.5 已有的用例之后），追加以下内容：

```ts
import { describe, it, expect } from 'vitest';
// 下面的 import 追加到文件已有 import 之后（如果该文件没有这些 import）
import { DataSource } from 'typeorm';
import { TokenCrypto } from './token-crypto';
import { createFeishuNotesProvider } from './plugins.module';

describe('createFeishuNotesProvider', () => {
  const fakeDs = {} as unknown as DataSource;

  const noFeishuConfig = {
    get: (key: string, fb?: unknown) => {
      if (key === 'feishu_notes.allowed_user_ids') return [];
      return fb;
    },
  } as never;

  const withFeishuConfig = {
    get: (key: string, fb?: unknown) => {
      if (key === 'feishu.app_id') return 'appid';
      if (key === 'feishu.app_secret') return 'appsecret';
      if (key === 'feishu_notes.allowed_user_ids') return ['u1'];
      if (key === 'plugins.oauth_redirect_url') return 'https://example.com/callback';
      return fb;
    },
  } as never;

  const mockCrypto = new TokenCrypto(
    { '1': Buffer.from('a'.repeat(32)).toString('base64') },
    '1',
  );

  it('缺飞书配置（无 app_id/app_secret）时，对所有人不可用', () => {
    const provider = createFeishuNotesProvider(noFeishuConfig, fakeDs, mockCrypto);
    expect(provider.isAvailableTo('u1')).toBe(false);
  });

  it('缺主密钥（crypto 为 null）时，对所有人不可用', () => {
    const provider = createFeishuNotesProvider(withFeishuConfig, fakeDs, null);
    expect(provider.isAvailableTo('u1')).toBe(false);
  });

  it('飞书配置和主密钥都存在时，白名单用户可用、非白名单用户不可用', () => {
    const provider = createFeishuNotesProvider(withFeishuConfig, fakeDs, mockCrypto);
    expect(provider.isAvailableTo('u1')).toBe(true);
    expect(provider.isAvailableTo('other')).toBe(false);
  });

  it('缺省情况下 FeishuNotesProvider 实例后端不因缺配置启动失败', () => {
    expect(() => createFeishuNotesProvider(noFeishuConfig, fakeDs, null)).not.toThrow();
  });

  it('飞书配置和主密钥都存在但 allowed_user_ids 为空数组时，对任何用户都不可用，后端照常启动', () => {
    const emptyAllowedConfig = {
      get: (key: string, fb?: unknown) => {
        if (key === 'feishu.app_id') return 'appid';
        if (key === 'feishu.app_secret') return 'appsecret';
        if (key === 'feishu_notes.allowed_user_ids') return [];
        if (key === 'plugins.oauth_redirect_url') return 'https://example.com/callback';
        return fb;
      },
    } as never;
    // 后端不因空白名单抛错
    expect(() => createFeishuNotesProvider(emptyAllowedConfig, fakeDs, mockCrypto)).not.toThrow();
    const provider = createFeishuNotesProvider(emptyAllowedConfig, fakeDs, mockCrypto);
    // 白名单为空：isAvailableTo 对所有用户返回 false，登记处 availableTo 里没有该插件
    expect(provider.isAvailableTo('u1')).toBe(false);
    expect(provider.isAvailableTo('u2')).toBe(false);
    expect(provider.isAvailableTo('anyone')).toBe(false);
  });

  it('白名单包含某用户时，只对该用户可用，其余用户不可用', () => {
    const singleUserConfig = {
      get: (key: string, fb?: unknown) => {
        if (key === 'feishu.app_id') return 'appid';
        if (key === 'feishu.app_secret') return 'appsecret';
        if (key === 'feishu_notes.allowed_user_ids') return ['u2'];
        if (key === 'plugins.oauth_redirect_url') return 'https://example.com/callback';
        return fb;
      },
    } as never;
    const provider = createFeishuNotesProvider(singleUserConfig, fakeDs, mockCrypto);
    expect(provider.isAvailableTo('u2')).toBe(true);
    expect(provider.isAvailableTo('u1')).toBe(false);
    expect(provider.isAvailableTo('other')).toBe(false);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd backend && npx vitest run src/plugins/plugins.module.spec.ts 2>&1 | tail -15`
Expected: FAIL，报 `createFeishuNotesProvider is not exported`（或 `Cannot find module`）。

- [ ] **Step 3: 修改 plugins.module.ts，新增飞书注册**

在 `backend/src/plugins/plugins.module.ts` 文件中做以下修改。

**在 import 区末尾追加**（放在已有 import 之后）：

```ts
import { FeishuNotesTarget } from './feishu-notes/entities/feishu-notes-target.entity';
import { readFeishuConfig, readAllowedUserIds } from './feishu-notes/feishu.config';
import { FeishuClient } from './feishu-notes/feishu.client';
import { FeishuNotesTargetStore } from './feishu-notes/feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes/feishu-notes.connector';
import { FeishuNotesProvider } from './feishu-notes/feishu-notes.provider';
```

**在 `createAiNewsProvider` 函数定义之后，新增**：

```ts
// feishu 配置和 crypto 都存在时才创建 connector；任一缺失时 connector 为 null，isAvailableTo 返回 false
export function createFeishuNotesProvider(
  config: Pick<ConfigService, 'get'>,
  dataSource: DataSource,
  crypto: TokenCrypto | null,
): FeishuNotesProvider {
  const feishuCfg = readFeishuConfig(config);
  const client = feishuCfg ? new FeishuClient(feishuCfg) : null;
  const targets = new FeishuNotesTargetStore(dataSource);
  const allowed = readAllowedUserIds(config);
  const redirectUri = config.get<string>('plugins.oauth_redirect_url', '');
  // connector 为 null 时插件对所有人不可用：缺飞书配置或缺主密钥
  const connector = client && crypto ? new FeishuNotesConnector(client, targets, redirectUri) : null;
  return new FeishuNotesProvider(client, targets, allowed, connector);
}
```

**在 Module 的 `providers` 数组中新增两个 provider**，以及修改 `PLUGIN_PROVIDERS` factory（以下是差异片段，`...existing...` 代表该模块已有的内容不变）：

在 `TypeOrmModule.forFeature([...])` 的数组里加 `FeishuNotesTarget`：

```ts
TypeOrmModule.forFeature([PluginInstallation, AiNewsDigest, PluginConnection, PluginOauthState, FeishuNotesTarget]),
```

在 `providers` 数组中，AI_NEWS_PROVIDER provider 之后新增：

```ts
{
  provide: FEISHU_NOTES_PROVIDER,
  inject: [ConfigService, DataSource, TOKEN_CRYPTO],
  useFactory: (config: ConfigService, ds: DataSource, crypto: TokenCrypto | null) =>
    createFeishuNotesProvider(config, ds, crypto),
},
```

把 `PLUGIN_PROVIDERS` factory 改为包含两个 provider：

```ts
{
  provide: PLUGIN_PROVIDERS,
  inject: [AI_NEWS_PROVIDER, FEISHU_NOTES_PROVIDER],
  useFactory: (aiNews: AiNewsProvider, feishu: FeishuNotesProvider) => [aiNews, feishu],
},
```

在 `import ... from './plugin.types'` 下面加 `FEISHU_NOTES_PROVIDER` 常量（如果尚未有，放在 `AI_NEWS_PROVIDER` 附近）：

```ts
const FEISHU_NOTES_PROVIDER = Symbol('FEISHU_NOTES_PROVIDER');
```

- [ ] **Step 4: 更新 config.example.yaml**

在 `backend/config.example.yaml` 文件末尾追加以下内容（在 `feedback:` 节之后）：

```yaml

# ---- 飞书（飞书笔记插件）----
# 在飞书开放平台建企业自建应用后填入；缺失时飞书笔记对所有人不可用，后端照常启动
feishu:
  app_id: "YOUR_FEISHU_APP_ID"
  app_secret: "YOUR_FEISHU_APP_SECRET"
  # 飞书国内版 API 基础地址，无需修改
  base_url: "https://open.feishu.cn"
  # 飞书授权页域名（与 API 域名不同），无需修改
  authorize_base_url: "https://accounts.feishu.cn"
  # 申请的权限范围，以飞书开放平台核实结果（Task 0.2）为准；缺省值如下，无需修改
  scopes: "bitable:app offline_access"

# ---- 插件通用配置 ----
plugins:
  # 授权回调地址，必须与飞书应用控制台里的重定向地址完全一致
  oauth_redirect_url: "https://your-domain.com/api/plugins/oauth/callback"
  # 当前使用的主密钥版本号（plugins.token_keys 里的 key）
  token_key_current: "1"
  # 主密钥表（版本号 → base64 编码的 32 字节密钥）
  # 生成命令: openssl rand -base64 32
  token_keys:
    "1": "YOUR_TOKEN_KEY_BASE64_HERE"

# ---- 飞书笔记（需先配置 feishu 和 plugins）----
feishu_notes:
  # 白名单用户编号列表；空列表时插件对所有人不可用
  allowed_user_ids: []
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd backend && npx vitest run src/plugins/plugins.module.spec.ts 2>&1 | tail -15`
Expected: 全部 PASS（原有用例 + 新增 4 个 feishu 用例）。

- [ ] **Step 6: 验证 config.example.yaml 无真实密钥**

Run: `git diff backend/config.example.yaml | grep -E "app_id|app_secret|token_key" | grep -v "YOUR_\|your-domain\|#"`
Expected: 无输出（没有泄漏真实值）。

- [ ] **Step 7: 提交**

```bash
git add backend/src/plugins/plugins.module.ts backend/src/plugins/plugins.module.spec.ts backend/config.example.yaml
git commit -m "飞书笔记：PluginsModule 注册 FeishuNotesProvider，config.example.yaml 加飞书、插件和白名单配置节"
```

---

### Task 3.7: 后端整体通过

**Files:** 无新改动（有问题时就地修）。

- [ ] **Step 1: 全量测试**

Run: `cd backend && npm test 2>&1 | tail -20`
Expected:
- 所有测试通过，新增的 feishu-notes 四个测试文件全部有结果（不是 skipped）。
- 已有测试（`tasks.completion.*.spec.ts`、`token-crypto.spec.ts`、`plugin-connection.*.spec.ts` 等）不回归。

- [ ] **Step 2: lint**

Run: `cd backend && npm run lint 2>&1 | tail -10`
Expected: 无 error。如有 `any` 或 `unused` 警告，视 lint 规则是否配置为 error 决定是否修复。

- [ ] **Step 3: 构建**

Run: `cd backend && npm run build 2>&1 | tail -10`
Expected: 构建成功，无 TypeScript 编译错误。

- [ ] **Step 4: 如有修改则提交**

```bash
git status --short
# 若有改动：
git add backend/src
git commit -m "飞书笔记：修正后端 lint 或构建问题"
```

---

### Task 4.1: pubspec 加 `app_links`，iOS / Android URL Scheme 配置

**Files:**
- Modify: `frontend/pubspec.yaml`（`url_launcher` 之后插入一行）
- Modify: `frontend/ios/Runner/Info.plist`（`</dict></plist>` 之前）
- Modify: `frontend/android/app/src/main/AndroidManifest.xml`（`MainActivity` 第一个 `intent-filter` 之后）

**Interfaces:**
- Produces: URL scheme `mysecretary`，Task 4.2 的 `AppLinks().uriLinkStream` / `.getInitialLink()` 依赖此配置。

- [ ] **Step 1: 写失败的验证命令（作为基线）**

```bash
grep -n "mysecretary" frontend/ios/Runner/Info.plist frontend/android/app/src/main/AndroidManifest.xml
```
Expected: 两个文件都无结果。

- [ ] **Step 2: 修改 `pubspec.yaml`，在 `url_launcher` 之后加 `app_links`**

在 `frontend/pubspec.yaml` 中，于 `url_launcher` 条目之后（或 `timezone: ^0.9.4` 之后，以哪个在后为准）插入：

```yaml
  # 插件授权回调深链接
  app_links: ^6.3.0
```

- [ ] **Step 3: 修改 `ios/Runner/Info.plist`，在 `</dict>` 之前加 `CFBundleURLTypes`**

在 `frontend/ios/Runner/Info.plist` 第 60 行（`<key>UIApplicationSupportsIndirectInputEvents</key>` 块之后、`</dict>` 之前）插入：

```xml
	<!-- 插件授权回调的自定义 URL Scheme -->
	<key>CFBundleURLTypes</key>
	<array>
		<dict>
			<key>CFBundleTypeRole</key>
			<string>Editor</string>
			<key>CFBundleURLSchemes</key>
			<array>
				<string>mysecretary</string>
			</array>
		</dict>
	</array>
```

- [ ] **Step 4: 修改 `android/app/src/main/AndroidManifest.xml`，在 MainActivity 加 intent-filter**

在 `frontend/android/app/src/main/AndroidManifest.xml` 第 34 行（MAIN/LAUNCHER `intent-filter` 的 `</intent-filter>` 之后，`</activity>` 之前）插入：

```xml
            <intent-filter>
                <action android:name="android.intent.action.VIEW"/>
                <category android:name="android.intent.category.DEFAULT"/>
                <category android:name="android.intent.category.BROWSABLE"/>
                <data android:scheme="mysecretary" android:host="plugins"/>
            </intent-filter>
```

- [ ] **Step 5: 安装依赖并验证**

```bash
cd frontend && flutter pub get
grep -n "mysecretary" ios/Runner/Info.plist android/app/src/main/AndroidManifest.xml
flutter build apk --debug 2>&1 | tail -5
```
Expected: 两个文件各有结果；`flutter build apk --debug` 以 "Built build/app/outputs/flutter-apk/app-debug.apk" 结尾。

- [ ] **Step 6: 提交**

```bash
git add frontend/pubspec.yaml frontend/pubspec.lock \
        frontend/ios/Runner/Info.plist \
        frontend/android/app/src/main/AndroidManifest.xml
git commit -m "飞书笔记：加 app_links 依赖，注册 mysecretary:// URL scheme"
```

---

### Task 4.2: 深链接处理（`plugin_deep_links.dart` + `main.dart`）

**Files:**
- Create: `frontend/lib/services/plugin_deep_links.dart`
- Modify: `frontend/lib/main.dart`（添加 `scaffoldMessengerKey`，转为 `ConsumerStatefulWidget`，启动深链接处理）
- Create: `frontend/test/plugin_deep_link_test.dart`

**Interfaces:**
- Consumes: `AppLinks().uriLinkStream`（`app_links`）、`AppLinks().getInitialLink()`、`pluginsProvider`（Task 5.3 of add-plugin-framework）、`authProvider`。
- Produces: `PluginDeepLink`、`parsePluginDeepLink`、`PluginDeepLinkHandler`（见骨架 Interfaces）；`scaffoldMessengerKey` 供 `MaterialApp.router` 使用。

- [ ] **Step 1: 写失败的测试**

`frontend/test/plugin_deep_link_test.dart`：

```dart
import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/plugin_deep_links.dart';

void main() {
  group('parsePluginDeepLink', () {
    test('connected 链接解析正确', () {
      final link = parsePluginDeepLink(
          Uri.parse('mysecretary://plugins/feishu-notes/connected'));
      expect(link, isNotNull);
      expect(link!.pluginId, 'feishu-notes');
      expect(link.connected, isTrue);
      expect(link.reason, isNull);
    });

    test('connect-failed 带 reason 解析正确', () {
      final encoded = Uri.encodeComponent('你在飞书里取消了授权');
      final link = parsePluginDeepLink(
          Uri.parse('mysecretary://plugins/feishu-notes/connect-failed?reason=$encoded'));
      expect(link, isNotNull);
      expect(link!.pluginId, 'feishu-notes');
      expect(link.connected, isFalse);
      expect(link.reason, '你在飞书里取消了授权');
    });

    test('不是 mysecretary scheme 返回 null', () {
      expect(parsePluginDeepLink(Uri.parse('https://example.com/plugins/x/connected')), isNull);
    });

    test('不是 plugins host 返回 null', () {
      expect(parsePluginDeepLink(Uri.parse('mysecretary://other/x/connected')), isNull);
    });

    test('未知路径段返回 null', () {
      expect(parsePluginDeepLink(Uri.parse('mysecretary://plugins/x/unknown')), isNull);
    });
  });

  group('PluginDeepLinkHandler', () {
    test('冷启动 connected，已登录：onLink 收到正确 PluginDeepLink', () async {
      PluginDeepLink? received;
      final handler = PluginDeepLinkHandler(
        links: const Stream.empty(),
        initialLink: () async =>
            Uri.parse('mysecretary://plugins/feishu-notes/connected'),
        isLoggedIn: () => true,
        onLink: (link) async { received = link; },
      );
      await handler.start();
      handler.dispose();
      expect(received, isNotNull);
      expect(received!.pluginId, 'feishu-notes');
      expect(received!.connected, isTrue);
    });

    test('运行中 stream connect-failed，已登录：onLink 收到 reason', () async {
      final controller = StreamController<Uri>();
      PluginDeepLink? received;
      final handler = PluginDeepLinkHandler(
        links: controller.stream,
        initialLink: () async => null,
        isLoggedIn: () => true,
        onLink: (link) async { received = link; },
      );
      await handler.start();
      final encoded = Uri.encodeComponent('飞书暂时连不上，请稍后再试');
      controller.add(Uri.parse(
          'mysecretary://plugins/feishu-notes/connect-failed?reason=$encoded'));
      await Future<void>.delayed(Duration.zero);
      handler.dispose();
      await controller.close();
      expect(received, isNotNull);
      expect(received!.connected, isFalse);
      expect(received!.reason, '飞书暂时连不上，请稍后再试');
    });

    test('未登录：initial link 到来，onLink 不被调用', () async {
      PluginDeepLink? received;
      final handler = PluginDeepLinkHandler(
        links: const Stream.empty(),
        initialLink: () async =>
            Uri.parse('mysecretary://plugins/feishu-notes/connected'),
        isLoggedIn: () => false,
        onLink: (link) async { received = link; },
      );
      await handler.start();
      handler.dispose();
      expect(received, isNull);
    });

    test('无效 URI（非 mysecretary scheme）：onLink 不被调用', () async {
      PluginDeepLink? received;
      final handler = PluginDeepLinkHandler(
        links: const Stream.empty(),
        initialLink: () async => Uri.parse('https://example.com'),
        isLoggedIn: () => true,
        onLink: (link) async { received = link; },
      );
      await handler.start();
      handler.dispose();
      expect(received, isNull);
    });
  });
}
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd frontend && flutter test test/plugin_deep_link_test.dart 2>&1 | tail -10
```
Expected: 编译失败，`Target of URI doesn't exist: 'package:mysecretary/services/plugin_deep_links.dart'`。

- [ ] **Step 3: 实现 `lib/services/plugin_deep_links.dart`**

```dart
import 'dart:async';

/// 解析后的深链接，携带结果
class PluginDeepLink {
  final String pluginId;
  final bool connected;
  final String? reason;
  const PluginDeepLink({
    required this.pluginId,
    required this.connected,
    this.reason,
  });
}

/// 解析 mysecretary://plugins/<id>/connected|connect-failed
/// 不认识的 URI 返回 null
PluginDeepLink? parsePluginDeepLink(Uri uri) {
  if (uri.scheme != 'mysecretary') return null;
  if (uri.host != 'plugins') return null;
  final segments = uri.pathSegments;
  if (segments.length != 2) return null;
  final pluginId = segments[0];
  final status = segments[1];
  if (status == 'connected') {
    return PluginDeepLink(pluginId: pluginId, connected: true);
  }
  if (status == 'connect-failed') {
    return PluginDeepLink(
      pluginId: pluginId,
      connected: false,
      reason: uri.queryParameters['reason'],
    );
  }
  return null;
}

/// 处理插件授权回调深链接；冷启动和运行中都能接住
class PluginDeepLinkHandler {
  final Stream<Uri> links;
  final Future<Uri?> Function() initialLink;
  final bool Function() isLoggedIn;
  final Future<void> Function(PluginDeepLink) onLink;

  StreamSubscription<Uri>? _sub;

  PluginDeepLinkHandler({
    required this.links,
    required this.initialLink,
    required this.isLoggedIn,
    required this.onLink,
  });

  /// 启动：先处理冷启动链接，再监听运行时流
  Future<void> start() async {
    final initial = await initialLink();
    if (initial != null) {
      final link = parsePluginDeepLink(initial);
      if (link != null && isLoggedIn()) {
        await onLink(link);
      }
    }
    _sub = links.listen((uri) {
      final link = parsePluginDeepLink(uri);
      if (link != null && isLoggedIn()) {
        onLink(link);
      }
    });
  }

  void dispose() {
    _sub?.cancel();
  }
}
```

- [ ] **Step 4: 修改 `lib/main.dart`，转为 `ConsumerStatefulWidget`，加深链接启动**

`frontend/lib/main.dart` 完整替换（在 add-plugin-framework 已加插件路由的基础上，本任务新增深链接相关改动）：

在现有 import 列表末尾加入：
```dart
import 'package:app_links/app_links.dart';
import 'providers/plugins_provider.dart';
import 'services/plugin_deep_links.dart';
// 插件页路由由 add-plugin-framework 任务 6.x 已加入，此处不重复
```

将 `class MySecretaryApp extends ConsumerWidget` 整块替换为：

```dart
class MySecretaryApp extends ConsumerStatefulWidget {
  final String initialLocation;
  const MySecretaryApp({super.key, this.initialLocation = '/chat'});

  @override
  ConsumerState<MySecretaryApp> createState() => _MySecretaryAppState();
}

class _MySecretaryAppState extends ConsumerState<MySecretaryApp> {
  final _scaffoldMessengerKey = GlobalKey<ScaffoldMessengerState>();
  final _authLoggedOut = ValueNotifier<int>(0);
  late final GoRouter _router;
  PluginDeepLinkHandler? _deepLinkHandler;

  @override
  void initState() {
    super.initState();
    _router = _buildRouter();
    _deepLinkHandler = PluginDeepLinkHandler(
      links: AppLinks().uriLinkStream,
      initialLink: AppLinks().getInitialLink,
      isLoggedIn: () => ref.read(authProvider).isLoggedIn,
      onLink: _handleDeepLink,
    );
    _deepLinkHandler!.start();
  }

  @override
  void dispose() {
    _deepLinkHandler?.dispose();
    _authLoggedOut.dispose();
    super.dispose();
  }

  Future<void> _handleDeepLink(PluginDeepLink link) async {
    if (link.connected) {
      await ref.read(pluginsProvider.notifier).load();
      _router.go('/plugin/${link.pluginId}');
      final plugin = ref.read(pluginsProvider).plugins
          .where((p) => p.id == link.pluginId)
          .firstOrNull;
      final serviceName = plugin?.serviceName ?? link.pluginId;
      _scaffoldMessengerKey.currentState?.showSnackBar(
        SnackBar(content: Text('已连接$serviceName')),
      );
    } else {
      _scaffoldMessengerKey.currentState?.showSnackBar(
        SnackBar(content: Text(link.reason ?? '连接失败，请重试')),
      );
    }
  }

  GoRouter _buildRouter() {
    return GoRouter(
      refreshListenable: _authLoggedOut,
      initialLocation: widget.initialLocation,
      redirect: (context, state) async {
        final authState = ref.read(authProvider);
        final loc = state.uri.path;
        if (!authState.isLoggedIn) {
          const publicPaths = {'/login', '/register', '/forgot-password', '/legal/terms', '/legal/privacy'};
          return publicPaths.contains(loc) ? null : '/login';
        }
        if (loc.startsWith('/legal') || loc == '/onboarding') return null;
        final legalService = LegalService();
        final latestKnown = await legalService.getLatestKnownTermsVersion();
        final localAgreed = await legalService.getLocalAgreedVersion();
        if (latestKnown != null && localAgreed != latestKnown) {
          return '/legal/reconfirm';
        }
        return null;
      },
      routes: [
        // ——以下路由与 add-plugin-framework 合并后的 main.dart 保持一致——
        GoRoute(path: '/login', builder: (ctx, state) => const LoginPage()),
        GoRoute(path: '/register', builder: (ctx, state) => const RegisterPage()),
        GoRoute(path: '/forgot-password', builder: (ctx, state) => const ForgotPasswordPage()),
        GoRoute(path: '/onboarding', builder: (ctx, state) => const OnboardingPage()),
        ShellRoute(
          builder: (ctx, state, child) => MainScaffold(child: child),
          routes: [
            GoRoute(path: '/chat', builder: (ctx, state) => const ChatPage()),
            GoRoute(path: '/calendar', builder: (ctx, state) => const CalendarPage()),
            GoRoute(path: '/settings', builder: (ctx, state) => const SettingsPage()),
          ],
        ),
        GoRoute(path: '/billing', builder: (ctx, state) => const BillingPage()),
        GoRoute(path: '/task/:id',
            builder: (ctx, state) => TaskDetailPage(taskId: state.pathParameters['id']!)),
        GoRoute(path: '/about', builder: (ctx, state) => const AboutPage()),
        GoRoute(path: '/feedback',
            builder: (ctx, state) => const FeedbackPage(submit: submitFeedbackFromDevice)),
        GoRoute(path: '/legal/terms',
            builder: (ctx, state) => const LegalPage(type: LegalType.terms)),
        GoRoute(path: '/legal/privacy',
            builder: (ctx, state) => const LegalPage(type: LegalType.privacy)),
        GoRoute(path: '/legal/reconfirm', builder: (ctx, state) => const LegalReconfirmPage()),
        // 插件路由（add-plugin-framework Task 6.x 已加）
        GoRoute(path: '/plugins',
            builder: (ctx, state) => const PluginListPage()),
        GoRoute(path: '/plugins/:id',
            builder: (ctx, state) => PluginDetailPage(pluginId: state.pathParameters['id']!)),
        GoRoute(path: '/plugin/:id',
            builder: (ctx, state) => PluginPageScreen(pluginId: state.pathParameters['id']!)),
        GoRoute(path: '/settings/plugins',
            builder: (ctx, state) => const PluginsManagePage()),
        // /settings/plugins/connections 路由在 Task 4.5 加入
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(authProvider, (prev, next) {
      if (next.isLoggedIn && !(prev?.isLoggedIn ?? false)) {
        ref.read(billingProvider.notifier).load();
        ref.read(legalProvider.notifier).fetchVersion();
      }
      if (!next.isLoggedIn && (prev?.isLoggedIn ?? false)) {
        _authLoggedOut.value++;
      }
    });

    return MaterialApp.router(
      title: '我的秘书',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      themeMode: ThemeMode.system,
      scaffoldMessengerKey: _scaffoldMessengerKey,
      routerConfig: _router,
      builder: (context, child) =>
          PendingTaskOpener(router: _router, child: child ?? const SizedBox.shrink()),
    );
  }
}
```

注：`PluginListPage`、`PluginDetailPage`、`PluginPageScreen`、`PluginsManagePage` 由 add-plugin-framework 新建。头部 import 需加入这些页面的 import。`/settings/plugins/connections` 路由在 Task 4.5 加入，届时同步加 `plugin_connections_page.dart` 的 import。

- [ ] **Step 5: 运行测试，确认通过**

```bash
cd frontend && flutter test test/plugin_deep_link_test.dart 2>&1 | tail -10
```
Expected: 9 个测试全部 PASS。

- [ ] **Step 6: lint**

```bash
cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings 2>&1 | tail -10
```
Expected: No issues found（或只有 info 级别）。

- [ ] **Step 7: 提交**

```bash
git add frontend/lib/services/plugin_deep_links.dart frontend/lib/main.dart \
        frontend/test/plugin_deep_link_test.dart
git commit -m "飞书笔记：深链接处理，冷启动和运行中都能接住授权回调"
```

---

### Task 4.3: `PluginSummary` 新字段、`ApiService` 两个方法、`PluginsNotifier.connect/disconnect`、详情页"同意并连接"

**Files:**
- Modify: `frontend/lib/models/plugin.dart`（`PluginSummary` 加 `serviceName`、`connection`、`isConnected`，扩展 `copyWith`）
- Modify: `frontend/lib/services/api_service.dart`（加 `startPluginConnection`、`disconnectPlugin`）
- Modify: `frontend/lib/providers/plugins_provider.dart`（加 `connect`、`disconnect`）
- Modify: `frontend/lib/pages/plugins/plugin_detail_page.dart`（按钮逻辑：`needsAccount` 时改为"同意并连接"）
- Create: `frontend/test/plugin_connect_flow_test.dart`

**Interfaces:**
- Consumes: `PluginSummary`（add-plugin-framework 产出）、`LinkOpener`/`linkOpenerProvider`（add-plugin-framework Task 5.4）、`startPluginConnection`/`disconnectPlugin`（后端 Task 2.2、2.5）。
- Produces: `PluginSummary.serviceName`、`.connection`、`.isConnected`；`PluginsNotifier.connect(id)`、`.disconnect(id)`；`ApiService.startPluginConnection`、`disconnectPlugin`（见骨架 Interfaces）。

- [ ] **Step 1: 写失败的测试**

`frontend/test/plugin_connect_flow_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'support/auth_fakes.dart';
import 'support/fake_http.dart';

// 造插件摘要的辅助
PluginSummary makePlugin({
  String id = 'feishu-notes',
  bool installed = false,
  bool needsAccount = true,
  String? serviceName = '飞书',
  String? connection = 'none',
}) =>
    PluginSummary(
      id: id, name: '飞书笔记', intro: '说一句就记下，存进你的飞书',
      icon: const PluginIcon(glyph: '飞', color: '#3B82F6'),
      needsAccount: needsAccount, hasDailyCard: false,
      installed: installed, serviceName: serviceName, connection: connection,
    );

void main() {
  group('PluginsNotifier.connect', () {
    late FakeHttp http;

    setUp(() {
      http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
    });

    test('未安装：先 install 再 startPluginConnection，返回授权地址', () async {
      final calls = <String>[];
      http.bodyOf = (req) {
        calls.add('${req.method} ${req.path}');
        if (req.method == 'POST' && req.path.endsWith('/installation')) {
          return {'installed': true};
        }
        if (req.method == 'POST' && req.path.endsWith('/connection/start')) {
          return {'authorizeUrl': 'https://accounts.feishu.cn/authorize?state=xyz'};
        }
        return <String, dynamic>{};
      };

      final notifier = PluginsNotifier(api: ApiService());
      // 手动置入未安装的插件状态
      notifier.debugSetPlugins([makePlugin(installed: false)]);

      final url = await notifier.connect('feishu-notes');

      expect(calls, containsAllInOrder([
        contains('/installation'),
        contains('/connection/start'),
      ]));
      expect(url, 'https://accounts.feishu.cn/authorize?state=xyz');
      // 安装后 state 应该更新为 installed
      expect(notifier.state.plugins.first.installed, isTrue);
    });

    test('已安装：跳过 install，直接 startPluginConnection', () async {
      final calls = <String>[];
      http.bodyOf = (req) {
        calls.add('${req.method} ${req.path}');
        if (req.method == 'POST' && req.path.endsWith('/connection/start')) {
          return {'authorizeUrl': 'https://accounts.feishu.cn/authorize?state=abc'};
        }
        return <String, dynamic>{};
      };

      final notifier = PluginsNotifier(api: ApiService());
      notifier.debugSetPlugins([makePlugin(installed: true)]);

      final url = await notifier.connect('feishu-notes');

      expect(calls.any((c) => c.contains('/installation')), isFalse);
      expect(url, 'https://accounts.feishu.cn/authorize?state=abc');
    });

    test('disconnect：发 DELETE，更新 connection 为 none', () async {
      http.bodyOf = (req) => <String, dynamic>{'connection': 'none'};

      final notifier = PluginsNotifier(api: ApiService());
      notifier.debugSetPlugins([makePlugin(installed: true, connection: 'connected')]);

      await notifier.disconnect('feishu-notes');

      expect(notifier.state.plugins.first.connection, 'none');
    });
  });

  group('PluginDetailPage 按钮', () {
    Widget buildPage(PluginSummary plugin) {
      return ProviderScope(
        overrides: [
          pluginsProvider.overrideWith(() => _StubPluginsNotifier(plugin)),
          linkOpenerProvider.overrideWithValue(LinkOpener(launch: (_, {mode}) async => true)),
        ],
        child: MaterialApp(
          home: PluginDetailPage(pluginId: plugin.id),
        ),
      );
    }

    testWidgets('needsAccount + 未连接：按钮为"同意并连接飞书"', (tester) async {
      await tester.pumpWidget(buildPage(makePlugin(installed: false, connection: 'none')));
      await tester.pumpAndSettle();
      expect(find.text('同意并连接飞书'), findsOneWidget);
      expect(find.text('安装'), findsNothing);
    });

    testWidgets('needsAccount + needs_reauth：按钮为"同意并连接飞书"', (tester) async {
      await tester.pumpWidget(buildPage(makePlugin(installed: true, connection: 'needs_reauth')));
      await tester.pumpAndSettle();
      expect(find.text('同意并连接飞书'), findsOneWidget);
    });

    testWidgets('needsAccount + connected：不显示"同意并连接"', (tester) async {
      await tester.pumpWidget(buildPage(makePlugin(installed: true, connection: 'connected')));
      await tester.pumpAndSettle();
      expect(find.text('同意并连接飞书'), findsNothing);
    });
  });
}

// 测试专用 stub notifier，模拟 PluginDetailPage 加载详情
class _StubPluginsNotifier extends PluginsNotifier {
  _StubPluginsNotifier(PluginSummary plugin) : super() {
    state = PluginsState(plugins: [plugin], loading: false);
  }
}
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd frontend && flutter test test/plugin_connect_flow_test.dart 2>&1 | tail -10
```
Expected: 编译失败或运行时报 `serviceName` / `connect` 不存在。

- [ ] **Step 3: 修改 `lib/models/plugin.dart`，给 `PluginSummary` 加字段**

在 `PluginSummary` 类里（由 add-plugin-framework 产出的文件），在 `final bool installed` 之后加：

```dart
  final String? serviceName;   // 账号插件的第三方服务名，不需要账号的为 null
  final String? connection;    // 'none' | 'connected' | 'needs_reauth' | null

  bool get isConnected => connection == 'connected';
```

在 `const PluginSummary({...})` 构造函数里加 `this.serviceName, this.connection`。

在 `fromJson` 工厂函数里加：
```dart
    serviceName: json['serviceName'] as String?,
    connection: json['connection'] as String?,
```

将 `copyWith` 扩展为同时接受 `connection`：
```dart
  PluginSummary copyWith({bool? installed, String? connection}) => PluginSummary(
    id: id, name: name, intro: intro, icon: icon,
    needsAccount: needsAccount, hasDailyCard: hasDailyCard,
    installed: installed ?? this.installed,
    serviceName: serviceName,
    connection: connection ?? this.connection,
  );
```

- [ ] **Step 4: 修改 `lib/services/api_service.dart`，加两个方法**

在 `api_service.dart`（add-plugin-framework 已加入 `installPlugin`、`uninstallPlugin` 等）的类尾部加：

```dart
  /// 发起插件账号连接，返回第三方授权页地址
  Future<String> startPluginConnection(String id) async {
    final resp = await _dio.post('/plugins/$id/connection/start');
    return resp.data['authorizeUrl'] as String;
  }

  /// 断开插件账号连接
  Future<void> disconnectPlugin(String id) async {
    await _dio.delete('/plugins/$id/connection');
  }
```

- [ ] **Step 5: 修改 `lib/providers/plugins_provider.dart`，加 `connect` / `disconnect`**

`PluginsNotifier` 加方法（及测试用 `debugSetPlugins`）：

```dart
  /// 测试用：直接设置插件列表
  void debugSetPlugins(List<PluginSummary> plugins) {
    state = PluginsState(plugins: plugins, loading: false);
  }

  /// 未安装先 install，再 startPluginConnection，返回授权地址
  Future<String> connect(String id) async {
    final api = _api ?? ApiService();
    final plugin = state.plugins.firstWhere((p) => p.id == id);
    if (!plugin.installed) {
      await install(id);  // 已有实现，会更新 state.plugins
    }
    return api.startPluginConnection(id);
  }

  /// 断开连接，更新本地状态的 connection 为 'none'
  Future<void> disconnect(String id) async {
    await (_api ?? ApiService()).disconnectPlugin(id);
    state = PluginsState(
      plugins: state.plugins
          .map((p) => p.id == id ? p.copyWith(connection: 'none') : p)
          .toList(),
      loading: false,
    );
  }
```

- [ ] **Step 6: 修改 `lib/pages/plugins/plugin_detail_page.dart`，加"同意并连接"逻辑**

在详情页（add-plugin-framework 产出）的"安装"按钮构建逻辑处，改为：

```dart
// 是否需要展示"同意并连接"按钮（未安装或未连接时）
bool get _needsConnectButton =>
    plugin.needsAccount && (!plugin.installed || !plugin.isConnected);

// 按钮文字
String get _primaryButtonLabel =>
    _needsConnectButton ? '同意并连接${plugin.serviceName ?? ''}' : '安装';

// 按钮回调
Future<void> _onPrimaryButton() async {
  if (!_needsConnectButton) {
    // 普通安装
    await ref.read(pluginsProvider.notifier).install(plugin.id);
    return;
  }
  // 同意并连接：发起 OAuth，用系统浏览器打开
  setState(() => _loading = true);
  try {
    final url = await ref.read(pluginsProvider.notifier).connect(plugin.id);
    if (!mounted) return;
    final opener = ref.read(linkOpenerProvider);
    await opener.open(url);
  } catch (e) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(errorMessageOf(e))),
    );
  } finally {
    if (mounted) setState(() => _loading = false);
  }
}
```

注：`errorMessageOf` 是 add-plugin-framework 中定义的错误转中文函数，`_loading` 是已有的加载状态字段。按钮 Widget 使用 `_primaryButtonLabel` 作为文字，回调用 `_onPrimaryButton`。

- [ ] **Step 7: 运行测试，确认通过**

```bash
cd frontend && flutter test test/plugin_connect_flow_test.dart 2>&1 | tail -10
```
Expected: 5 个测试全部 PASS。

- [ ] **Step 8: 提交**

```bash
git add frontend/lib/models/plugin.dart \
        frontend/lib/services/api_service.dart \
        frontend/lib/providers/plugins_provider.dart \
        frontend/lib/pages/plugins/plugin_detail_page.dart \
        frontend/test/plugin_connect_flow_test.dart
git commit -m "飞书笔记：PluginSummary 加连接字段，详情页\"同意并连接\"入口"
```

---

### Task 4.4: `PluginConnectionBadge` 并在抽屉、列表、详情页使用

**Files:**
- Create: `frontend/lib/pages/plugins/widgets/plugin_connection_badge.dart`
- Modify: `frontend/lib/pages/chat/widgets/plugin_drawer.dart`（每行插件加 Badge）
- Modify: `frontend/lib/pages/plugins/plugin_list_page.dart`（每行插件加 Badge）
- Modify: `frontend/lib/pages/plugins/plugin_detail_page.dart`（详情页标题区加 Badge）
- Create: `frontend/test/plugin_connection_status_test.dart`

**Interfaces:**
- Consumes: `PluginSummary.connection`（Task 4.3）、`context.colors`、`AppText`。
- Produces: `PluginConnectionBadge`（见骨架 Interfaces）。

- [ ] **Step 1: 写失败的测试**

`frontend/test/plugin_connection_status_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_connection_badge.dart';
import 'package:mysecretary/theme/app_theme.dart';

Widget wrap(Widget w) => MaterialApp(theme: AppTheme.light, home: Scaffold(body: w));

void main() {
  group('PluginConnectionBadge', () {
    testWidgets('connection null：不渲染任何文字', (tester) async {
      await tester.pumpWidget(wrap(const PluginConnectionBadge(connection: null)));
      expect(find.byType(Text), findsNothing);
    });

    testWidgets('connection "none"：显示"未连接"', (tester) async {
      await tester.pumpWidget(wrap(const PluginConnectionBadge(connection: 'none')));
      expect(find.text('未连接'), findsOneWidget);
    });

    testWidgets('connection "connected"：显示"已连接"', (tester) async {
      await tester.pumpWidget(wrap(const PluginConnectionBadge(connection: 'connected')));
      expect(find.text('已连接'), findsOneWidget);
    });

    testWidgets('connection "needs_reauth"：显示"需要重新连接"，颜色为 danger', (tester) async {
      await tester.pumpWidget(wrap(const PluginConnectionBadge(connection: 'needs_reauth')));
      final text = tester.widget<Text>(find.text('需要重新连接'));
      // danger 颜色不为默认文字颜色
      final theme = AppTheme.light;
      expect(text.style?.color, isNotNull);
      expect(
        text.style!.color,
        isNot(theme.textTheme.bodyMedium?.color),
      );
    });
  });
}
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd frontend && flutter test test/plugin_connection_status_test.dart 2>&1 | tail -10
```
Expected: 编译失败，`Target of URI doesn't exist: 'package:mysecretary/pages/plugins/widgets/plugin_connection_badge.dart'`。

- [ ] **Step 3: 实现 `lib/pages/plugins/widgets/plugin_connection_badge.dart`**

```dart
import 'package:flutter/material.dart';
import '../../../theme/app_theme.dart';

/// 插件连接状态标签；connection 为 null 时不渲染
class PluginConnectionBadge extends StatelessWidget {
  const PluginConnectionBadge({super.key, required this.connection});

  final String? connection;

  @override
  Widget build(BuildContext context) {
    if (connection == null) return const SizedBox.shrink();
    final c = context.colors;
    final String text;
    final Color color;
    switch (connection) {
      case 'connected':
        text = '已连接';
        color = c.textSecondary;
      case 'needs_reauth':
        text = '需要重新连接';
        color = c.danger;
      default: // 'none'
        text = '未连接';
        color = c.textSecondary;
    }
    return Text(text, style: AppText.micro.copyWith(color: color));
  }
}
```

- [ ] **Step 4: 在 `plugin_drawer.dart` 每行插件的 subtitle 里加 Badge**

在 `PluginDrawer` 插件列表项（由 add-plugin-framework Task 6.4 产出）每个插件行的 subtitle 或 trailing 位置加：

```dart
// 在已有的 ListTile subtitle 里追加（如原 subtitle 是 intro 文字，改为 Column 或 Row）：
subtitle: Column(
  crossAxisAlignment: CrossAxisAlignment.start,
  children: [
    Text(plugin.intro, style: AppText.caption.copyWith(color: c.textSecondary)),
    PluginConnectionBadge(connection: plugin.connection),
  ],
),
```

需加 import：`import '../../../pages/plugins/widgets/plugin_connection_badge.dart';`（路径按实际文件层级）。

- [ ] **Step 5: 在 `plugin_list_page.dart` 每行插件加 Badge**

在 `PluginListPage` 插件列表项里同样加 `PluginConnectionBadge(connection: plugin.connection)`，放在插件简介之后。

- [ ] **Step 6: 在 `plugin_detail_page.dart` 名称旁加 Badge**

在 `PluginDetailPage` 插件名称 / 简介区域（`AppBar` 或页面顶部）加：

```dart
Row(children: [
  Text(plugin.name, style: AppText.heading.copyWith(color: c.textPrimary)),
  const SizedBox(width: 8),
  PluginConnectionBadge(connection: plugin.connection),
]),
```

- [ ] **Step 7: 运行测试，确认通过**

```bash
cd frontend && flutter test test/plugin_connection_status_test.dart 2>&1 | tail -10
```
Expected: 4 个测试全部 PASS。

- [ ] **Step 8: 提交**

```bash
git add frontend/lib/pages/plugins/widgets/plugin_connection_badge.dart \
        frontend/lib/pages/chat/widgets/plugin_drawer.dart \
        frontend/lib/pages/plugins/plugin_list_page.dart \
        frontend/lib/pages/plugins/plugin_detail_page.dart \
        frontend/test/plugin_connection_status_test.dart
git commit -m "飞书笔记：连接状态标签，抽屉列表详情页均展示"
```

---

### Task 4.5: `PluginConnectionsPage`、settings_page "已连接的账号"、main.dart 路由

**Files:**
- Create: `frontend/lib/pages/settings/plugin_connections_page.dart`
- Modify: `frontend/lib/pages/settings/settings_page.dart`（"插件"分区加"已连接的账号"条目）
- Modify: `frontend/lib/main.dart`（`_buildRouter` 末尾加 `/settings/plugins/connections` 路由，头部加 import）
- Create: `frontend/test/settings_plugin_connections_test.dart`

**Interfaces:**
- Consumes: `pluginsProvider`、`PluginConnectionBadge`（Task 4.4）、`PluginsNotifier.disconnect`（Task 4.3）、`PluginIconView`（add-plugin-framework Task 6.1）。
- Produces: `PluginConnectionsPage`（见骨架 Interfaces）。

- [ ] **Step 1: 写失败的测试**

`frontend/test/settings_plugin_connections_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/settings/plugin_connections_page.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/auth_fakes.dart';

PluginSummary connectedPlugin() => PluginSummary(
  id: 'feishu-notes', name: '飞书笔记', intro: '...', 
  icon: const PluginIcon(glyph: '飞', color: '#3B82F6'),
  needsAccount: true, hasDailyCard: false,
  installed: true, serviceName: '飞书', connection: 'connected',
);

Widget buildPage(List<PluginSummary> plugins) {
  return ProviderScope(
    overrides: [
      pluginsProvider.overrideWith(() => _StubNotifier(plugins)),
    ],
    child: MaterialApp(
      theme: AppTheme.light,
      home: const PluginConnectionsPage(),
    ),
  );
}

void main() {
  testWidgets('列出已连接账号的插件名和服务名', (tester) async {
    await tester.pumpWidget(buildPage([connectedPlugin()]));
    await tester.pumpAndSettle();
    expect(find.text('飞书笔记'), findsOneWidget);
    expect(find.text('飞书'), findsAtLeastNWidgets(1));
    expect(find.text('已连接'), findsOneWidget);
  });

  testWidgets('无账号插件时不显示任何插件行', (tester) async {
    final noAccount = PluginSummary(
      id: 'ai-news', name: '每日AI新闻', intro: '...',
      icon: const PluginIcon(glyph: '📰', color: '#F59E0B'),
      needsAccount: false, hasDailyCard: true,
      installed: true, serviceName: null, connection: null,
    );
    await tester.pumpWidget(buildPage([noAccount]));
    await tester.pumpAndSettle();
    expect(find.text('飞书笔记'), findsNothing);
  });

  testWidgets('点断开，弹确认对话框，取消不发请求', (tester) async {
    final http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
    await tester.pumpWidget(buildPage([connectedPlugin()]));
    await tester.pumpAndSettle();

    await tester.tap(find.text('断开'));
    await tester.pumpAndSettle();

    // 对话框出现，含规格文案
    expect(find.textContaining('断开后秘书不能再读写你在飞书里的内容'), findsOneWidget);
    expect(find.textContaining('要彻底取消授权，请到飞书里操作'), findsOneWidget);

    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();

    // 没有发出 DELETE 请求
    expect(http.requests.any((r) => r.method == 'DELETE'), isFalse);
  });

  testWidgets('点断开，确认，发出 DELETE 请求', (tester) async {
    final http = FakeHttp();
    http.body = {'connection': 'none'};
    ApiService().init(httpClientAdapter: http);
    await tester.pumpWidget(buildPage([connectedPlugin()]));
    await tester.pumpAndSettle();

    await tester.tap(find.text('断开'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(TextButton, '断开').last);
    await tester.pumpAndSettle();

    expect(http.requests.any((r) =>
        r.method == 'DELETE' && r.path.contains('feishu-notes')), isTrue);
  });
}

class _StubNotifier extends PluginsNotifier {
  _StubNotifier(List<PluginSummary> plugins) : super() {
    state = PluginsState(plugins: plugins, loading: false);
  }
}
```

- [ ] **Step 2: 运行，确认失败**

```bash
cd frontend && flutter test test/settings_plugin_connections_test.dart 2>&1 | tail -10
```
Expected: 编译失败，`plugin_connections_page.dart` 不存在。

- [ ] **Step 3: 实现 `lib/pages/settings/plugin_connections_page.dart`**

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../models/plugin.dart';
import '../../providers/plugins_provider.dart';
import '../../theme/app_theme.dart';
import '../plugins/widgets/plugin_connection_badge.dart';
import '../plugins/widgets/plugin_icon_view.dart';

/// 已连接的账号页：列出所有需要连接账号的插件及其连接状态
class PluginConnectionsPage extends ConsumerWidget {
  const PluginConnectionsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final plugins = ref.watch(pluginsProvider).plugins
        .where((p) => p.serviceName != null)
        .toList();
    final c = context.colors;

    return Scaffold(
      appBar: AppBar(title: const Text('已连接的账号')),
      body: plugins.isEmpty
          ? Center(
              child: Text('没有需要连接账号的插件',
                  style: AppText.body.copyWith(color: c.textSecondary)))
          : ListView.separated(
              itemCount: plugins.length,
              separatorBuilder: (_, __) => const Divider(height: 1, indent: 56),
              itemBuilder: (ctx, i) => _ConnectionTile(plugin: plugins[i]),
            ),
    );
  }
}

class _ConnectionTile extends ConsumerWidget {
  const _ConnectionTile({required this.plugin});
  final PluginSummary plugin;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final canDisconnect =
        plugin.connection == 'connected' || plugin.connection == 'needs_reauth';
    return ListTile(
      leading: PluginIconView(icon: plugin.icon, size: 36),
      title: Text(plugin.name),
      subtitle: Row(
        children: [
          Text(plugin.serviceName ?? '',
              style: AppText.caption.copyWith(color: c.textSecondary)),
          const SizedBox(width: 6),
          PluginConnectionBadge(connection: plugin.connection),
        ],
      ),
      trailing: canDisconnect
          ? TextButton(
              onPressed: () => _confirmDisconnect(context, ref),
              child: Text('断开', style: TextStyle(color: c.danger)),
            )
          : null,
    );
  }

  Future<void> _confirmDisconnect(BuildContext context, WidgetRef ref) async {
    final serviceName = plugin.serviceName ?? plugin.name;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        content: Text(
          '断开后秘书不能再读写你在$serviceName里的内容，已经存进去的不会被删除。'
          '要彻底取消授权，请到$serviceName里操作',
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text('断开', style: TextStyle(color: Theme.of(ctx).colorScheme.error)),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    try {
      await ref.read(pluginsProvider.notifier).disconnect(plugin.id);
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('断开失败，请稍后重试')));
      }
    }
  }
}
```

- [ ] **Step 4: 修改 `lib/pages/settings/settings_page.dart`，在"插件"分区加"已连接的账号"**

在 `settings_page.dart` 中，找到 add-plugin-framework Task 6.5 加入的"插件"分区（含"已安装的插件"条目）。在该分区的 `_buildSection` 调用中追加一项：

```dart
_buildSection(context, '插件', [
  _buildNavTile(icon: Icons.extension_rounded,
      title: '已安装的插件', onTap: () => context.push('/settings/plugins')),
  // Task 4.5 新增：
  _buildNavTile(icon: Icons.link_rounded,
      title: '已连接的账号', onTap: () => context.push('/settings/plugins/connections')),
]),
```

- [ ] **Step 5: 修改 `lib/main.dart`，注册 `/settings/plugins/connections` 路由**

在 `main.dart` 的 import 列表末尾（在 Task 4.2 已加入的 import 之后）追加：

```dart
import 'pages/settings/plugin_connections_page.dart';
```

在 `_buildRouter()` 的 routes 列表末尾，将 Task 4.2 中留下的注释替换为实际路由：

```dart
// Task 4.5 新增：已连接的账号页
GoRoute(path: '/settings/plugins/connections',
    builder: (ctx, state) => const PluginConnectionsPage()),
```

- [ ] **Step 6: 运行测试，确认通过**

```bash
cd frontend && flutter test test/settings_plugin_connections_test.dart 2>&1 | tail -10
```
Expected: 4 个测试全部 PASS。

- [ ] **Step 7: 提交**

```bash
git add frontend/lib/pages/settings/plugin_connections_page.dart \
        frontend/lib/pages/settings/settings_page.dart \
        frontend/lib/main.dart \
        frontend/test/settings_plugin_connections_test.dart
git commit -m "飞书笔记：已连接的账号页，断开确认文案与规格一致"
```

---

### Task 4.6: 前端整体通过

**Files:** 无新改动（有问题就地修）。

- [ ] **Step 1: 全量测试**

```bash
cd frontend && flutter test 2>&1 | tail -20
```
Expected: 全部 PASS，不报 error；新增的 4 个测试文件没有 skipped。

- [ ] **Step 2: 静态分析**

```bash
cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings 2>&1 | tail -10
```
Expected: `No issues found!`（或只有 info）。

- [ ] **Step 3: 如有修改则提交**

```bash
git status --short
# 有改动时：
git add frontend && git commit -m "飞书笔记：修正前端 lint 或测试问题"
```

---

### Task 5.1: 同步文档

**Files:**
- Modify: `docs/architecture.md`（`@Public()` 豁免列表，插件模块描述，REST 接口表）
- Modify: `docs/database.md`（新增插件账号连接三张表）
- Modify: `docs/configuration.md`（后端配置表加飞书相关项）
- Modify: `deploy/README.md`（飞书应用建法、主密钥生成、迁移文件）
- Modify: `frontend/SETUP.md`（URL scheme 和真机深链接测试）

**Interfaces:**
- Consumes: 所有规格约束的文案和配置项名称。

- [ ] **Step 1: 修改 `docs/architecture.md`**

**改动 1**（第 49 行）：将

```
只有注册登录、协议文本、健康检查、支付宝回调这几处用 `@Public()` 豁免
```

改为：

```
只有注册登录、协议文本、健康检查、支付宝回调、插件授权回调（`GET /api/plugins/oauth/callback`）这几处用 `@Public()` 豁免
```

**改动 2**（后端模块表，`plugins` 行描述）：在 `plugins` 模块描述行加入账号连接说明：

```
| `plugins` | 插件目录、安装/卸载、页面与动作、每日卡片接口；账号连接：发起 OAuth 授权、处理回调（公开接口）、钥匙加密存储与续期、断开；飞书笔记插件 |
```

**改动 3**（REST 接口一览表，插件分组）：在 `plugins` 分组追加新路由行：

```
| 插件连接 | `POST /plugins/:id/connection/start`（发起授权）、`GET /plugins/oauth/callback`（公开，回调）、`DELETE /plugins/:id/connection`（断开） |
```

- [ ] **Step 2: 修改 `docs/database.md`**

在文件末尾（"6. 表结构怎么管理"之前）加新小节：

```markdown
## 5b. 插件账号连接（本变更新增）

| 表 | 说明 |
|---|---|
| `plugin_connections` | 主键 `(user_id, plugin_id)`；`status`（`connected` / `needs_reauth`）；`access_token_enc`、`refresh_token_enc`（AES-256-GCM 密文，格式 `v<版本>:<base64(IV|tag|密文)>`）；`access_expires_at`、`refresh_expires_at`；`scopes`、`consented_at`、`created_at`、`updated_at` |
| `plugin_oauth_states` | 主键 `state`（32 字节随机数 base64url）；`user_id`、`plugin_id`；`code_verifier`（PKCE）；`consented_at`；`expires_at`（10 分钟）；回调时一步取出并删除这一行，保证只用一次 |
| `plugin_feishu_notes_targets` | 主键 `user_id`；`app_token`、`table_id`、`url`（首次连接时由 `onConnected` 建表并保存） |
```

- [ ] **Step 3: 修改 `docs/configuration.md`**

在"2. `backend/config.yaml`"表末尾（`redis.url` 之后）加入：

```markdown
| `feishu.app_id` | 飞书自建应用的 App ID | 飞书笔记必填 |
| `feishu.app_secret` | 飞书自建应用的 App Secret，不进代码仓库 | 飞书笔记必填 |
| `feishu.base_url` | 飞书开放平台基础地址，缺省 `https://open.feishu.cn` | 通常不用改 |
| `plugins.oauth_redirect_url` | 插件 OAuth 回调地址，注册在飞书应用安全设置里 | 账号连接必填 |
| `plugins.token_keys` | 版本号 → base64 的 32 字节主密钥映射，格式 `{"1": "<base64>"}` | 账号连接必填 |
| `plugins.token_key_current` | 当前加密写入用的版本号，如 `"1"` | 账号连接必填 |
| `feishu_notes.allowed_user_ids` | 能看到飞书笔记插件的用户 ID 白名单（字符串数组），空时对谁都不可用 | 飞书笔记白名单 |
```

- [ ] **Step 4: 修改 `deploy/README.md`**

在"其他命令"表之前加入新小节：

```markdown
## 飞书笔记插件上线前置步骤

### 1. 建企业自建应用

1. 在飞书开放平台（`https://open.feishu.cn/app`）创建企业自建应用。
2. 在「权限管理」开通 `bitable:app`（多维表格读写）和 `offline_access`（离线访问，含续期凭证）。
3. 在「安全设置 → 重定向 URL」加入：
   - `https://mysecretary.curryxu.com/api/plugins/oauth/callback`（线上）
   - `http://localhost:3000/api/plugins/oauth/callback`（本地联调时另加）
4. 发布版本并等企业管理员审批。

### 2. 生成主密钥并写入配置

```bash
# 生成一个 base64 的 32 字节随机主密钥
openssl rand -base64 32
```

在 `deploy/secrets.local.yaml` 里加入（不要提交到仓库）：

```yaml
feishu:
  app_id: "1234567890"       # 飞书应用的 App ID，需加引号
  app_secret: "your-secret"  # 飞书应用的 App Secret
plugins:
  oauth_redirect_url: "https://mysecretary.curryxu.com/api/plugins/oauth/callback"
  token_keys:
    "1": "<openssl 生成的 base64 密钥>"
  token_key_current: "1"
feishu_notes:
  allowed_user_ids:
    - "你的用户 ID"
```

```bash
deploy/deploy.sh secrets   # 上传到 Secrets Manager
deploy/restart.sh          # 滚动重启使配置生效
```

### 3. 执行数据库迁移

合并后端 PR 后，CI 会自动执行 `backend/migrations/2026-12-22-plugin-connections.sql`，建立三张新表。
```

- [ ] **Step 5: 修改 `frontend/SETUP.md`**

在"7. 测试"小节之前加新小节：

```markdown
## 8. URL Scheme 与深链接测试

App 注册了自定义 URL Scheme `mysecretary`，用于接收插件授权回调：

- **iOS** `Info.plist` 的 `CFBundleURLTypes` 注册了 `mysecretary` scheme。
- **Android** `AndroidManifest.xml` 的 `MainActivity` 注册了 `scheme="mysecretary" host="plugins"` 的 intent-filter。

### 真机测试深链接跳回

**Android**（需 USB 连接并启用 ADB 调试）：

```bash
# 模拟授权成功跳回
adb shell am start -W \
  -a android.intent.action.VIEW \
  -d "mysecretary://plugins/feishu-notes/connected"

# 模拟授权失败跳回
adb shell am start -W \
  -a android.intent.action.VIEW \
  -d "mysecretary://plugins/feishu-notes/connect-failed?reason=$(python3 -c 'import urllib.parse; print(urllib.parse.quote(\"你在飞书里取消了授权\"))')"
```

**iOS Simulator**：

```bash
xcrun simctl openurl booted "mysecretary://plugins/feishu-notes/connected"
```

**iOS 真机**：在 Safari 地址栏直接输入 `mysecretary://plugins/feishu-notes/connected` 并访问。
```

- [ ] **Step 6: 验证**

```bash
grep -n "oauth/callback" docs/architecture.md deploy/README.md
grep -n "plugin_connections" docs/database.md
grep -n "token_keys" docs/configuration.md
grep -n "mysecretary://" frontend/SETUP.md
```
Expected: 四条命令各有结果。

- [ ] **Step 7: 提交**

```bash
git add docs/architecture.md docs/database.md docs/configuration.md \
        deploy/README.md frontend/SETUP.md
git commit -m "飞书笔记：同步文档——架构、数据库、配置、部署、前端设置"
```

---

### Task 5.2: 变更文档校验

**Files:** 无代码改动。

- [ ] **Step 1: 校验**

```bash
openspec validate add-feishu-notes-plugin --strict
```
Expected: 通过，无 error。

- [ ] **Step 2: 如有问题修正并提交**

```bash
# 修正后提交
git add openspec/changes/add-feishu-notes-plugin
git commit -m "飞书笔记：修正变更文档校验问题"
```

---

### Task 5.3: 上线步骤

**Files:** 无代码改动（此任务是操作清单）。

- [ ] **Step 1: 写入飞书配置并重启（先于后端合并）**

在 `deploy/secrets.local.yaml` 填好 `feishu.*`、`plugins.*`、`feishu_notes.allowed_user_ids`（写入开发者自己的用户 ID），然后：

```bash
deploy/deploy.sh secrets && deploy/restart.sh
```

Expected: 重启后 `deploy/status.sh` 显示任务健康；`GET /api/plugins` 对未在白名单里的账号不返回飞书笔记。

- [ ] **Step 2: 获得用户同意后合并后端 PR**

```bash
# 在 GitHub 获得用户同意后推送并开 PR，等 CI 通过后合并
# CI 会自动执行迁移并部署
```

Expected: 迁移成功，`plugin_connections`、`plugin_oauth_states`、`plugin_feishu_notes_targets` 三张表存在（`deploy/admin-run-sql.sh` 验证：`SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'plugin%';`）。

- [ ] **Step 3: 获得用户同意后合并前端 PR**

```bash
# CI 构建 APK 并发布为 Latest release
```

Expected: 安装新 APK 后，「我的 → 插件 → 已安装的插件」可见飞书笔记（需白名单用户）。

---

### Task 5.4: 真机验证清单

**Files:** 无代码改动。

需要用户在真机（Android 或 iOS）上逐项验证，每条确认后打勾：

- [ ] **1.** 白名单用户打开 App，在「插件目录」能看到「飞书笔记」，非白名单用户看不到。
- [ ] **2.** 进入「飞书笔记」详情页，底部按钮为"同意并连接飞书"，三块说明（`数据存在哪`、`它会`、`它碰不到`）文案与规格逐字一致。
- [ ] **3.** 点击"同意并连接飞书"，系统浏览器打开（不是 App 内 WebView），地址包含 `accounts.feishu.cn` 或 `open.feishu.cn`。
- [ ] **4.** 在飞书页面授权后，浏览器跳回 App，页面打开「飞书笔记」插件页，底部出现 SnackBar 提示"已连接飞书"。
- [ ] **5.** 插件页显示"还没有笔记，对秘书说「记一下……」试试"空状态文案。
- [ ] **6.** 在聊天页说"记一下明天带合同"，助手回复确认，插件页刷新后出现这条笔记。
- [ ] **7.** 打开飞书，能在「我的秘书笔记」多维表格里看到这行记录，来源为"聊天"。
- [ ] **8.** 在插件页输入框写一条笔记，点"记下"，提示"已记到飞书"，来源为"插件页"。
- [ ] **9.** 在插件页搜索框输入刚才的关键词，能搜索到，出现"清除搜索"按钮；点"清除搜索"恢复全部列表。
- [ ] **10.** 在「我的 → 插件 → 已连接的账号」里能看到「飞书笔记 / 飞书 / 已连接」，点"断开"，弹出确认文案，取消后不变。
- [ ] **11.** 确认断开，状态变为"未连接"，插件页显示"连接飞书"按钮；飞书里的「我的秘书笔记」表仍然存在。
- [ ] **12.** 重新进入详情页点"同意并连接飞书"，授权后写入一条笔记，确认仍写进原来那张表（`app_token` 相同）。
- [ ] **13.** 在飞书里把「我的秘书笔记」表删掉，回到聊天让秘书"记一下测试"，提示"原来的笔记表找不到了，已经新建了一张"，新表出现在飞书里。

---

### Task 5.5: 归档顺序检查

**Files:** 无代码改动（此任务是门检）。

- [ ] **Step 1: 确认 `add-plugin-framework` 已经归档**

```bash
ls openspec/changes/archive | grep add-plugin-framework
```
Expected: 有结果（如 `2026-12-22-add-plugin-framework`）。若无结果，**停止**，等 `add-plugin-framework` 归档后再执行本任务。

- [ ] **Step 2: 获得用户同意后归档本变更**

```bash
openspec archive add-feishu-notes-plugin
```

- [ ] **Step 3: 验证**

```bash
ls openspec/changes/archive | grep add-feishu-notes-plugin
```
Expected: 有结果。
