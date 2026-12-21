## Context

动机和范围见 `proposal.md`，要求见 `specs/`。本设计建立在 `add-plugin-framework` 的 `design.md` 之上（插件方接口、运行时检查、能力变工具、卡片随消息保存），这里只写新增的部分。

现状和约束：

- 后端：
  - 全局 `JwtAuthGuard`，`@Public()` 豁免。ALB 只有一个目标组，新开公开接口只改控制器。
  - 有公网出站能力，可以直接调用 `open.feishu.cn`。
  - 没有 KMS，也没有字段级加密工具；配置整体是一份 YAML，存在 Secrets Manager 里。
  - 发版时会短暂有两个任务同时运行。
- 前端：已有 `url_launcher`（框架变更里加的），没有 `app_links`。`Info.plist` 没有 `CFBundleURLTypes`，`AndroidManifest.xml` 没有 `BROWSABLE` 的 intent-filter。
- 飞书开放平台的文档站（`open.feishu.cn`，以及国际站 `open.larksuite.com`）在调研环境里都被公司网络拦截。下面的接口细节来自官方 SDK 示例仓库和已有知识，核实情况见「飞书接口事实与核实状态」，实施的第一步就是逐条核对。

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

插件方的登记表增加可选的 `account` 段，用来声明服务名，并提供一个连接器：

```
interface AccountConnector {
  serviceName: string                                       // "飞书"
  authorizeUrl(p: { state, codeChallenge, redirectUri }): string
  exchangeCode(p: { code, codeVerifier, redirectUri }): Promise<TokenSet>
  refresh(refreshToken: string): Promise<TokenSet>          // 失败时抛 ReauthRequired
  onConnected(ctx, access: AccessHandle): Promise<void>     // 首次准备（建表）；失败则整个连接作废
}
TokenSet = { accessToken, refreshToken, accessExpiresAt, refreshExpiresAt?, scopes? }
```

框架里新增 `PluginConnectionService`，负责：

- 发起授权、处理回调、加密保存、续期、断开。
- 把"取一个能用的访问凭证"包成 `AccessHandle` 交给插件方，插件方拿不到续期凭证。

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

### 5. 回调页：自动跳回 App，同时给按钮

回调接口返回一个很小的 HTML：

- 带 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`。
- 用 `<meta http-equiv="refresh">` 跳到 `mysecretary://plugins/<id>/connected`，或 `.../connect-failed?reason=<编码后的原因>`。
- 页面上有一个同地址的"返回我的秘书"按钮。

URL 里不带任何凭证。原因只给几种固定的中文短句："你在飞书里取消了授权"、"飞书暂时连不上，请稍后再试"、"在飞书里建笔记表失败，请稍后重试"、"链接已失效，请回到 App 重新连接"。

- **原因**：Android 上外部浏览器打开自定义 scheme，有时需要用户手势才放行；有按钮兜底，就不会卡在浏览器里。
- **放弃回调直接 302 到自定义 scheme**：浏览器不放行时，用户只看到一片空白。

### 6. 客户端：`app_links` 接跳回链接，连接入口只在详情页

- 新增 `app_links`。
  - iOS：`Info.plist` 加 `CFBundleURLTypes`，scheme 为 `mysecretary`。
  - Android：`MainActivity` 加 `VIEW` + `BROWSABLE` + `DEFAULT` 的 intent-filter，`scheme="mysecretary" host="plugins"`。
- 启动时用 `getInitialLink`，运行中监听 `uriLinkStream`。收到链接后：
  - 已登录：刷新 `pluginsProvider`，`go('/plugin/<id>')`，提示"已连接飞书"。
  - 未登录：交给现有的登录重定向处理，登录后不再补跳，以免绕过登录检查。
- 详情页（框架里的 `/plugins/:id`）对 `needsAccount` 的插件，把"安装"换成"同意并连接<服务名>"，流程是：
  1. 没装就先调用安装接口。
  2. 调用 `POST /api/plugins/:id/connection/start` 拿到授权地址。
  3. 用 `url_launcher` 的 `externalApplication` 打开。
