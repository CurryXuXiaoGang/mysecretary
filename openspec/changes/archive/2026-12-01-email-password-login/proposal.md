## Why

现有登录只有微信 OAuth 和 dev-login：production 的微信登录一直是 stub（fluwx 未启用），dev-login 仅限开发。手机号短信方案已评估并放弃——大陆号码需要大陆企业主体备案，且当前 AWS 国际账号向 +86 发送被拦截（`DESTINATION_COUNTRY_BLOCKED`）。邮箱 + 密码不依赖这些外部资质，用 AWS SES 即可发送验证码，可以先落地一个真实可用的登录方式。

## What Changes

- 新增**邮箱 + 密码注册**：注册前必须先收到并输入邮箱验证码，验证通过才创建账号
- 新增**邮箱 + 密码登录**，沿用现有 access / refresh token 机制
- 新增**忘记密码**：通过邮箱验证码重置密码，重置后旧 token 全部失效
- 新增邮件发送抽象 `EmailSender`，提供 `ses`（AWS SES）与 `mock`（仅打日志，开发用）两种实现，由配置选择
- **BREAKING**：移除 `POST /auth/wechat/login`、`POST /auth/dev-login`、`POST /auth/dev-login-apple`，以及前端微信登录按钮和 dev 自动登录
- **BREAKING**：`users` 表新增 `email`、`password_hash`、`password_updated_at`；`wechat_unionid` / `wechat_openid` 改为可空（保留旧数据，不删除）
- **BREAKING**：没有邮箱的旧账号（微信 / 测试账号）不再能登录，其已签发的 token 立即失效，App 回到登录页
- JWT payload 去掉 `unionid`，只保留 `sub`
- 更新《用户协议》《隐私政策》文本：收集的账号信息由微信标识改为邮箱，发布新版本，触发已有的"重新确认协议"流程
- 前端：重写登录页，新增注册页、忘记密码页，删除 `wechat_login_stub.dart` / `wechat_login_real.dart`，移除 `AppMode` 与 `wechatAppId`

## Capabilities

### New Capabilities

- `auth/verification-code`: 邮箱验证码的签发、校验、过期、重发冷却与错误次数限制，注册和重置密码共用
- `auth/email-registration`: 邮箱 + 验证码 + 密码创建账号，新用户赠点，协议同意
- `auth/password-login`: 邮箱密码登录、token 刷新、旧账号拒绝，以及"邮箱密码是唯一登录方式"
- `auth/password-reset`: 忘记密码，验证码重置密码并使旧 token 失效

### Modified Capabilities

无。`billing/credit-account` 中"新用户注册时赠送 50 点"的场景对邮箱注册同样成立，不需要改动。

## Impact

- **后端**：`auth/`（controller、service、`jwt.strategy.ts`）、`users/entities/user.entity.ts`、新增邮件模块与验证码实体、`app.module.ts`（注册新实体、接入 `ThrottlerModule`）、`legal/`（新版本协议文本）、`config.example.yaml`（新增 `email` / `aws_ses`，移除登录用的 `wechat` 段；`app.mode` 仍被 billing 使用，保留）
- **数据库**：`users` 加列并放宽 wechat 列；新增 `auth_verification_codes` 表（开发环境 `synchronize` 自动建表；production 需手工 SQL，见 design）
- **依赖**：新增 `@aws-sdk/client-sesv2`；密码哈希用 Node 内置 `crypto.scrypt`，不引入原生模块
- **前端**：`pages/login/*`、`providers/auth_provider.dart`、`services/api_service.dart`、`config/app_config.dart`、`main.dart` 路由与登录守卫
- **外部前置条件（不属于代码）**：SES 需要验证发件域名或发件地址；新 SES 账号默认在沙盒，只能发给已验证的收件人，面向真实用户前需要申请生产权限

## Non-goals

- 手机号 / 短信登录、微信登录作为备选、第三方登录
- 旧微信用户的数据迁移或账号认领
- 修改邮箱、修改密码（已登录状态下）、邮箱变更验证
- 账号注销后同一邮箱重新注册
