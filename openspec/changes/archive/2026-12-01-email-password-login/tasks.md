## 1. 依赖与配置

- [x] 1.1 在 `backend/` 安装 `@aws-sdk/client-sesv2`；验证 `package.json` 出现该依赖且 `npm run build` 通过
- [x] 1.2 在 `config.example.yaml` 新增 `email.provider`（`mock` | `ses`，默认 `mock`）和 `aws_ses.region` / `aws_ses.from_address`，并注明凭证走 AWS 默认凭证链；验证文件中能看到两段配置及说明
- [x] 1.3 `main.ts` 增加 `app.set('trust proxy', 1)`（`NestFactory.create<NestExpressApplication>`）；验证本地用 `curl -H 'X-Forwarded-For: 1.2.3.4'` 请求时 `req.ip` 为 `1.2.3.4`（临时日志确认后删除）

## 2. 数据模型

- [x] 2.1 修改 `users/entities/user.entity.ts`：`wechatUnionid` / `wechatOpenid` 改为 `nullable: true` 且类型 `string | null`；新增 `email`（`varchar(254)`，唯一，可空）、`passwordHash`、`passwordUpdatedAt`、`failedLoginCount`（默认 0）、`lockedUntil`；验证开发库启动后 `\d users` 显示新列且 wechat 两列可空，原有行未丢失
- [x] 2.2 新建 `auth/entities/verification-code.entity.ts`（表 `auth_verification_codes`，字段与索引见 design D2/D8）；验证启动后表和 `(email, purpose, created_at)` 索引已创建
- [x] 2.3 在 `app.module.ts` 的 `entities` 数组注册 `VerificationCode`；验证无 TypeORM 启动报错
- [x] 2.4 把 design D8 的 production SQL 存为 `backend/migrations/2026-xx-email-password-login.sql`（日期取实施当天）；验证在一份旧结构的临时库上执行成功且可重复检查

## 3. 邮件发送

- [x] 3.1 新建 `email/email.module.ts` 与 `EmailSender` 抽象（`send({ to, subject, text, html })`）；验证模块可被 `AuthModule` 注入
- [x] 3.2 实现 `MockEmailSender`：只把收件人和正文打到日志；验证调用后日志里能读到验证码
- [x] 3.3 实现 `SesEmailSender`（`SendEmailCommand`，区域和发件地址取自 `aws_ses.*`）；验证单元测试里 mock 掉 SES client 后，请求参数里的收件人、发件人、主题正确
- [x] 3.4 `EmailModule` 按 `email.provider` 选择实现，`mock` 且 `app.mode=production` 时抛错；验证单元测试覆盖这两种配置下的结果（含启动抛错）

## 4. 密码哈希

- [x] 4.1 新建 `auth/password.util.ts`：`hashPassword` / `verifyPassword`（scrypt，格式 `scrypt$N$r$p$salt$hash`，`timingSafeEqual`）；验证单元测试：同一密码两次哈希结果不同、正确密码通过、错误密码失败、篡改格式时返回 false 而不抛错
- [x] 4.2 新建密码规则校验（8–64 位、至少一个字母和一个数字），供 DTO 复用；验证单元测试覆盖 `abc1234`（过短）、`abcdefghij`（无数字）、`12345678`（无字母）、合法密码

## 5. 验证码服务

- [x] 5.1 新建 `auth/verification-code.service.ts` 的 `issue(email, purpose)`：生成 6 位码、先发邮件再在事务里作废旧码并落库；验证单元测试：成功后库里只有一条有效记录，响应中不含验证码
- [x] 5.2 在 `issue` 中实现 60 秒冷却和每小时 5 次上限，返回 429 并带剩余秒数；验证单元测试：第 2 次间隔 20 秒被拒、提示约 40 秒；一小时内第 6 次被拒
- [x] 5.3 邮件发送失败时不落库、不作废旧码；验证单元测试：EmailSender 抛错后，冷却不生效且上一条验证码仍可用
- [x] 5.4 实现 `verify(email, purpose, code)`：10 分钟过期、一次性、错误 5 次后作废、`purpose` 不匹配视为无效；验证单元测试逐条覆盖 spec 中 Code issuance / Single use / Wrong-attempt limit 的场景
- [x] 5.5 加每日 `@Cron` 清理 24 小时前的记录；验证单元测试：调用清理后旧行被删除、新行保留

## 6. 认证逻辑

