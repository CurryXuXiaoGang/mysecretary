## Context

秘书现在自己发 HS256 令牌（`auth/`），全局守卫和语音握手每次查 `users` 表；`users` 同时放身份字段和秘书设置，6 个实体对它有关联，另有十几张表只存 `user_id`。一个库、主账号直连。博客已经在共用 ALB 和集群，现在调秘书的账号接口（切换前会全部删掉，见 A17）。流水线在合并后先自动执行新迁移再发布。接口约定是登录模块第 3 版（主人已批准，摘要见 `alignment.md`）。登录服务和新主页放现有的 curryxu 仓库（博客先从那里搬走）。

## Goals / Non-Goals

**Goals：** 秘书只校验、不签发；秘书库里没有任何凭证和邮箱；三库互相访问不到；切换可回退。

**Non-Goals：** 登录服务、主页、博客的实现；兼容旧 APK 和旧令牌；改业务表结构。

## Decisions

### D1 `users` 表保留表名，瘦身成秘书资料表
建议这样做。删掉 `email`、`password_hash`、`password_updated_at`、`failed_login_count`、`locked_until`、`wechat_*`、`terms_version`、`terms_agreed_at`；保留昵称、秘书名字、头像、时区、语言、作息、习惯、`status`（只记已注销）、`is_test`，新增 `onboarded_at`。编号不再自增，取令牌的 `sub`。
- 放弃「只存 `user_id`」：秘书名字、作息这些设置总得有地方放，另建设置表等于换个名字重做一遍。
- 放弃改名 `user_settings`：外键、原生 SQL、清除清单都要改，没有任何行为收益。

### D2 令牌校验收成一处
新建一个校验器：按 `kid` 从缓存的 JWKS 取公钥（Node 自带 `crypto` 就能把 JWK 转公钥），固定 `algorithms: ['RS256']`，查 `iss`、`aud`、`exp`，时间误差容忍 30 秒。公钥地址和签发方都从配置里的登录服务地址得出（D11）。调用方指定受众：守卫和语音只认 `curryxu`，事件接口只认 `mysecretary-events`。取不到公钥要抛 503，不能像现在的守卫那样把一切异常都变成 401。守卫和语音握手都用它；删掉 passport 和 `JwtStrategy`。不加依赖。选 RS256 而不是 EdDSA：现用的 JWT 库不支持 EdDSA。

### D3 资料按需创建
守卫查不到资料时，在事务里 `INSERT ... ON CONFLICT DO NOTHING` 再赠点。注销通知对没有资料的编号插一行 `status=2` 的占位资料，不另建表；清除按 `sub` 做，本身可重复，所以 `jti` 幂等不需要存 `jti`。放弃「注册时登录服务回调秘书」：多一条会失败的通道，而且只用博客的人不需要秘书资料。

### D4 Cookie 和 Bearer
有 `Authorization` 头就只看它。Cookie 写请求比对 `Origin`。比对 `Origin` 而不是发 CSRF 令牌：秘书网页同源调用，一条规则就够；`SameSite=Lax` 挡不住兄弟子域，所以不能只靠它。去掉 `enableCors`（App 不受 CORS 限制，网页同源）。网页调登录服务用 `credentials: 'include'`，只带 `Content-Type` 和 `Accept-Language`（对方 CORS 只放行 `Content-Type`），所以要和调秘书的请求分开封装，不能复用带测试账户头的那一个。CSP 的 `connect-src` 加登录服务地址，HTTPS 响应加 `Strict-Transport-Security`。

### D5 测试账户改用请求头
它没有邮箱，登录服务里不该有它。用本人令牌加 `X-Test-Account: 1`，服务端每次核对名单。放弃让登录服务为它发令牌：秘书自用的功能不该进登录服务。编号固定为 `0`；现有测试账户的那一行停用保留（它名下可能有订单记录，删不掉外键）、个人数据由每天 04:00 的补扫清掉，下次切换时重建（数据本来每天清空，飞书连接要重新授权一次）。

### D6 `db-init.js` 先修（单独先合并）
现在用「有没有 `users` 表」决定要不要按实体建表。改为：当前库名是 `mysecretary` 且 `public` 下没有任何表才建。

