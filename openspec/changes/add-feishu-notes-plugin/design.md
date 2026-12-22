## Context

动机和范围见 `proposal.md`，要求见 `specs/`。本设计建立在 `add-plugin-framework` 的 `design.md` 之上（插件方接口、运行时检查、能力变工具、卡片随消息保存），这里只写新增的部分。

归档顺序：`add-profile-names` → `add-plugin-framework` → 本变更（三者都修改了 `user/profile-settings` 的「账户注销」，本变更依次以前两者为基础）。

现状和约束：

- 后端：
  - 全局 `JwtAuthGuard`，`@Public()` 豁免。ALB 只有一个目标组，新开公开接口只改控制器。
  - 有公网出站能力，可以直接调用 `open.feishu.cn`。
  - 没有 KMS，也没有字段级加密工具；配置整体是一份 YAML，存在 Secrets Manager 里。
  - 发版时会短暂有两个任务同时运行。
- 前端：已有 `url_launcher`（框架变更里加的），没有 `app_links`。`Info.plist` 没有 `CFBundleURLTypes`，`AndroidManifest.xml` 没有 `BROWSABLE` 的 intent-filter。第一阶段不加 URL scheme 支持，第二阶段再补。
- 飞书开放平台的文档站（`open.feishu.cn`，以及国际站 `open.larksuite.com`）在调研环境里都被公司网络拦截。接口细节来自官方 SDK 示例仓库的源码核对，详情见「飞书接口事实与核实状态」。

## Goals / Non-Goals

**Goals:**

- 账号连接做成插件框架的通用能力，飞书笔记只提供飞书相关的四件事：授权地址、换钥匙、续期、首次连接时建表。
- 钥匙全程只在服务端出现：加密落库，主密钥不进数据库，接口、日志、客户端都看不到。
- 同一份钥匙在两个任务并存时也只续期一次。

**Non-Goals:**

- 不做通用的第三方账号管理（多账号、切换账号）。每个用户每个插件最多一个连接。
- 不做钥匙的主动吊销接口。飞书没有确认可用的吊销接口；断开只删除本地钥匙，并提示用户可以到飞书设置里取消授权。
- 不做主密钥轮换的自动化，只保证格式支持多个版本。

## Decisions

### 1. 账号连接放进插件框架，插件方只实现"连接器"

插件方的登记表增加可选的 `account` 段（`PluginAccount`），用来声明服务名（`Localized`），并提供一个连接器：

```ts
interface AccountConnector {
  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string;
  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet>;
  refresh(refreshToken: string): Promise<TokenSet>;  // 续期凭证失效时抛 ReauthRequiredError
  onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void>;  // 首次准备；抛错则整个连接作废
}
interface PluginAccount { serviceName: Localized; connector: AccountConnector }
// PluginProvider 增加可选字段：readonly account?: PluginAccount;（manifest.needsAccount 为 true 时必须有）
// PluginUserContext 增加可选字段：account?: { status: ConnectionStatus; access: AccessHandle }
//   只对 provider.account 存在的插件填它；能力调用在 status !== 'connected' 时 SHALL NOT 调用插件方
TokenSet = { accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date | null; scopes: string | null }
```

框架里新增 `PluginConnectionService`，负责：

- 发起授权、处理回调、加密保存、续期、断开。
- 把"取一个能用的访问凭证"包成 `AccessHandle` 交给插件方，插件方拿不到续期凭证。
  `AccessHandle` 只有两个方法：`token()` 返回能用的访问凭证（快到期时先续期）；`invalidate()` 在第三方明确说凭证已失效时调用（例如用户在飞书里撤销了授权），把连接标为需要重新连接并清空密文。
- 授权回调里先用刚换到的凭证调用 `onConnected`，成功后才保存连接；首次准备失败时什么都不写，重连时原来那一行保持不变。

能力、页面、动作的用户上下文里增加 `account`：未连接或需要重新连接时，由运行时直接返回"需要先连接"的错误，不会调用插件方。

