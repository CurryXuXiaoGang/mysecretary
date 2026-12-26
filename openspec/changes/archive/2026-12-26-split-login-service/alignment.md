# 秘书与登录服务的接口约定

以登录模块合成的《curryxu.com 登录接口约定》2026-12-25 第 3 版为准（A14、A18 仍按登录模块第一次答复），**主人 2026-12-25 已批准**。约定全文在 curryxu 仓库 `docs/contracts/login.md`，以它为准、秘书这边只读，由 curryxu 仓库维护：要改先在 curryxu 的变更里改，再通知秘书和博客，本文件跟着同步。主人已定：登录服务和新主页放现有的 curryxu 仓库（博客先从那里搬走），不新建仓库。

| 编号 | 条目 | 约定 |
|---|---|---|
| A1 | 登录接口地址 | 接口都在 `https://curryxu.com/api/` 下，由 CloudFront 转到共用 ALB 上的登录服务：`auth/{email/send-code,register,login,password/reset,refresh,logout,account/delete,jwks.json}`，协议接口见 A20；`auth/session`、`auth/terms/agree` 只给 curryxu.com 页面，秘书不用。成功一律按 2xx 判断，不写死具体数字 |
| A2 | 访问令牌 | RS256，头带 `kid`，有效期 15 分钟；声明 `iss=https://curryxu.com`、`aud=curryxu`、`sub`（用户编号，字符串）、`iat`、`exp`、`nickname`（没有昵称的账号不带）。校验方只接受 RS256，查 `iss`、`aud`、`exp`，时间误差最多 30 秒。只用来识别用户，不能用来注销账号 |
| A3 | 刷新令牌 | 不透明随机串，库里只存摘要；30 天，每次续期重新计算。续期**不换**令牌，多标签页、多站同时续期不出错。App 仍要保存每次返回的 `refreshToken`，不假定它不变 |
| A4 | Cookie | `cx_access`：`Domain=curryxu.com; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=900`。`cx_refresh`：不写 `Domain`，`Path=/api/auth; HttpOnly; Secure; SameSite=Strict; Max-Age=34560000`，只在 curryxu.com 页面登录或注册时发，续期不重发，真正有效期由服务端按 30 天算。会话失效时两个都清 |
| A5 | App 和网页的区分 | App 请求带 `X-Client: app`：令牌只走请求体和 JSON，不读不发 Cookie。网页不带这个头：令牌只走 Cookie，JSON 里没有令牌。网页续期成功只返回 `success` 并发新的 `cx_access`；退出清两个 Cookie，令牌无效也算成功 |
| A6 | App 响应体 | 只对 `X-Client: app` 返回 `{accessToken, refreshToken}`；没有 `isNew`（秘书用 `needsOnboarding`） |
| A7 | 公钥地址 | `https://curryxu.com/api/auth/jwks.json`，按 `kid` 缓存，没见过的 `kid` 再取一次并限频；换钥时新旧公钥同时提供至少 15 分钟 |
| A8 | 登录跳转和 401 | `<登录服务地址>/login?next=<完整网址>`；`next` 的协议、域名和端口必须和三个站的地址之一完全一致、不带用户名，其他一律忽略、登录后回主页；注册、找回密码页也在登录服务。网页续期成功、重发后仍 401 时显示错误，不再跳登录页。秘书只在重新登录能解决时返回 401；取不到公钥返回 503；不允许的操作返回 403 |
| A9 | 注销入口 | `POST https://curryxu.com/api/auth/account/delete`，用刷新令牌认证（秘书网页直接跨域带凭证调，靠 `cx_refresh`；App 传 `refreshToken`），访问令牌不能注销。登录服务在一个事务里删账号、会话和验证码、记下通知后返回成功。二次确认由调用页面做 |
| A10 | 注销通知 | `POST <秘书地址>/api/internal/account-events`，`Authorization: Bearer <登录服务签名令牌>`，请求体为空。事件令牌和访问令牌一样用 RS256、头带 `kid`、公钥在同一个 JWKS；声明 `iss`=登录服务地址、`aud=mysecretary-events`、`sub`=用户编号、`jti`=事件编号、`type=account.deleted`，5 分钟过期。该接口拒绝 `aud=curryxu`，普通接口拒绝 `aud=mysecretary-events`。非 2xx 一直重试，每次重签、`jti` 不变，秘书要能处理重复通知 |
| A11 | 撤销时效 | 续期返回 401：过期、已退出、重置过密码、被封禁、已注销，网页还包括没同意新版协议。改密、封禁最多 15 分钟后在秘书生效；注销靠通知立即生效 |
| A12 | 用户搬迁 | 只搬有邮箱、未注销、非测试的账户，列同名（表结构见下）。新账号编号从 10001 开始，不接秘书的序列；搬前确认秘书最大编号小于 10001；测试账户用 0。登录库已有同邮箱时脚本停下报错，不跳过不覆盖。`legal_documents` 不搬。密码摘要格式 `scrypt$N$r$p$salt$hash` 照用 |
| A13 | 数据归属 | 登录库：邮箱、密码摘要、改密时间、失败次数、锁定、账号状态、验证码、昵称（令牌 `nickname` 从这里取）、协议同意记录。协议文案在登录服务代码里，不入库。秘书库：昵称（首次建资料时取令牌里的，之后各管各的）、秘书名字、头像、时区、语言、作息、习惯。封禁只在登录服务做，秘书的 `status` 只记已注销。列用户邮箱的工具以后由登录服务提供 |
| A14 | 共用资源 | 登录服务和博客用栈参数接收共享资源的值，不用 `ImportValue`。切换期间资源留在 `mysecretary-base`；**主人已定：切换后 ALB、ECS 集群、数据库归 curryxu.com 管** |
| A15 | 邮件和限流 | 验证码邮件、按 IP 限流、5 次锁定全部由登录服务做。按 IP 限流返回 429，提示「请求太频繁，请稍后再试」，带 `retryAfterSeconds`。全站每 24 小时最多 200 封验证码邮件（主人已定 200 封，数量在登录服务可配置），超出返回 503，提示和发信失败一样 |
| A16 | 上线顺序 | ① 登录服务和主页先上线，不影响现在的秘书和博客；② 博客单独切换（只删不接，见 A17）；③ 切换窗口：先确认前两步都已上线并检查过，再搬账号、合并秘书 PR、装新 App |
| A17 | 博客现有依赖 | 博客删掉登录、注册、找回密码、账号和协议页面、会话 Cookie、调用秘书 `/auth`、`/users/me`、`/legal` 的代码和服务密钥，链接改到 curryxu.com，这次不接登录服务，之后不再调用秘书任何接口（博客方案 `update-login-to-curryxu-com`，在秘书切换之前上线）。秘书切换时删掉给博客用的服务密钥和访客 IP 通道 |
| A18 | 建库和账号 | 分两步，线上跑之前都要先问主人。第一步早跑：建 `curryxu`、`blog` 两库和账号，不碰秘书库；`curryxu` 库所有者设为 `curryxu_app`、`blog` 库所有者设为 `blog_app`（PostgreSQL 15 起普通账号默认不能在 `public` 建表，登录服务要自己建表），指定所有者之前主账号 `app`（不是超级用户）要先 `GRANT curryxu_app TO app`、`GRANT blog_app TO app`。第二步在切换窗口改秘书表属主；主账号 `app` 不是超级用户，要先 `GRANT mysecretary_app TO app`，授权保留到任务 7.5（否则回退旧镜像时 `app` 读写不了表）。本地用只有 `CREATEDB`、`CREATEROLE` 的账号测。`curryxu/db`、`blog/db` 密钥在秘书基础栈里 |
| A19 | 协议归属和文案 | 归 curryxu.com，三站共用。登录模块接手起草。插件数据按 `add-plugin-framework` 的要求写，并补飞书笔记和自建插件的披露；`add-feishu-notes-plugin` 的任务 5.4（披露飞书、升协议版本）改由登录模块做，秘书仓库不再做。直接从 mysecretary `main` 读四份 HTML 和 `legal/consent` 规格；起草后先请秘书核对秘书部分，再给主人审。注意：`main` 的主规格还缺插件数据的披露要求，它在未归档的 `openspec/changes/add-plugin-framework/specs/legal/consent/spec.md` 里，要一起读 |
| A20 | 协议接口 | `GET https://curryxu.com/api/legal/{terms,privacy,version}`、`POST .../api/legal/agree`，形状同秘书现有接口。按 `Accept-Language` 返回中英文，默认中文。注册的 `termsVersion` 必填，不是当前版本返回 400。`agree` 认访问令牌，只给 App 用；网页确认在登录页里完成 |
| A21 | 版本更新后的重新确认 | 网页：续期时还没同意新版返回 401，秘书网页照常跳登录页，确认后跳回、不用重输密码。App：续期不因此被拒，由 App 的重新确认页处理。切换后首次使用要求重新同意一次 |
| A22 | 来源校验和跨域 | 登录服务的网页写请求必须带 `Origin`，不在名单返回 403：`refresh`、`logout` 三站都可以，`account/delete` 只有 curryxu.com 和秘书网页。CORS 只对这两类开放，带凭证；允许的请求头只有 `Content-Type`，不放行 `X-Client`。所以秘书网页调登录服务不能带 `X-Test-Account`、`Authorization` 等自定义头（`Accept-Language: zh/en` 属于浏览器默认放行的头，可以带） |
| A23 | 错误和语言 | 错误格式 `{statusCode, message, retryAfterSeconds}`，最后一项只在 429 时有；`message` 按 `Accept-Language` 返回中英文，默认中文。验证码、锁定、限流、密码和昵称规则与秘书现在一样 |
| A24 | 地址配置和本机联调 | 只改配置里的地址，不另设开发模式开关。秘书配两项：自己的地址（校验 `Origin` 用）、登录服务的地址（默认 `https://curryxu.com`）；`iss`、公钥、登录页和续期地址都从登录服务地址得出。本机 Cookie 不写 `Domain`、不带 `Secure`（登录服务做），三个本机地址靠同为 `localhost` 共用登录状态，不要混用 `127.0.0.1`。建议地址：主页和登录页 `http://localhost:5174`（`/api` 转 4000 端口）、登录服务「自己的地址」就是主页地址 `http://localhost:5174`，秘书取公钥、网页续期都经过主页开发服务器，所以要先启动主页；秘书本机配置里登录服务地址写它。秘书网页 `http://localhost:5173`（`/api` 转后端 3000 端口）、博客 `http://localhost:3001` |
| A25 | CloudFront 和限流 | CloudFront 不缓存 `/api/*`，请求头、Cookie、查询参数全部转给登录服务；按 IP 限流取 `X-Forwarded-For` 从右往左第二个地址；绕过 CloudFront 直接访问登录服务的请求一律拒绝。都由登录服务和它的部署做，秘书不改；公钥由秘书自己缓存 |

## 登录库 `curryxu.users`

库和账号（`curryxu_app`、密钥 `curryxu/db`）由秘书仓库脚本建，**表由登录服务自己建**；搬账号脚本也在秘书仓库，只写这张表，所以要在登录服务上线建表之后才能跑。

```sql
CREATE TABLE users (
  id bigint GENERATED BY DEFAULT AS IDENTITY (START WITH 10001) PRIMARY KEY,
  email varchar(254) NOT NULL UNIQUE,          -- 去首尾空格并转小写
  password_hash varchar(255) NOT NULL,
  password_updated_at timestamptz,
  nickname varchar(64),
  status smallint NOT NULL DEFAULT 1,          -- 1 正常，3 已封禁；注销时整行删除
  failed_login_count smallint NOT NULL DEFAULT 0,
  locked_until timestamptz,
  terms_version varchar(20),
  terms_agreed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
```
