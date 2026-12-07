## Context

动机和范围见 `proposal.md`，行为要求见 `specs/auth/*`。当前实现的几个约束：

- `AuthService` 靠 `wechatUnionid` 找人，`generateTokens` 把 `unionid` 写进 JWT。
- 请求鉴权由 `common/guards/jwt-auth.guard.ts` 里自定义的 `JwtAuthGuard`（全局 `APP_GUARD`）完成：自己验 token、按 `sub` 查用户、只检查 `status === 1`。`JwtStrategy` 虽然注册了，但项目里没有任何地方使用它。
- `users.wechat_unionid` / `wechat_openid` 是 `NOT NULL`，`wechat_unionid` 唯一。
- `AuthController` 里三个登录接口各自重复拼一份相同的响应体。
- 后端没有用到 Redis（`ioredis` 在依赖里、`config.example.yaml` 有 `redis.url`，但代码零引用）；`@nestjs/throttler` 同样已安装但未接线。
- `ScheduleModule` 已在 `AppModule` 注册，可直接用 `@Cron`。
- `app.mode` 仍被 `billing.service.ts` 用来判断开发模式直接到账，不能随登录一起删除。
- `LegalSeed` 只在 `legal_documents` 表为空时写入，改 HTML 种子文件不会影响已有数据库。
- 前端路由守卫对所有未登录请求一律跳 `/login`；`ApiService` 拦截器对任何 401 都会尝试刷新 token。

## Goals / Non-Goals

**Goals:**

- 注册、登录、重置密码三条链路各自可独立测试，验证码逻辑只实现一份。
- 邮件发送可替换：开发期不依赖外部服务，上线切换只改配置。
- 不引入需要编译的原生依赖（部署目标含树莓派 + PM2）。

**Non-Goals:**

- 不做通用的多因素认证、设备管理、登录历史。
- 不做 token 黑名单；会话失效靠"签发时间早于密码修改时间"判定。
- 不处理多实例部署下的限流共享（见 Risks）。

## Decisions

### D1：邮件发送抽象 `EmailSender`，SES 与 mock 两个实现

新增 `EmailModule`，对外只暴露 `EmailSender.send({ to, subject, text, html })`。由 `email.provider`（`ses` | `mock`）选择实现：

- `ses`：`@aws-sdk/client-sesv2` 的 `SendEmailCommand`，区域和发件地址取自 `aws_ses.region` / `aws_ses.from_address`；凭证走 AWS 默认凭证链（环境变量、`AWS_PROFILE`、实例角色），**不**写进 `config.yaml`。
- `mock`：只把收件人和验证码打到日志，用于本地和联调。`email.provider=mock` 且 `app.mode=production` 时启动直接抛错，避免线上静默不发邮件。

备选：`nodemailer` + SES SMTP。放弃原因：要多管一组 SMTP 凭证，且不能用实例角色；SDK 一个依赖就够。

### D2：验证码存 PostgreSQL，不用 Redis

新表 `auth_verification_codes`：`id`、`email`、`purpose`（`register` | `reset_password`）、`code_hash`、`expires_at`、`attempts`、`consumed_at`、`created_at`，索引 `(email, purpose, created_at)`。

- 验证码是 6 位数字，存 `HMAC-SHA256(code)`（密钥取 `jwt.secret`），比较用 `timingSafeEqual`，库里不存明文。
- 冷却（60 秒）和每小时上限（5 次）直接数该表里近一小时的行得出，不需要额外计数器。
- "只有最新一条有效"：发送成功后，在同一事务里把同 `(email, purpose)` 的旧行标记为 `consumed_at`，再插入新行。
- **先发邮件，成功后再落库**，所以发送失败既不消耗冷却/次数，也不会让旧验证码失效（对应 spec 的 Delivery failure handling）。
- 每天一次 `@Cron` 清理 24 小时前的行。

备选：Redis `SETEX`。放弃原因：当前没有任何 Redis 接线，树莓派部署也未必有 Redis；为一个 6 位码引入新的运行时依赖不值得，且用 SQL 数行比维护多套 Redis key 更直观。

### D3：密码哈希用 Node 内置 `crypto.scrypt`

存储格式自描述：`scrypt$<N>$<r>$<p>$<salt_b64>$<hash_b64>`，16 字节随机盐，64 字节输出，N=16384、r=8、p=1，以后调参数时旧哈希仍可验证。异步 API 跑在 libuv 线程池，不阻塞事件循环。

用户不存在时仍对一个固定的假哈希做一次比较，避免通过响应耗时判断邮箱是否注册。

备选：`bcrypt` / `argon2`。放弃原因：都是原生模块，在 arm64 树莓派上构建不稳定，而 scrypt 是内置的、同样属于抗 GPU 的内存硬哈希。