- **放弃让飞书笔记自己管 OAuth**：下一个"数据在第三方"的插件还得再写一遍，钥匙的安全约束也会分散在各处。
- **放弃用现成的 OAuth 库（如 passport-oauth2）**：它们围绕"登录我们自己的网站"设计，回调后要建会话；这里要的是"给已登录用户挂一个第三方连接"，自己写的部分很少（发起、回调、换取、续期四个函数），用库反而要绕。

### 2. 一次性授权标识存数据库，回调地址全插件共用

表 `plugin_oauth_states` 的列：

| 列 | 说明 |
|----|------|
| `state` | 主键，32 字节随机数的 base64url |
| `user_id`、`plugin_id` | 发起授权的用户和插件 |
| `code_verifier` | PKCE 用的随机串 |
| `consented_at` | 用户点"同意并连接"的时间 |
| `expires_at` | 10 分钟后过期 |

回调地址只有一个：`GET /api/plugins/oauth/callback`（`@Public()`），由 `state` 找到用户和插件。用 `DELETE FROM plugin_oauth_states WHERE state = $1 AND expires_at > now() RETURNING ...` 一步取出并删掉这一行：能取到的只有第一次，所以只能用一次，也不需要"已使用"标记列。每次发起授权时顺手删掉过期超过一天的行。

- **放弃无状态的签名 state（HMAC/JWT）**：PKCE 的 `code_verifier` 和同意时间总得存在某处；签名 state 也做不到"只能用一次"。
- **放弃每个插件一个回调地址**：飞书控制台里要登记的重定向地址会越来越多。由 `state` 区分插件就够了。

### 3. 钥匙加密：AES-256-GCM，主密钥带版本号

- 配置 `plugins.token_keys` 是"版本号 → base64 编码的 32 字节密钥"的表，`plugins.token_key_current` 指定当前写入用哪个版本。
- 密文格式为 `v<版本>:<base64(12 字节 IV | 16 字节 tag | 密文)>`，访问凭证和续期凭证分开加密。
- 解密时按前缀里的版本取密钥。续期时用当前版本重新加密，所以换主密钥后旧连接会在下次续期时迁过去。
- 缺少主密钥时，需要连接账号的插件在目录里显示为不可用，后端照常启动。

- **放弃 KMS**：要改任务角色，CI 会卡住，还要多一次网络调用；现在只有一个用户。以后量上来再换，密文格式里的版本号可以兼容。
- **放弃把钥匙存在客户端（`flutter_secure_storage`）**：秘书在服务端调用插件，钥匙在客户端的话，每次聊天都要客户端转交，等于把钥匙暴露给网络。

### 4. 续期：行锁保证只续一次

表 `plugin_connections` 以 `(user_id, plugin_id)` 为主键，列有：

- `status`：`connected` / `needs_reauth`
- `access_token_enc`、`refresh_token_enc`
- `access_expires_at`、`refresh_expires_at`
- `scopes`、`consented_at`、`created_at`、`updated_at`

取访问凭证的流程：

1. 读出连接。离到期还有 5 分钟以上就直接解密返回。
2. 否则开事务，`SELECT ... FOR UPDATE` 锁住这一行，再判断一次是否已被别的请求续过。
3. 还没续过就调用 `connector.refresh`，写回新的两份凭证，然后提交。
4. 续期抛 `ReauthRequired` 时，把 `status` 设为 `needs_reauth`，清空两份密文，再抛给调用方。

飞书的续期凭证用一次就作废，所以两个任务同时续期，后一个必然失败并把连接误判为失效。行锁正是为了防这个。

### 5. 回调页：告知用户可以返回 App，第一阶段不自动跳转

回调接口返回一个很小的 HTML：