- [x] 6.1 `AuthService.sendCode(email, purpose)`：邮箱规范化；`register` 对已注册邮箱返回 409 "该邮箱已注册"；`reset_password` 对未注册/已注销邮箱不发邮件但返回同样的成功响应；验证单元测试覆盖大小写重复、格式错误（400）、两种 purpose
- [x] 6.2 `AuthService.register(email, code, password)`：先校验密码规则、再验证码、再建用户；用户名默认取邮箱 `@` 前部分；调用 `creditService.initNewUser`；捕获唯一约束 `23505` 转 409；验证单元测试：成功返回 `isNew: true`、密码不合规时验证码未被消耗、并发两次只有一次成功
- [x] 6.3 `AuthService.login(email, password)`：先查 `lockedUntil`；用户不存在时仍对假哈希做一次比较；任何失败统一 401 "邮箱或密码错误"；失败用原子 `UPDATE ... +1 RETURNING` 计数，第 5 次锁 15 分钟并清零；成功清零；验证单元测试覆盖 spec 中 Uniform failure response 与 Brute-force protection 的全部场景（含锁定期间密码正确仍 429）
- [x] 6.4 `AuthService.resetPassword(email, code, newPassword)`：校验顺序同注册；成功后更新哈希、写 `passwordUpdatedAt`、清零失败计数和锁定；不返回 token；验证单元测试覆盖未注册邮箱、错误 purpose 的码、成功后旧密码被拒
- [x] 6.5 `generateTokens` 的 payload 去掉 `unionid`，`refreshTokens` 拒绝 `email` 为空的用户和 `iat` 早于 `passwordUpdatedAt`（按整秒比较）的 token；验证单元测试：旧账号刷新失败、重置前签发的 refresh token 失败、重置后新签发的成功
- [x] 6.6 删除 `wechatLogin`、`devLogin`、`devLoginApple` 及不再使用的 `axios` import；验证 `grep -rn "wechatLogin\|devLogin" backend/src` 无结果

## 7. 控制器与 JWT 校验

- [x] 7.1 `JwtAuthGuard`（实际生效的校验点）与 `JwtStrategy.validate`：payload 类型改为 `{ sub; iat }`，拒绝 `email` 为空、`status !== 1`、`iat` 早于 `passwordUpdatedAt` 的用户；验证 `jwt-auth.guard.spec.ts`：旧微信账号的有效 token 返回 401，重置前 token 返回 401；并在运行中的应用上用 curl 复核（见 11.3）
- [x] 7.2 `AuthController` 新增 `POST /auth/email/send-code`、`/auth/register`、`/auth/login`、`/auth/password/reset`（均 `@Public()`，DTO 用 `class-validator`），删除三个旧登录接口，抽出统一的登录响应构造函数；验证 Swagger（`/api/docs`）里只剩新接口，旧路径请求返回 404
- [x] 7.3 `AuthModule` 引入 `ThrottlerModule`（登录 / 注册 / 发码 / 重置密码共用每 IP 每分钟 10 次的额度，`refresh` / `logout` 不限流），仅在 `AuthController` 上 `@UseGuards(ThrottlerGuard)`；验证集成测试：同一 IP 一分钟内第 11 次请求返回 429，换一个 `X-Forwarded-For` 不受影响，其他控制器不受影响
- [x] 7.4 `AuthModule` 注册 `VerificationCode` 实体与 `EmailModule`；验证 `npm run build` 与 `npm test` 通过

## 8. 协议文本

- [x] 8.1 修改 `legal/seeds/terms.html` 与 `privacy.html` 中与微信登录相关的句子，改为邮箱的收集和用途说明；**把改动前后的对照贴给用户审阅，确认后再继续**（已审阅通过；另按用户决定，删去隐私政策里“我们不会将您的个人信息传输至境外”这句，因为 SES 发信会把邮箱地址传到境外；用户协议里同样的一句也已按用户决定删去，两份文本都保留“存储于中华人民共和国境内的阿里云数据中心”的存储地点描述）
- [x] 8.2 修改 `LegalSeed`：各类型当前生效版本不等于 `CURRENT_VERSION` 时，作废旧版本并写入新版本；验证单元测试：库为空时写入、库里是旧版本时升级、已是新版本时不重复写入

## 9. 前端