### D7 一实例三库，分两步建
`mysecretary/db` 仍是主账号 `app` 的密钥。秘书新应用账号 `mysecretary_app` 的密钥放 `mysecretary/app-db`，`curryxu/db`、`blog/db` 同在基础栈。CloudFormation 建不了库，用一次性任务脚本（`deploy/db-split.sh`），它跑在单独的任务定义 `cfn/db-admin.yaml` 上：只有它能读主账号和三个应用账号的密钥，常驻服务没有这些权限。分两步，线上执行前都先问主人：
1. 早跑：建账号 `curryxu_app`、`blog_app`，`GRANT` 两者给 `app`（`app` 不是超级用户，不授权指定不了所有者），建 `curryxu`、`blog` 库并分别以它们为所有者（PostgreSQL 15 起普通账号默认不能在 `public` 建表，登录服务要自己建表），收回这两库的 PUBLIC 连接权，不碰秘书库。
2. 切换窗口：建 `mysecretary_app`，`GRANT mysecretary_app TO app`（`app` 不是超级用户，不授权改不了属主），改秘书表属主，收回秘书库的 PUBLIC 连接权。授权保留到任务 7.5，回退旧镜像时 `app` 靠它读写表。

登录服务和博客用栈参数接收共享资源的值，不用 `ImportValue`；它们各自给数据库安全组加入站规则。共享资源切换期间留在 `mysecretary-base`；主人已定切换后 ALB、ECS 集群、数据库归 curryxu.com 管，迁移办法在切换稳定后单独做（任务 7.6），本变更不改它们的归属。

### D8 删字段分两个 PR
合并即自动执行迁移。第一个 PR 只加 `onboarded_at` 并回填，代码停止读身份字段；确认账号已搬到登录库、线上正常后，第二个 PR 才删字段、删 `auth_verification_codes` 和 `legal_documents`、去掉编号默认值。在那之前回退镜像就能回到旧系统。

### D9 搬用户
一次性任务脚本开两个连接（跨库不能直接查）。表由登录服务建，所以要等它上线之后跑；写登录库用 `curryxu_app`，只给这个一次性任务临时读 `curryxu/db` 密钥的权限，任务 7.5 收回，常驻服务任务不给。脚本只搬有邮箱、未注销、非测试的账户，写进 `alignment.md` 的 `users` 表，列同名、编号原样。写入放一个事务。开始前检查：秘书最大编号小于 10001、要搬的账户都有密码摘要、登录库没有同邮箱；任一不满足就停下报错，不跳过不覆盖。因此成功后再跑一次会报错停下、不改数据。新账号从 10001 起，不用接序列。跑完打印两边行数核对。

### D10 协议整体交给登录服务
主人已定。删掉 `legal` 模块（含启动时灌协议文本）。文案写在登录服务代码里，登录模块直接从 `main` 读四份 HTML 和 `legal/consent` 规格起草，秘书核对秘书部分后交主人审，所以**他们读完起草之前不能合删除的 PR**。插件数据按 `add-plugin-framework` 写，并补飞书笔记和自建插件披露；`add-feishu-notes-plugin` 任务 5.4 改由登录模块做。`legal_documents` 不搬，两个同意字段随账号搬走。App 保留协议页和重新确认页，只换接口地址（A20、A21）；秘书网页删掉协议页。放弃让秘书继续转发协议接口：秘书要多留一条依赖登录库内容的通道，和解耦目标相反。

### D11 两个地址走配置
后端配置加 `app.public_url`（秘书自己的地址，必填）和 `auth.login_url`（默认 `https://curryxu.com`）。校验 `Origin`、`iss`、JWKS 地址和 CSP 的 `connect-src` 都用它们。网页是静态产物，登录服务地址在构建时写入（`VITE_LOGIN_URL`，默认线上地址）；App 用现有的 `--dart-define`。本机联调只改这几个地址，不加开发模式开关；本机登录服务地址写主页的 `http://localhost:5174`，取公钥和续期都经过主页开发服务器，要先启动主页。

### D12 实现时补充的几处
- 引导页保存时带 `onboardingCompleted`，服务端据此记 `onboarded_at`。不能靠「保存过设置」判断：登录后的时区同步也走同一个接口。
- 切换期间旧的身份列还在库里，注销时一并清空；删列的迁移合并时把那段代码一起删掉。
- App 升级后发现本机还留着旧版另存的「我的」令牌时整套丢掉、重新登录：那时当前令牌可能是测试账户的。

## 影响范围