- 带 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`，`Cache-Control: no-store`。
- 页面只有一段文字（成功："已连接<服务名>，现在可以回到「我的秘书」App 了。"；失败：固定原因短句）和一个带 `mysecretary://plugins/<id>/connected`（或 `connect-failed?reason=…`）地址的"返回我的秘书"按钮。
- **第一阶段**：App 还不识别 `mysecretary://` 链接，按钮点了没有反应——这没有关系，文字已经告知用户可以手动切回 App；App 在 `AppLifecycleState.resumed` 时刷新插件目录，状态自动更新。
- **第二阶段**：补上 URL scheme 支持后，按钮（以及未来可能加的 `<meta http-equiv="refresh">`）就能直接跳回 App。

URL 里不带任何凭证。错误原因只给几种固定的短句（通过 `messages.ts` 键按用户语言取值）：`plugin.connect.denied`、`plugin.connect.unavailable`、`plugin.connect.setupFailed`、`plugin.connect.linkExpired`。

- **放弃第一阶段就加 `<meta http-equiv="refresh">`**：App 还不支持 `mysecretary://`，自动跳转只会在浏览器里报错或无反应；静态页面更可靠。
- **放弃回调直接 302 到自定义 scheme**：浏览器不放行时，用户只看到一片空白。

### 6. 客户端：连接入口只在详情页，回到前台时刷新目录

**第一阶段**（不加 URL scheme）：

- 详情页（框架里的 `/plugins/:id`）对 `needsAccount` 的插件，把"安装"换成"同意并连接<服务名>"，流程是：
  1. 没装就先调用安装接口。
  2. 调用 `POST /api/plugins/:id/connection/start` 拿到授权地址。
  3. 用 `url_launcher` 的 `externalApplication` 打开。
  4. 任一步失败时提示原因（`errorMessageOf`）并保持原状态。已连接时显示"断开连接"按钮（确认后调用 `DELETE /api/plugins/:id/connection`）。
- 插件页里的"连接飞书"按钮是 `app:open_detail` 动作，回到详情页走同一条路，保证单独同意只有一个入口。
- 抽屉、列表、详情页读 `connection` 字段显示状态。
- 在现有的根组件生命周期监听（`WidgetsBindingObserver`）里，`AppLifecycleState.resumed` 且已登录时调用 `pluginsProvider.notifier.load()`；这样用户在外部浏览器授权后切回 App，插件目录状态自动更新，无需 URL scheme。

**第二阶段**再补：

- 新增 `app_links`，iOS 加 `CFBundleURLTypes`（scheme `mysecretary`），Android 加 `VIEW`+`BROWSABLE`+`DEFAULT` 的 intent-filter。
- 启动时用 `getInitialLink`，运行中监听 `uriLinkStream`；收到 connected 链接后刷新状态、打开插件页并提示"已连接<服务名>"；未登录时交给现有的登录重定向。
- "我的"页插件分区增加"已连接的账号"（`/settings/plugins/connections`）。

### 7. 飞书笔记：多维表格的读写

- 首次连接（`onConnected`）时：
  1. 在用户的"我的空间"根目录建一个多维表格，名字是「我的秘书笔记」。
  2. 在里面建一张数据表，五列：标题（文本）、内容（多行文本）、标签（多选）、记录时间（日期）、来源（单选：聊天、插件页）。
  3. 删除自带的默认数据表；删不掉也不影响。
  4. 把 `app_token`、`table_id` 和表格链接存进 `plugin_feishu_notes_targets`，以 `user_id` 为主键。