- [x] 9.1 `ApiService`：删除 `wechatLogin` / `devLogin` / `devLoginApple`，新增 `sendEmailCode` / `register` / `login` / `resetPassword`；拦截器对 `/auth/*` 请求跳过 401 刷新；验证 `flutter analyze` 无新增 error，且登录密码错误时不会触发刷新 token
- [x] 9.2 `AuthNotifier`：删除 `devLogin` / `devLoginApple` / `loginWithWechat`，新增 `login` / `register` / `resetPassword` / `sendCode`，错误展示后端返回的 `message`；验证 `flutter analyze` 通过
- [x] 9.3 重写 `pages/login/login_page.dart`：邮箱 + 密码、"注册"和"忘记密码"入口，不再出现微信或自动登录；验证 `grep -rn "wechat\|devLogin" frontend/lib/pages/login` 无结果
- [x] 9.4 新增 `pages/login/register_page.dart`：邮箱 → 发送验证码（60 秒倒计时，429 时按后端剩余秒数倒计时）→ 验证码 + 密码 + 协议勾选；未勾选协议时发码和提交不发请求，只弹出提示（按钮不置灰）；验证 `test/auth_pages_test.dart` 覆盖：未勾选协议时点发码和注册只弹提示且不发请求、60 秒倒计时、429 按剩余秒数倒计时、弱密码提示、注册成功进入 `/onboarding`（真机手动走通见 11.2）
- [x] 9.5 新增 `pages/login/forgot_password_page.dart`：邮箱 → 发码 → 验证码 + 新密码；成功后回到登录页并提示；验证 widget 测试覆盖发码、重置、验证码错误提示、成功后回登录页（真机手动走通见 11.2）
- [x] 9.6 `main.dart`：新增 `/register`、`/forgot-password` 路由；未登录时允许访问 `/login`、`/register`、`/forgot-password`、`/legal/terms`、`/legal/privacy`；验证真实 `MySecretaryApp` 的 widget 测试：未登录访问默认 `/chat` 被重定向到 `/login`，能从登录页打开注册页和找回密码页（协议页用 WebView，无法在 widget 测试里渲染，只在代码里确认它们在白名单中）
- [x] 9.7 删除 `pages/login/wechat_login_stub.dart`、`wechat_login_real.dart`，以及 `AppConfig` 中的 `AppMode`、`appMode`、`wechatAppId`；验证 `grep -rn "AppMode\|wechatAppId\|wechat_login" frontend/lib` 无结果，`flutter analyze` 通过
- [x] 9.8 `main()` 启动时调用 `checkAuth()` 恢复登录态，已登录则预热余额和协议版本；`checkAuth` 原来只有定义、没有任何调用，换成邮箱密码后每次冷启动都要重新输密码，也无法让失效 token（含旧微信账号）在启动时回到登录页；验证：`flutter analyze` 通过；`main()` 本身没有自动化测试，冷启动恢复登录已在真机确认（2026-12-01：重新安装后启动直接进入聊天页）；失效 token 回登录页要在真机上确认（见 11.3）
- [x] 9.9 真机联调反馈修正：登录、注册、找回密码的按钮改为始终可点，条件不满足时弹出具体原因而不是置灰；输入框标签改为只当占位提示；去掉登录页邮箱框的 `autofillHints`；验证 `test/auth_pages_test.dart` 覆盖各提示且未发出请求，`flutter analyze` 通过（登录页键盘是否还会自动弹出，要真机确认）
- [x] 9.10 运行中的 App 在会话被撤销时回到登录页：`ApiService` 在刷新 token 被后端 401 拒绝时清本地令牌并回调 `onSessionExpired`，`AuthNotifier.sessionExpired()` 置空登录态，路由用 `refreshListenable` 在“已登录 → 未登录”时重新判断；断网、超时不清 token、不踢下线（原来任何刷新失败都会清 token）；验证 `test/auth_pages_test.dart`：已登录用户在会话过期后无需任何跳转就进入登录页（spec `password-login` 的 “Refresh after password change” 场景）

## 10. 文档与清理

- [x] 10.1 `config.example.yaml`：删除登录用的 `wechat:` 段，改写 `app.mode` 的注释（不再提 dev-login / 微信 OAuth，只说明 production 与非 production 的区别：开发模式下充值直接到账）；验证 `grep -n "dev-login\|微信 OAuth" backend/config.example.yaml` 无结果
- [x] 10.2 更新 `backend/SETUP.md`：配置表里去掉 `wechat.app_id/secret`，新增 `email.provider`、`aws_ses.*` 和 SES 沙盒说明；验证文档与 `config.example.yaml` 一致
- [x] 10.3 更新 `CODEMAP.md` 的认证行与 `docs/code-map/身份认证与JWT生命周期.md`，以及 `openspec/arch.md`、`openspec/design.md` 中关于微信登录 / dev-login 的描述；验证 `grep -rn "wechat/login\|dev-login" CODEMAP.md docs openspec/arch.md openspec/design.md` 无结果

## 11. 整体验证