- 插件页里的"连接飞书"按钮是 `app:open_detail` 动作，回到详情页走同一条路，保证单独同意只有一个入口。
- 抽屉、列表、详情页读 `connection` 字段显示状态。"我的"页的插件分区增加"已连接的账号"（`/settings/plugins/connections`）。

### 7. 飞书笔记：多维表格的读写

- 首次连接（`onConnected`）时：
  1. 在用户的"我的空间"根目录建一个多维表格，名字是「我的秘书笔记」。
  2. 在里面建一张数据表，五列：标题（文本）、内容（多行文本）、标签（多选）、记录时间（日期）、来源（单选：聊天、插件页）。
  3. 删除自带的默认数据表；删不掉也不影响。
  4. 把 `app_token`、`table_id` 和表格链接存进 `plugin_feishu_notes_targets`，以 `user_id` 为主键。
- 记一条：新增一行，带上 `client_token`（每次调用新生成的 UUID，飞书按它去重），这样超时后不确定是否写入时也不会重复。不自动重试。
- 搜笔记：调用记录搜索接口，条件是"标题包含关键词，或内容包含关键词"，按记录时间倒序，每页 10 条。
- 最近的笔记：同一个搜索接口，条件是记录时间不早于 N 天前，按记录时间倒序，最多 20 条（插件页用 30 条）。
- 页面分组：按用户时区把记录时间换成日期，用分组标题加卡片列表表示。卡片的"在飞书打开"链接用表格链接。
- 表不存在：飞书返回"表格或数据表不存在"一类错误码时，写入路径重新走一遍建表、写入，并在结果里说明；列表和搜索只提示，不建表。
- 错误映射：
  - 超时（每次调用 10 秒）、限流、5xx → "飞书暂时不可用，请稍后再试"。
  - 凭证失效 → 走续期，续不上就 `needs_reauth` → "飞书连接已失效，请重新连接"。
  - 错误原文只记日志，日志里去掉请求头。
- 白名单：配置 `feishu_notes.allowed_user_ids`，作为登记表上"对当前用户可用"的判断函数。配置为空时，这个插件对谁都不可用。

### 8. 飞书接口事实与核实状态

| 事实 | 内容 | 状态 |
|------|------|------|
| 自建应用的可用范围 | 企业自建应用只能让本企业成员授权；要给企业外用户（含个人版）用，需要商店应用并过审核 | 未核实（文档站被拦） |
| 授权页 | `https://accounts.feishu.cn/open-apis/authen/v1/authorize`，参数 `client_id`、`redirect_uri`、`scope`、`state`、`code_challenge`、`code_challenge_method=S256`（旧地址 `open.feishu.cn/open-apis/authen/v1/authorize?app_id=...`） | 部分核实（来自官方 SDK 与 MCP 示例） |
| 换取与续期 | `POST https://open.feishu.cn/open-apis/authen/v2/oauth/token`，`grant_type` 为 `authorization_code` 或 `refresh_token`，带 `client_id`、`client_secret`，换取时带 `code_verifier` | 未核实 |
| 有效期 | 访问凭证约 2 小时，续期凭证约 30 天、用一次即作废；拿续期凭证可能需要申请 `offline_access` | 未核实 |
| 重定向白名单 | `redirect_uri` 必须登记在应用的安全设置里 | 已核实 |
| 多维表格接口 | 建表格 `POST /open-apis/bitable/v1/apps`；建数据表 `POST /apps/{app_token}/tables`；新增记录 `POST /apps/{app_token}/tables/{table_id}/records`（支持 `client_token`）；搜索记录 `POST .../records/search`（filter + sort） | 未核实 |
| 权限 | `bitable:app`，以及 `offline_access` | 未核实 |
| 错误码 | 凭证过期、凭证无效、限流、表格不存在各自的错误码 | 未核实 |