```mermaid
flowchart LR
  App["Flutter App"]:::chg
  Web["web/ 网页"]:::chg
  Login["登录服务"]:::same
  subgraph API["NestJS 后端"]
    Auth["auth"]:::del
    Email["email"]:::del
    Legal["legal"]:::del
    Guard["common 守卫与令牌校验"]:::chg
    Events["账号事件接口"]:::add
    Users["users"]:::chg
    Test["test-account"]:::chg
    Voice["voice"]:::chg
  end
  DB[("mysecretary 库")]:::chg
  LoginDB[("curryxu 库")]:::add
  SES["AWS SES"]:::same
  Deploy["deploy/"]:::chg
  App --> Login
  Web --> Login
  App --> Guard
  Web --> Guard
  Login -- "注销通知" --> Events
  Events --> Users
  Guard --> Users
  Voice --> Guard
  Test --> Users
  Users --> DB
  Login --> LoginDB
  Auth -.-> Email
  Email -.-> SES
  Deploy --> DB
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef del fill:#FECACA,stroke:#DC2626,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

```mermaid
sequenceDiagram
  participant B as 浏览器
  participant L as curryxu.com
  participant S as 秘书后端
  B->>S: GET /api/users/me（带 Cookie）
  S-->>B: 401
  rect rgba(250, 204, 21, 0.3)
  B->>L: POST /api/auth/refresh（带凭证）
  alt 续期成功（重发后仍 401 就显示错误）
    L-->>B: success 和新 cx_access
    B->>S: 重发原请求
    S->>S: 公钥校验，没有资料就建并赠点
    S-->>B: 200
  else 401
    B->>L: 跳 /login?next=原网址
  end
  end
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| App | 账号和协议请求改发登录服务；测试账户改用请求头 | 5.x |
| web/ | 删账号和协议页面，跳转登录，改用 Cookie | 4.x |
| auth、email、legal | 删除 | 3.5、3.7 |
| 守卫与令牌校验、voice | 公钥校验、Cookie、来源校验 | 3.1、3.2 |
| 账号事件接口 | 接收注销通知 | 3.4 |
| users、test-account | 资料按需建、请求头进测试账户 | 3.3、3.6 |
| mysecretary 库、curryxu 库 | 分库分账号、搬用户、删身份字段 | 2.x、7.x |
| deploy/ | 初始化条件、密钥、权限、脚本 | 1.x、6.x |

## 界面

App 页面外观不变。网页只有删页面，没有新页面或布局改动，不做 HTML 原型。

<table><tr><th>改前</th><th>改后</th></tr><tr><td><pre>
未登录打开 /
  |
  v
+------------------
| 本站 /login
| 邮箱 / 密码 / 登录
| 注册 / 忘记密码
| 本站协议页
</pre></td><td><pre>
未登录打开 /
  |
  v
[1 跳 curryxu.com/login]
[2 登录页和注册、忘记密码页删除]
[3 协议页、确认页删除]
</pre></td></tr></table>

1 修改：跳到外部登录页。2 删除：`web/src/pages/Auth.tsx` 对应的三个页面。3 删除：`web/src/pages/Legal.tsx`，协议链接改指 curryxu.com。

## 与旧文档不一致

- `arch.md` 决策「网页的令牌存在 `localStorage`」作废，改为 HttpOnly Cookie。
- 2026-12-25 归档的 `add-web-app-core` D3 放弃过 Cookie，理由是要改接口和防跨站；这次跨子域共享登录必须用它。

## Risks / Trade-offs

- 秘书的功能变了（新接收方、新数据）要改协议时，得到 curryxu 仓库改 → 在 `openspec/arch.md` 里写明这条。
- 访问 Cookie 发给所有子域，任一子域服务被攻破就能拿到能访问秘书的令牌 → 只放 15 分钟的访问令牌，刷新 Cookie 只给 `curryxu.com` 本域。
- 改密、封禁最长 15 分钟后才生效 → 只有主人一个用户，接受。
- 秘书和登录库各存一份昵称，改一边不影响另一边 → 接受。
- 登录服务先单独上线，主人若抢先用自己的邮箱在那里注册，搬账号脚本会停下 → 切换前不要注册。
- 共享资源留在 `mysecretary-base`，拆秘书的栈会带走三站的资源 → 切换完成前不要运行 `teardown.sh`。
- 登录服务宕机时无法登录和续期 → 秘书缓存公钥，已登录的请求在令牌有效期内照常。
- 秘书 PR 合并即切换，登录服务没就绪就全站登不上 → 任务 7 规定顺序，PR 到切换时才合并。
- 通知丢失导致注销后数据残留 → 登录服务重试直到 2xx（A10）。事件接口对公网开放，靠签名和 5 分钟有效期。
- 实例、ALB 共用，一处故障影响三站 → 为省钱接受。

## Migration Plan

先合 D6 → 建库准备（密钥、任务定义、脚本）单独一个 PR，必须在主体改动之前合并，否则登录服务没有库可用 → 更新基础栈、建库第一步 → 登录服务和主页单独上线 → 博客单独切换（删掉账号相关代码）→ 检查过前两步后进切换窗口（建库第二步、搬账号、合并秘书 PR、装新 App、删博客服务密钥配置）→ 观察后合删字段 PR、撤销 `app` 的授权 → 删 `mysecretary/jwt` 密钥。切换后回退：回退镜像和 App，旧 `users` 字段还在；切换后新注册的账号和改过的密码不会带回去。

## Open Questions

共享资源怎样从 `mysecretary-base` 移交给 curryxu 仓库（数据库不能重建，需要保留资源后导入）。