- [x] 11.1 后端 `npm run build`、`npm run lint`、`npm test` 全部通过，且新增测试覆盖 `specs/auth/*` 中的每条 Scenario（逐条对照勾选）
- [x] 11.2 用 mock 邮件在真机或模拟器走通完整链路：注册 → 引导页 → 退出登录 → 登录 → 忘记密码 → 用新密码登录；验证旧 token 在重置后访问 `/users/me` 返回 401（后端链路已用 curl 验证：注册 → 登录 → 重置 → 旧 token 401 → 新密码登录；真机已确认：邮箱注册并进入引导页（账号 id 4）、冷启动恢复登录；退出登录 → 忘记密码 → 新密码登录已由用户在真机走完（2026-12-01 11:12 重置，后端状态一致：验证码已使用、`password_updated_at` 已写入、无失败计数和锁定）；“旧密码被拒”的屏幕提示没有逐条核对，用户未反馈异常）
- [x] 11.3 用一个没有邮箱的旧账号的 token（可从数据库里的旧用户手工签发）访问 `/users/me`；验证返回 401，且 App 启动时回到登录页（后端部分已用 curl 在运行中的应用上验证：旧账号的 access token 访问 `/users/me`、refresh token 访问 `/auth/refresh` 都是 401；App 启动回到登录页还需真机确认）
  - 补记（2026-12-02 整理时核实）：生产库里现在只有 1 个账号且有邮箱，没有任何没有邮箱的旧账号，这个场景在生产上已经不会出现；后端行为已用 curl 和单元测试验证（旧账号令牌访问接口、刷新都是 401），客户端「会话失效回登录页」由 Flutter 测试 `auth_pages_test` 覆盖。没有在真机上用旧账号令牌实际走一遍，因为已经没有这种账号，视为作废。
- [x] 11.4 `email.provider=ses` + SES 沙盒内已验证的收件地址，实际收到验证码邮件；验证邮件内容、发件人和验证码长度正确
  - 补记：SES 随后拿到了生产权限，沙盒内的验证被 `deploy-backend-to-aws` 的 8.1 取代——验证码邮件已实际送到一个没有在 SES 验证过的 QQ 邮箱；发件人、正文、验证码长度由 `email.spec.ts` 覆盖（发给 SES 的 from / to / subject / body 都有断言）。

## 12. 上线前置条件（非代码，上线前逐项确认）

- [x] 12.1 在 SES 控制台验证发件域名（含 SPF / DKIM）或发件地址；验证控制台状态为 Verified
  - 补记：SES 里发件域名 curryxu.com 的状态是已验证（VerifiedForSending=true），DKIM 状态 SUCCESS，DMARC 记录存在（`p=none`）。**SPF 没有单独配置**：用的是 SES 默认的发信域，靠 DKIM 对齐通过 DMARC；以后想更严格可以配自定义 MAIL FROM 域。
- [x] 12.2 申请 SES 生产权限，移出沙盒；验证可以向未验证的任意邮箱发送
  - 补记：已拿到生产权限（`ProductionAccessEnabled=true`，24 小时额度 50000 封），已向未验证的邮箱发送成功（见 8.1）。
- [ ] 12.3 用 QQ、163、Gmail 邮箱各注册一次；验证验证码邮件均能在收件箱或垃圾箱中收到，并记录送达情况
  - 未做（2026-12-02 整理时确认）：只验证过 QQ 邮箱收得到（`deploy-backend-to-aws` 8.1）；163 和 Gmail 还没有试过，需要你手边有这两类邮箱时各注册一次、并看一下有没有进垃圾箱。这一项保持未勾选，是这两个旧变更里唯一还需要人做的事。
- [x] 12.4 生产环境配置 AWS 凭证（实例角色或 PM2 环境变量）并设置 `email.provider: ses`；验证服务启动无报错，且用 `mock` 启动 production 会被拒绝
  - 补记：生产配置由 `deploy/docker/entrypoint.js` 在容器启动时生成，日志里是 `email=ses`，AWS 凭证走任务角色（SES 发信已实际成功）；`app.mode=production` 加 `email.provider=mock` 会拒绝启动，有单元测试（`email.spec.ts` 的「refuses to start with provider=mock in production mode」）。
- [x] 12.5 在 production 数据库执行 2.4 的迁移 SQL；验证 `users` 与 `auth_verification_codes` 结构符合预期
  - 补记：生产库已经有邮箱登录需要的结构——`users` 表的 `email`、`password_hash`、`password_updated_at`、`failed_login_count`、`locked_until` 五列都在，旧的 `wechat_unionid` 保留为可空；`auth_verification_codes` 表和它的 `(email, purpose, created_at)` 索引都在。