实施时 tasks 的第 0 组逐条在飞书开放平台控制台和文档里核对，把结果写回这张表。不一致的地方只影响飞书客户端（`feishu.client.ts`）和配置，不影响规格和其余做法。

## Risks / Trade-offs

- [风险] 飞书接口事实大多未在线核实。→ 缓解：第 0 组任务先核对；飞书相关调用全部集中在一个客户端文件里，测试用假实现，核对结果只改这一个文件。
- [风险] 回调接口公开，可能被人拿随机 `state` 刷。→ 缓解：`state` 是 32 字节随机数；查不到就直接返回失效页，不调用飞书。现在只有 `AuthController` 挂了 `ThrottlerGuard`，回调接口照同样的做法挂上，按 IP 限频。
- [风险] 钥匙和主密钥都在同一套云配置体系里，配置一旦泄露，钥匙就能被解密。→ 缓解：主密钥只在 Secrets Manager 和容器环境里，数据库备份里只有密文。这一版只有一个用户，接受这个风险；开放给更多人之前换成 KMS。
- [风险] 写入超时时不知道飞书到底写没写。→ 缓解：带 `client_token` 去重，不自动重试，提示用户稍后再试。即使飞书已经写入，用户再记一次也只会多一行，不会丢。
- [风险] 用户在飞书里改了列名或删了列，写入会失败。→ 缓解：按"飞书暂时不可用"提示，并在日志里记录具体错误；这一版不做自动修表。
- [取舍] 断开只删本地钥匙，飞书那边的授权仍然有效，直到续期凭证过期。断开确认文案里提示可以到飞书里取消授权。
- [取舍] 白名单是配置项，改它要更新配置并重启。现在只有开发者本人用，可以接受。

## Migration Plan

1. 用户在自己的飞书企业里建企业自建应用：
   - 开通 `bitable:app` 和 `offline_access`（以第 0 组核对的结果为准）。
   - 在安全设置的重定向地址里加 `https://mysecretary.curryxu.com/api/plugins/oauth/callback`。
   - 发布一个版本，等企业管理员审批通过。
   - 把 `app_id` 和 `app_secret` 交给部署配置。
2. 生成主密钥（`openssl rand -base64 32`），和 `feishu`、`plugins.oauth_redirect_url`、`feishu_notes.allowed_user_ids` 一起写进 `deploy/secrets.local.yaml`，执行 `deploy/deploy.sh secrets` 并重启。
3. 合并后端。迁移 `backend/migrations/<日期>-plugin-connections.sql` 建三张表，流水线自动执行。
4. 发布客户端（含 URL scheme 配置）。用开发者本人的账号走一遍：
   1. 同意并连接
   2. 飞书授权
   3. 跳回 App
   4. 记一条
   5. 搜到它
   6. 在飞书里看到这一行
   7. 断开
   8. 重新连接，仍写入原来的表

回滚：后端回滚后，新表留着不影响旧代码；客户端回滚后看不到连接入口。主密钥不要删，否则已经保存的钥匙解不开，只能让用户重新连接。

## 与旧文档不一致的地方

- `add-plugin-framework` 的详情页规格写的是"未安装时底部按钮为'安装'"。需要连接账号的插件改为"同意并连接<服务名>"，写在本变更的 `plugin/account-link` 里。两条规格归档后要一起看。
- `docs/architecture.md` 写着"默认全部接口要登录，只有登录注册、协议文本、健康检查、支付宝通知用 `@Public()` 豁免"，这里多了一个插件授权回调。`openspec/config.yaml` 的项目背景也有同样的话，属于工作流配置，归档前单独征得用户同意后再改。
- 前端 `Info.plist` 和 `AndroidManifest.xml` 第一次出现自定义 URL scheme；`frontend/SETUP.md` 要写明 scheme 名字，以及在真机上怎么测试跳回。