### D4：邮箱存规范化后的值，用普通唯一约束

`users.email` 存 `trim().toLowerCase()` 之后的值，`varchar(254)`，`UNIQUE`，可空（旧账号为 NULL；Postgres 允许多个 NULL）。不用 `lower(email)` 表达式索引，因为 TypeORM 装饰器写不出来，且在 production 手工 SQL 迁移里更容易出错。并发注册同一邮箱时，靠唯一约束兜底，捕获 `23505` 转成 409。

### D5：会话失效靠 `password_updated_at`，旧账号靠 `email IS NULL`

- `users.password_updated_at`（可空）。重置密码时设为当前时间；注册时为 NULL。
- `JwtAuthGuard`（实际的请求校验点）和 `refreshTokens` 都检查：`email` 为空 → 401；`password_updated_at` 非空且 `payload.iat < floor(password_updated_at / 1000)` → 401。判断逻辑集中在 `auth/session.util.ts` 的 `isSessionRevoked`；未被使用的 `JwtStrategy.validate` 也调用它，避免以后接入 passport 时行为不一致。
- 比较按整秒做。`iat` 精确到秒，若把毫秒级的修改时间直接拿来比，会把重置后秒内新签发的 token 误杀；按整秒比的代价是"与重置发生在同一秒内签发的旧 token"不会被撤销，窗口不超过 1 秒，接受。
- JWT payload 只保留 `sub`；老 token 里多余的 `unionid` 字段被忽略。

### D6：防暴力破解两层——账号锁定 + 按 IP 限流

- **账号**：`users.failed_login_count`（`smallint`，默认 0）、`users.locked_until`。登录先检查 `locked_until`（未过期直接 429，哪怕密码正确）；失败时用单条 `UPDATE ... SET failed_login_count = failed_login_count + 1 ... RETURNING` 原子加一，到第 5 次时写 `locked_until = now() + 15 分钟` 并清零计数；成功登录清零。
- **IP**：给 `AuthController` 加 `ThrottlerGuard`（`@nestjs/throttler` 已是依赖），每分钟 10 次，覆盖登录、注册、发码、重置密码，这四个接口共用同一个额度（`refresh` / `logout` 不限流）。**只挂在 `AuthController` 上**，不做全局，避免影响聊天 SSE 等接口。
- 请求经过 ngrok / Nginx，必须 `app.set('trust proxy', 1)`，否则所有用户在限流器眼里是同一个 IP，一个人刷满额度会让所有人被限。

### D7：接口与响应形状

| 接口 | 请求体 | 说明 |
|---|---|---|
| `POST /auth/email/send-code` | `{ email, purpose }` | `purpose` 为 `register` 或 `reset_password`；返回 `{ resendAfterSeconds: 60 }` |
| `POST /auth/register` | `{ email, code, password }` | 返回登录响应，`isNew: true` |
| `POST /auth/login` | `{ email, password }` | 返回登录响应，`isNew: false` |
| `POST /auth/password/reset` | `{ email, code, newPassword }` | 返回 `{ success: true }`，不签发 token |

登录响应沿用现有形状 `{ accessToken, refreshToken, isNew, user: {...} }`，前端 `AuthNotifier` 的后续处理可复用；顺手把控制器里三份重复的 `user` 拼装抽成一个函数。

密码规则（8–64 位、至少一个字母和一个数字）在 `AuthService` 里用 `password-rules.ts` 校验，**先于**验证码校验，这样密码不合规时不会白白消耗验证码。

注册发码对已注册邮箱返回 409 "该邮箱已注册"——这会暴露邮箱是否存在，但对用户体验帮助更大，且注册本身已受 IP 与发码限流约束；重置密码发码则对已注册与未注册返回完全相同的响应。

### D8：数据库变更

开发环境 `synchronize` 自动处理。production（`app.env=production` 时 `synchronize` 关闭）需要手工执行：

```sql
ALTER TABLE users ALTER COLUMN wechat_unionid DROP NOT NULL;
ALTER TABLE users ALTER COLUMN wechat_openid  DROP NOT NULL;
ALTER TABLE users
  ADD COLUMN email varchar(254) UNIQUE,
  ADD COLUMN password_hash varchar(255),
  ADD COLUMN password_updated_at timestamptz,
  ADD COLUMN failed_login_count smallint NOT NULL DEFAULT 0,
  ADD COLUMN locked_until timestamptz;

CREATE TABLE auth_verification_codes (
  id          bigserial PRIMARY KEY,
  email       varchar(254) NOT NULL,
  purpose     varchar(20)  NOT NULL,
  code_hash   varchar(64)  NOT NULL,
  expires_at  timestamptz  NOT NULL,
  attempts    smallint     NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  created_at  timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_auth_codes_email_purpose_created
  ON auth_verification_codes (email, purpose, created_at);
```

