## Why

站点要拆成 curryxu.com（主页和登录）、mysecretary.curryxu.com、blog.curryxu.com 三个子域，账号归一个独立的登录服务（和新主页一起放现有的 curryxu 仓库，博客先从那里搬走），数据分库。现在账号、密码和令牌签发都长在秘书后端里，博客靠服务密钥调用它。App 目前只有主人一个人用，是一次彻底解耦、不做兼容的最好时机。

## What Changes

- **BREAKING** 删掉秘书的 `auth` 模块：`/api/auth/*` 全部下线，秘书不再签发任何令牌，不再发验证码邮件，删掉博客的访客 IP 通道和服务密钥。
- **BREAKING** 网页删掉登录、注册、找回密码页；没登录时跳 `https://curryxu.com/login?next=...`。
- **BREAKING** App 保留自己的登录、注册、找回密码页，改调 curryxu.com 的登录接口（带 `X-Client: app`）。旧 APK 和旧令牌直接失效，不做 ALB 转发和 HS256 双认。
- 秘书只用公钥校验令牌：App 走 `Authorization: Bearer`，网页走 `.curryxu.com` 的 Cookie；Cookie 写请求校验来源；取不到公钥返回 503；秘书自己的地址和登录服务地址走配置，本机联调只改地址。
- `users` 表瘦身为「秘书里的个人资料和设置」，编号等于登录服务的 `user_id`，第一次访问时建；身份字段迁到 `curryxu` 库；只搬有邮箱、未注销、非测试的账户，新账号编号从 10001 开始。
- **BREAKING** 用户协议和隐私政策归 curryxu.com，三站共用一份：秘书删掉 `legal` 模块和 `/api/legal/*`，不再管理文案和记录同意。同意记录随账号搬到 `curryxu` 库；`legal_documents` 不搬，文案写在登录服务代码里。切换后首次使用要重新同意一次。
- 注销改为在登录服务发起（用刷新令牌认证，秘书网页直接调它），秘书接收登录服务签名的通知后清数据。
- 测试账户不再靠换令牌：用自己的令牌加一个请求头进入。
- `deploy/docker/db-init.js` 先修：只在库里一张表都没有时才自动建表。
- 同一 RDS 实例分 `curryxu`、`mysecretary`、`blog` 三个库，每库独立账号；分两步建，线上执行前都先问主人。
- 去掉 `origin: '*'` 的 CORS，收紧网页的安全头。

**不做**：不写登录服务和主页（在 curryxu 仓库）；不搬博客（在 blog 仓库）；不上 API Gateway；不改聊天、任务、计费、插件的行为；不在本仓库写共用版协议的文案。

接口约定是登录模块合成的《curryxu.com 登录接口约定》第 3 版，主人已批准，摘要见本目录 `alignment.md`。共享资源（ALB、数据库等）切换期间留在 `mysecretary-base`，切换后归 curryxu.com 管（主人已定，移交单独做）。

## Capabilities

### New Capabilities
- `auth/local-profile`: 第一次带有效令牌访问时建秘书资料、赠点、走基础设置
- `auth/account-events`: 接收登录服务的账号注销通知
- `auth/app-sign-in`: App 的登录、注册、找回密码页改用登录服务

### Modified Capabilities
- `auth/session-guard`: 公钥校验、Cookie 和 Bearer、来源校验、公开路由、撤销条件、客户端续期
- `auth/test-account`: 改为请求头进入，不发令牌
- `auth/email-registration`、`auth/password-login`、`auth/password-reset`、`auth/verification-code`、`auth/trusted-client-ip`: 全部移出秘书
- `user/profile-settings`: 当前用户资料、账户注销、头像随响应下发
- `user/language`: 语言写入用户记录的时机、登录相关场景
- `voice/input`: 握手的撤销场景
- `user/test-account-mode`: 切换和失效处理
- `billing/credit-account`: 赠点时机
- `web/access`、`web/account`、`web/test-account`: 跳转登录、注销、测试账户
- `legal/consent`: 全部移出秘书
- `deploy/aws-hosting`: 数据库分库分账号、网络隔离、密钥、运行配置、不再发验证码邮件
- `deploy/deploy-scripts`: 数据库初始化条件、管理工具

## Impact

- 后端：删 `auth/`、`email/`、`legal/`；改 `common/guards`、`voice/voice-auth.ts`、`users/`、`test-account/`、`app.setup.ts`、`web-static.ts`、`app.module.ts`。
- 网页 `web/`：删 `pages/Auth.tsx`，删协议页，改 `api.ts`、`session.ts`。App `frontend/`：改 `api_service.dart`、`auth_provider.dart`、`app_config.dart`。
- 部署：`deploy/cfn/base.yaml`、`app.yaml`、`docker/entrypoint.js`、`docker/db-init.js`、管理脚本。
- 外部依赖：curryxu 仓库的登录服务和主页要先单独上线，协议文案也由它起草（删协议前要等它读完本仓库的现有内容）；博客现在调秘书的 `/auth`、`/users`、`/legal`，它要在秘书切换之前上线自己的改动（全部删掉，不接登录服务）。
- 基线：**改 `openspec/prd.md`**（账号归属、网页登录方式）和 **`openspec/arch.md`**（系统总览、模块表、红线、关键决策）；`design.md` 不改。
- 在飞变更 `add-plugin-framework`、`add-feishu-notes-plugin` 也改了「账户注销」，要先归档它们，再按合并后的正文更新本变更的增量。
- `add-feishu-notes-plugin` 的任务 5.4（隐私政策披露飞书、升协议版本）改由登录模块在共用版协议里做，秘书仓库不再做；那个变更目录本身不改。