- 记一条：新增一行，带上 `client_token`（每次调用新生成的 UUID，飞书按它去重），这样超时后不确定是否写入时也不会重复。不自动重试。
- 搜笔记：调用记录搜索接口，条件是"标题包含关键词，或内容包含关键词"，按记录时间倒序，每页 10 条。
- 最近的笔记：同一个搜索接口，**不用日期条件**（日期筛选值格式未在源码中找到，见 §8 表）；改为按记录时间倒序取 `page_size` 条，再在代码里按时间截断，只保留 N 天内的记录，最多 20 条（插件页用 30 条）。
- 页面分组：按用户时区把记录时间换成日期，用分组标题加卡片列表表示。卡片的"在飞书打开"链接用表格链接。
- 表不存在：飞书返回"表格或数据表不存在"一类错误码时，写入路径重新走一遍建表、写入，并在结果里说明；列表和搜索只提示，不建表。
- 错误映射：
  - 超时（每次调用 10 秒）、限流、5xx → "飞书暂时不可用，请稍后再试"。
  - 凭证失效 → 走续期，续不上就 `needs_reauth` → "飞书连接已失效，请重新连接"。
  - 错误原文只记日志，日志里去掉请求头。
- 白名单：配置 `feishu_notes.allowed_user_ids`，作为登记表上"对当前用户可用"的判断函数。配置为空时，这个插件对谁都不可用。
- 记笔记和建任务的分界（第一阶段上线后补，2026-12-22）：
  - 起因：上线后用户说"记一下：明天下午三点给王老师回电话"，秘书建成了日历任务。用户认为这是对的，有时间要做的事不该进笔记。原规格写的是听到"记一下"就记笔记，代码里也没有任何分流说明，全靠模型自己选。
  - 规则（用户 2026-12-22 确认）：按内容分，不看"记一下"这几个字。
    1. 要去做的事建任务。说了时间直接建；用"记一下""帮我记"又没说时间，先问什么时候做。
    2. 要记住的信息记笔记。
    3. 明确说"记到飞书""记到笔记里"就记笔记，有时间也一样。
    4. 分不清是要做的事还是要记的信息，先问放笔记还是日历，不猜。
    - 直接让排日程（"这周健身三次"）没说时间的，照旧由秘书自己排，不因这条规则改成先问。
  - 曾考虑把没说时间的待办归到笔记（日历任务要日期），用户否了：待办就该进日历，缺时间就问。
- 分流上线后第二次实测（2026-12-22，用户截图）：
  - 分流本身对了：回电话、买牛奶（先问了时间）、健身三次都进了日历；"记到飞书"两句模型也明白该进笔记。
  - 出错的是另一件事：这两句模型都没调用记笔记能力，就回复"记到飞书了：……"；用户说没看到，又回"这次存上了"，还是没调用。拦截"没干活却说办好"的检查只认任务类说法（排好了、记好了、「· 名称 · 时间」清单等），"记到飞书了""存上了"漏过去了，假话被发出去并存进了聊天记录，后面几轮跟着学。
  - 处理：检查里加上"记到/存进……了""存上了""保存好了""已保存"和英文 "saved to …"，否定说法（没存上）不算；纠正提示里加一句"要记笔记就调用对应插件的能力"。这些说法对所有插件都成立，所以加在通用的检查里，不只认"飞书"两个字。
  - 另一个问题：用户说没看到后，模型先调"看最近的笔记"核对，再记，于是回复下面带出了一整串旧笔记。笔记多了会撑爆聊天框。处理：聊天卡片最多列 3 条，多的写"还有 N 条，点「打开插件」看全部"；交给模型的结果不截，插件页不受影响。没有另做"同一轮记过笔记就不附查询卡片"：假话拦住之后，这种先核对再记的情况本来就很少。
  - 写在哪：写进 `add_note` 交给模型的说明（中英文，不超过框架规定的 200 字）。不改系统提示词：没装飞书笔记的用户根本没有这项能力，提示词里写了反而多余；核心提示词有逐字对比的测试，也不该为一个插件改。
  - 验证：说明的文字用单元测试锁住；模型会不会照做，只能真机验证（tasks.md 3.9）。

### 8. 飞书接口事实与核实状态

以下来自 `facts.md`（2026-12-21，对 larksuite 官方四个 SDK 仓库源码进行了全量核对）。**核实**行可直接按表写代码；**未核实**行按宽松规则处理，0.2 任务在飞书控制台/文档里补核。