只放宽和新增，不删除任何旧列或旧数据，回滚只需忽略新列。

### D9：协议文本发布新版本

`LegalSeed` 改为：对 `terms` 和 `privacy` 各自检查当前生效版本是否等于代码里的 `CURRENT_VERSION`；不等则把旧版本置为非生效，再插入新版本。HTML 里只改与微信相关的句子（"微信授权登录仅向我们提供……""微信账号信息（openid、unionid、昵称、头像）"等），换成邮箱的收集说明，其余条款不动。**这是法律文本，改动需要你过目后再发布。** 另外，隐私政策原来承诺“个人信息存储于中国境内的阿里云数据中心，不会传输至境外”；使用境外区域的 SES 发信会把用户邮箱地址传到境外，所以按决定在隐私政策和用户协议里都删去了“不会传输至境外”这一句，保留存储地点的描述。

### D10：前端

- 路由新增 `/register`、`/forgot-password`；未登录时允许访问 `/login`、`/register`、`/forgot-password`、`/legal/terms`、`/legal/privacy`，其余仍跳 `/login`（也顺带让登录页上的协议链接在未登录时能打开）。
- `ApiService` 拦截器对 `/auth/*` 请求不做 401 刷新重试，避免"密码错误"的 401 被当成 token 过期。
- `AuthNotifier` 用 `login` / `register` / `resetPassword` / `sendCode` 取代 `devLogin` / `devLoginApple` / `loginWithWechat`，错误信息直接展示后端返回的 `message`（429 要带上剩余秒数用于倒计时）。
- 删除 `AppMode`、`AppConfig.appMode`、`AppConfig.wechatAppId`：移除登录逻辑后没有其他引用。
- 按钮始终可点，条件不满足时弹出具体原因（`SendCodeButton.blockedReason`、各页的 `_submitError`），不再置灰。真机联调时用户反馈"获取验证码点不动"，原因是协议没勾选、按钮灰着却没说明。
- 输入框标签用 `floatingLabelBehavior: never`，只当占位提示：浮动标签会半截压在白框上沿，落在蓝色背景上看不清。
- 登录页邮箱框去掉 `autofillHints`：真机上一启动键盘就弹出来、盖住登录按钮，怀疑是系统自动填充把焦点给了它；是否真的解决待真机确认。
- 会话在别处被撤销（例如在另一台设备重置了密码）时，正在运行的 App 要回到登录页：`ApiService` 只在刷新接口明确返回 401 时清 token 并通知 `AuthNotifier`，路由用 `refreshListenable` 响应“已登录 → 未登录”。网络错误不算会话失效，避免断网被踢下线。
- 开发期联调使用 mock 邮件：验证码在后端日志里看；要看真实邮件就把 `email.provider` 切到 `ses` 并使用 SES 沙盒里已验证的收件地址。

## Risks / Trade-offs

- **[SES 沙盒]** 新账号只能发给已验证的收件人，且需要验证发件域名或地址 → 面向真实用户前必须申请生产权限；写进 tasks 的上线前置清单。
- **[邮件进垃圾箱 / 大陆邮箱收不到]** 我没有核实 SES 发往 QQ / 163 等邮箱的实际送达情况 → 上线前用这几类邮箱实测，并配置发件域名的 SPF / DKIM；若送达率差，EmailSender 抽象允许换发件服务而不改业务代码。
- **[账号锁定可被滥用]** 攻击者可以故意输错 5 次把别人的账号锁 15 分钟 → 接受：锁定时间短、不泄露账号是否存在，且 IP 限流限制了批量锁号。
- **[限流为进程内存储]** `ThrottlerModule` 默认内存存储，PM2 多实例时每个进程各算各的 → 当前单实例部署可接受；以后上多实例再换共享存储。
- **[旧用户被登出]** 所有没有邮箱的旧账号（含开发测试账号）立即无法登录，数据留在库里但没人能用 → 这是已确认的"不迁移"决定；若需要找回，只能后续另起变更做账号认领。
- **[协议文本变更]** 新版本会让已登录用户进入重新确认流程 → 当前所有旧会话都会被登出，实际只影响新注册用户，但文本内容需要你审阅。

## Migration Plan

1. 先在测试库执行 D8 的 SQL（或靠开发环境 `synchronize`），部署后端；此时旧 token 立即被拒绝。
2. 配置 `email.provider` 与 `aws_ses.*`；配置生产环境的 AWS 凭证。
3. 发布前端新版本。旧版本客户端登录会因接口被移除而 404，需要强制升级。
4. 回滚：后端回退到上一版本即可，新列保持为空不影响旧代码；`wechat_*` 放宽为可空对旧代码没有副作用。