| 事实 | 内容 | 来源 | 状态 |
|------|------|------|------|
| 授权页域名 | `open.feishu.cn`（非 `accounts.feishu.cn`；后者只用于 ClientAssertion 路径） | [lark-openapi-mcp oauth.ts L28](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/auth/provider/oauth.ts#L28) | 已核实 |
| 授权 URL | `https://open.feishu.cn/open-apis/authen/v1/authorize`（路径是 `/v1/`，换取端点是 `/v2/`，版本不一致有意为之） | [oauth.ts L28–L29](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/auth/provider/oauth.ts#L28) | 已核实 |
| 授权 app 身份参数 | `client_id`（即 appId），**不是** `app_id`（后者属于 v1 OIDC 旧流程） | [oauth.ts L43](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/auth/provider/oauth.ts#L43) | 已核实 |
| 授权完整参数集 | `client_id`, `response_type=code`, `redirect_uri`, `code_challenge`（PKCE），`code_challenge_method=S256`, `state`（可选），`scope`（可选，空格分隔） | [oauth.ts L43–L54](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/auth/provider/oauth.ts#L43) | 已核实 |
| 换取/续期端点 | `POST https://open.feishu.cn/open-apis/authen/v2/oauth/token`，`Content-Type: application/json; charset=utf-8` | [oauth.ts L29, L89](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/auth/provider/oauth.ts#L29) | 已核实 |
| 换取请求体 | `grant_type="authorization_code"`, `client_id`, `client_secret`, `code`, `redirect_uri`, `code_verifier` | [oauth.ts L76–L81](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/auth/provider/oauth.ts#L76) | 已核实 |
| 续期请求体 | `grant_type="refresh_token"`, `client_id`, `client_secret`, `refresh_token`，同一端点 | [oauth.ts L144–L147](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/auth/provider/oauth.ts#L144) | 已核实 |
| v2 成功响应格式 | **无 `data` 外层**，直接平铺：`access_token`（string）、`token_type`、`expires_in`（秒）、`refresh_token`?、`refresh_token_expires_in`?（秒）、`scope`? | [node-sdk access-token.ts L240–L244](https://github.com/larksuite/node-sdk/blob/main/client/access-token.ts#L240) | 已核实 |
| `refresh_token_expires_in` 字段名 | `refresh_token_expires_in`（非 v1 的 `refresh_expires_in`） | [oapi-sdk-python device_flow.py L171](https://github.com/larksuite/oapi-sdk-python/blob/v2_main/lark_oapi/channel/auth/device_flow.py#L171) | 已核实 |
| v2 错误响应格式 | 两种：`{ code: 非零整数, msg: string }` 或 `{ error: string, error_description: string }` | [node-sdk access-token.ts L72–L76](https://github.com/larksuite/node-sdk/blob/main/client/access-token.ts#L72) | 已核实 |
| 续期凭证轮换 | SDK 总是保存续期响应里的新 `refresh_token`，按一次性处理；服务端是否立即吊销旧凭证未在源码中明确 | [lark-openapi-mcp oauth.ts ~L169–L175](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/auth/provider/oauth.ts) | 已核实（轮换行为已核实；服务端吊销未核实） |
| 自建应用跨租户限制 | 只能让本企业成员授权；向企业外用户开放需要商店应用 | [node-sdk README.zh.md L30](https://github.com/larksuite/node-sdk/blob/main/README.zh.md) | 已核实 |
| 业务接口鉴权头 | `Authorization: Bearer <user_access_token>` | [node-sdk client.ts L148](https://github.com/larksuite/node-sdk/blob/main/client/client.ts#L148) | 已核实 |
| 业务接口响应封装 | `{ code: int, msg: string, data: {...} }`；code 0 为成功 | [oapi-sdk-go apiresp.go](https://github.com/larksuite/oapi-sdk-go/blob/v3_main/core/apiresp.go) | 已核实 |
| 建多维表格 | `POST /open-apis/bitable/v1/apps`，body `{ name?, folder_token?, time_zone? }`，响应 `data.app.{ app_token, name, default_table_id, ... }` | [bitable_v1.ts bitableV1AppCreate](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/mcp-tool/tools/en/gen-tools/zod/bitable_v1.ts) | 已核实 |
| 建数据表 | `POST /open-apis/bitable/v1/apps/:app_token/tables`，请求体包装键为 `table`，响应 `data.table_id`；传了 `default_view_name` 时必须同时传 `fields` | [bitable_v1.ts L569](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/mcp-tool/tools/en/gen-tools/zod/bitable_v1.ts) | 已核实 |
| 字段类型整数常量 | 1=文本, 2=数字, 3=单选, 4=多选, 5=日期时间, 7=复选框, 15=超链接 | [oapi-sdk-go model.go L44–L63](https://github.com/larksuite/oapi-sdk-go/blob/v3_main/service/bitable/v1/model.go) | 已核实 |
| 写入字段格式 | 文本(1)：`string`；单选(3)：`string`（未知选项自动创建）；多选(4)：`string[]`；日期时间(5)：毫秒时间戳 `number` | [bitable_v1.ts](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/mcp-tool/tools/en/gen-tools/zod/bitable_v1.ts) | 已核实 |
| 新增记录 | `POST /open-apis/bitable/v1/apps/:app_token/tables/:table_id/records`，支持 `client_token`（uuidv4，幂等） | [bitable_v1.ts L1515, L1535](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/mcp-tool/tools/en/gen-tools/zod/bitable_v1.ts) | 已核实 |
| 搜索记录 | `POST /open-apis/bitable/v1/apps/:app_token/tables/:table_id/records/search`；`filter.conditions[].value` 类型为 `string[]` | [bitable_v1.ts L1657](https://github.com/larksuite/lark-openapi-mcp/blob/main/src/mcp-tool/tools/en/gen-tools/zod/bitable_v1.ts) | 已核实 |
| 读回文本字段 | search/POST 端点读回为 plain `string`；`text_field_as_array` 只在 GET 端点有效 | [node-sdk bitable.ts L2073, L2331](https://github.com/larksuite/node-sdk/blob/main/code-gen/projects/bitable.ts) | 已核实 |
| 日期筛选值格式 | **源码中未找到**（`ExactDate`、`Today` 等字面量只在外部文档里引用）；**不用日期条件筛选**，改为倒序取足够多条后在代码里截断 | 四个仓库全量搜索 `ExactDate` 返回 0 结果 | 未核实（按宽松规则：绕开日期筛选） |
| `offline_access` 是否必须 | CLI 示例首列是 `offline_access`；但源码中未明确断言省略后服务端是否不发 `refresh_token` | [lark-openapi-mcp README L87](https://github.com/larksuite/lark-openapi-mcp/blob/main/README.md) | 未核实（需控制台验证） |
| Bitable 所需 OAuth 权限名 | **源码中未找到**（`bitable:app`、`base:record:create` 等字符串返回 0 结果）；需在开放平台控制台核对 | 四个仓库全量搜索返回 0 结果 | 未核实（需控制台核对） |
| 凭证失效码 99991663/99991671 | 已在 Go SDK 源码里找到（tenant/generic access token invalid） | [oapi-sdk-go constants.go L73, L75](https://github.com/larksuite/oapi-sdk-go/blob/v3_main/core/constants.go) | 已核实 |
| 其余凭证失效码（99991668/99991677/99991679）及续期失败码（20064/20037/20026） | **源码中未找到**；按宽松规则：msg 含 "token" 且含 "invalid"/"expired" 也归入凭证失效 | 四个仓库全量搜索返回 0 结果 | 未核实（按宽松规则） |
| 表不存在错误码（1254003/1254004/1254040/1254041/1254044） | **源码中未找到**；按宽松规则：msg 含 "not exist"/"NotFound" 归入表不存在 | 四个仓库全量搜索返回 0 结果 | 未核实（按宽松规则） |
| 限流错误码 99991400 | **源码中未找到**；按宽松规则：HTTP 429 或 msg 含 "rate limit"/"frequency" 归入限流 | 四个仓库全量搜索返回 0 结果 | 未核实（按宽松规则） |

> **实施提示**：0.2 任务在控制台核对 `offline_access` 是否必须、Bitable 权限名，以及生产环境的凭证有效期；若与上表不符，只改飞书客户端文件（`feishu.client.ts`），不影响其他设计决策。

### 9. 第一阶段适配：回调页不跳转，前台恢复时重拉目录

第一阶段不实现自定义 URL scheme 和 `app_links`（见 `contract.md` 不做清单）。适配方案：

**回调页**：不用 `<meta http-equiv="refresh">` 跳转。页面只有文字（"已连接<服务名>，现在可以回到「我的秘书」App 了。"）和一个带 `mysecretary://plugins/<id>/connected`（或 `connect-failed?reason=…`）地址的"返回我的秘书"按钮——第一阶段 App 不识别这个链接，按钮点了没反应也没关系，文字已经告知用户可以手动切回。错误原因页同理。

**App 端**：在现有的根组件生命周期监听（找已有的 `WidgetsBindingObserver`，没有就在 `MySecretaryApp` 加）里，`AppLifecycleState.resumed` 且已登录时调用 `pluginsProvider.notifier.load()`。这样用户在外部浏览器授权后切回 App，插件目录状态就会更新，不需要 URL scheme。

**断开连接**：第一阶段断开操作在详情页（详情页已有"断开连接"按钮）。"我的"页的"已连接的账号"页（`/settings/plugins/connections`）留到第二阶段实现。

**第二阶段**再补：`app_links`（iOS URL scheme + Android intent-filter）、冷启动和运行中接住 connected/connect-failed 链接，以及"已连接的账号"管理页。

### 10. 国际化决策（i18n）

- **登记表文字**：名字、简介、说明、"数据存在哪"、"它会"、"它碰不到"、能力说明、`serviceName` 都是 `Localized`（`{ zh: string; en: string }`），按 `contract.md` 里的精确文本。
- **飞书里的表名和列名**（"我的秘书笔记"、"标题"、"内容"、"标签"、"记录时间"、"来源"、"聊天"、"插件页"）始终用中文——它们是用户飞书里的数据结构，不随界面语言变化。
- **后端 messages.ts 新键**（`plugin.connect.*` 和 `plugin.feishuNotes.*`）中英文都要，参见 `contract.md`「messages.ts 新键」和「插件登记表」节。占位符用 `{service}`。
- **能力数据标记（changesData）**：`add_note` 为 `true`（写入）；`search_notes`、`recent_notes` 为 `false`（只读）。登记处会校验 `changesData` 必填。
- **回调页文字**：中英文按请求用户的语言（取自 `users` 表的 `language` 字段），见 `contract.md`「`messages.ts` 新键」。
- **工具出错文字**：`plugin.needsConnection`（带 `{service}` 占位符），按对话语言；见 `contract.md`「错误类」节。

## Risks / Trade-offs

- [风险] 飞书接口事实大多未在线核实。→ 缓解：第 0 组任务先核对；飞书相关调用全部集中在一个客户端文件里，测试用假实现，核对结果只改这一个文件。
- [风险] 回调接口公开，可能被人拿随机 `state` 刷。→ 缓解：`state` 是 32 字节随机数；查不到就直接返回失效页，不调用飞书。现在只有 `AuthController` 挂了 `ThrottlerGuard`，回调接口照同样的做法挂上，按 IP 限频。
- [风险] 钥匙和主密钥都在同一套云配置体系里，配置一旦泄露，钥匙就能被解密。→ 缓解：主密钥只在 Secrets Manager 和容器环境里，数据库备份里只有密文。这一版只有一个用户，接受这个风险；开放给更多人之前换成 KMS。
- [风险] 写入超时时不知道飞书到底写没写。→ 缓解：带 `client_token` 去重，不自动重试，提示用户稍后再试。即使飞书已经写入，用户再记一次也只会多一行，不会丢。
- [风险] 用户在飞书里改了列名或删了列，写入会失败。→ 缓解：按"飞书暂时不可用"提示，并在日志里记录具体错误；这一版不做自动修表。
- [取舍] 断开只删本地钥匙，飞书那边的授权仍然有效，直到续期凭证过期。断开确认文案里提示可以到飞书里取消授权。
- [取舍] 白名单是配置项，改它要更新配置并重启。现在只有开发者本人用，可以接受。

## Migration Plan

**第一阶段上线步骤：**

1. 用户在自己的飞书企业里建企业自建应用：
   - 开通 Bitable 权限和 `offline_access`（以 0.2 核对的结果为准）。
   - 在安全设置的重定向地址里加 `https://mysecretary.curryxu.com/api/plugins/oauth/callback`。
   - 发布一个版本，等企业管理员审批通过。
   - 把 `app_id` 和 `app_secret` 交给部署配置。
2. 生成主密钥（`openssl rand -base64 32`），和 `feishu`、`plugins.oauth_redirect_url`、`feishu_notes.allowed_user_ids`（只含开发者自己的用户 ID）一起写进 `deploy/secrets.local.yaml`，执行 `deploy/deploy.sh secrets` 并重启。
3. 合并后端。迁移 `backend/migrations/<日期>-plugin-connections.sql` 建三张表，流水线自动执行。
4. 发布客户端。用开发者本人的账号验证：
   1. 插件列表看到「飞书笔记」
   2. 详情页"同意并连接飞书"，系统浏览器打开授权页
   3. 飞书授权后浏览器显示"已连接飞书，可以回到「我的秘书」了"
   4. 手动切回 App，插件状态自动刷新为已连接
   5. 聊天里"记一下……"，在飞书里看到这一行
   6. 断开，重新连接，仍写入原来的表

**第二阶段再做：** URL scheme 配置、"已连接的账号"页、插件页搜索框、隐私政策更新、真机全流程验收。

回滚：后端回滚后，新表留着不影响旧代码；客户端回滚后看不到连接入口。主密钥不要删，否则已经保存的钥匙解不开，只能让用户重新连接。

## 与旧文档不一致的地方

- `add-plugin-framework` 的详情页规格写的是"未安装时底部按钮为'安装'"。需要连接账号的插件改为"同意并连接<服务名>"，写在本变更的 `plugin/account-link` 里。两条规格归档后要一起看。
- `docs/architecture.md` 写着"默认全部接口要登录，只有登录注册、协议文本、健康检查、支付宝通知用 `@Public()` 豁免"，这里多了一个插件授权回调（`@Public()`）。`openspec/config.yaml` 的项目背景也有同样的话，属于工作流配置，归档前单独征得用户同意后再改。
- 旧 §8 里把授权页误记为 `https://accounts.feishu.cn/open-apis/authen/v1/authorize`；已按 `facts.md` 核实更正为 `https://open.feishu.cn/open-apis/authen/v1/authorize`，`accounts.feishu.cn` 只用于 ClientAssertion 路径。
- 前端 URL scheme（`ios/Runner/Info.plist` 加 `CFBundleURLTypes`，`AndroidManifest.xml` 加 intent-filter）推迟到第二阶段；`frontend/SETUP.md` 写明 scheme 名字和真机测试方法的任务也移到第二阶段。
- 归档顺序：`add-profile-names` → `add-plugin-framework` → 本变更（三者都修改了 `user/profile-settings` 的「账户注销」）。
