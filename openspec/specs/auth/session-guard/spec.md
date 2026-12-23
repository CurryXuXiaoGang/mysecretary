## Purpose

定义所有 API 路由的默认访问控制基线：除明确标记为公开的路由外，所有端点均需要有效的 JWT 访问令牌；令牌携带用户 ID（`sub`）声明，经验证后将完整 `User` 实体注入请求上下文，实现每个用户只能访问自己的数据。密码重置使令牌失效的机制已在 `openspec/specs/auth/password-reset` 中描述，登录失败锁定已在 `openspec/specs/auth/password-login` 中描述，本规范不重复这些内容。

## Requirements

### Requirement: 所有路由默认受保护

系统 SHALL 对所有路由默认要求有效的 Bearer 访问令牌，未携带有效令牌的请求 SHALL 收到 HTTP 401。任何端点如需公开访问，MUST 显式标记为公开（代码里用 `@Public()` 装饰器）；未标记的端点无例外地受保护。

#### Scenario: 未携带 token 访问受保护路由

- **WHEN** 客户端在请求头中未提供 `Authorization: Bearer <token>` 访问任何未标记 `@Public()` 的端点
- **THEN** 系统 SHALL 返回 HTTP 401，拒绝请求

#### Scenario: 访问公开路由无需 token

- **WHEN** 客户端访问已标记 `@Public()` 的端点（如 `POST /auth/login`）时不携带 token
- **THEN** 系统 SHALL 正常处理请求，不要求认证

### Requirement: 公开路由白名单

以下端点 SHALL 标记为公开，无需认证：`POST /auth/email/send-code`、`POST /auth/register`、`POST /auth/login`、`POST /auth/password/reset`、`POST /auth/refresh`、`POST /auth/logout`、`GET /legal/terms`、`GET /legal/privacy`、`GET /legal/version`、`POST /billing/alipay/notify`（支付宝回调）、`GET /health`。

#### Scenario: 未登录用户查看协议

- **WHEN** 未登录用户访问 `GET /legal/terms` 或 `GET /legal/privacy`
- **THEN** 系统 SHALL 正常返回文档内容，不返回 401

### Requirement: JWT 令牌声明与有效期

访问令牌（access token）的 payload SHALL 仅包含 `sub`（用户 ID）、`iat`（签发时间戳，秒）和 `exp`（过期时间戳）三个可外部观测的声明；有效期默认为 **2 小时**（由配置项 `jwt.access_token_expires_in` 决定，代码默认值 `'2h'`）。刷新令牌（refresh token）payload 结构相同，有效期默认为 **30 天**（`jwt.refresh_token_expires_in`，默认值 `'30d'`）。

#### Scenario: 访问令牌自然过期

- **WHEN** 客户端持有的访问令牌已超过 2 小时（以 `exp` 为准）并发起请求
- **THEN** 系统 SHALL 返回 HTTP 401，并触发客户端的 token 刷新流程

### Requirement: 会话即时撤销条件

系统 SHALL 在以下任一条件成立时拒绝该请求（HTTP 401）：(1) 账户的 `email` 字段为空（遗留 WeChat 旧账号），但测试账户（`is_test` 为真，见 `auth/test-account`）本来就没有邮箱，不适用这一条；(2) 账户 `status` 不等于 `1`（`2` = 已注销，`3` = 已封禁）；(3) token 的 `iat` 早于 `users.password_updated_at`（以秒为单位，整秒比较）。上述检查在每次访问受保护接口时 SHALL 执行，确保令牌即便尚未过期也能即时失效。

#### Scenario: 已注销账户的 token

- **WHEN** 账户 `status` 被设置为 `2`（已注销）后，该用户的尚未过期的 token 发起请求
- **THEN** 系统 SHALL 返回 HTTP 401，拒绝请求

#### Scenario: 密码修改后旧 token 失效

- **WHEN** 用户修改密码后（`password_updated_at` 更新），仍使用修改密码前签发的 token 发起请求
- **THEN** `iat < password_updated_at`（秒），系统 SHALL 返回 HTTP 401

#### Scenario: 遗留无邮箱账户

- **WHEN** 旧 WeChat 账户（`email = null`，且不是测试账户）的 token 发起请求
- **THEN** 系统 SHALL 返回 HTTP 401，客户端 SHALL 跳转至登录页

#### Scenario: 测试账户没有邮箱仍然有效

- **WHEN** 测试账户（`email = null`、`is_test` 为真、`status` 为 `1`）用未过期的 token 发起请求
- **THEN** 系统 SHALL 正常处理请求，SHALL NOT 因为邮箱为空返回 401

### Requirement: 客户端 401 单次刷新机制

API 拦截器 SHALL 在收到 HTTP 401（且请求路径不以 `/auth/` 开头）时，使用本地 refresh token 向 `POST /auth/refresh` 发起**一次**刷新；若刷新成功，SHALL 把返回的新 access token 和新 refresh token 一起保存到本地，并以新 access token 重试原始请求并返回结果；若刷新返回 HTTP 401，SHALL 清除本地所有 token 并把登录状态置为未登录、路由跳回登录页。网络超时等非 401 错误 SHALL NOT 清除 token 或触发登出。

#### Scenario: 刷新成功后重试请求

- **WHEN** 访问受保护接口收到 401，刷新 token 请求返回新 access token
- **THEN** 客户端 SHALL 使用新 token 重试原始请求，用户无感知

#### Scenario: 刷新成功后同时保存新的刷新令牌

- **WHEN** 刷新请求返回了新的 access token 和新的 refresh token
- **THEN** 客户端 SHALL 把两者都保存到本地，下一次刷新 SHALL 使用新的 refresh token

#### Scenario: 活跃用户不会因为 30 天而被强制退出

- **WHEN** 用户每隔不到 30 天就使用一次 App，且每次访问令牌过期后都成功刷新
- **THEN** 本地的 refresh token SHALL 每次刷新后都被换成有效期重新计算的新令牌，用户 SHALL NOT 因为首次登录已满 30 天而被强制登出

#### Scenario: 刷新 token 也已失效

- **WHEN** 访问受保护接口收到 401，刷新 token 请求也返回 401
- **THEN** 客户端 SHALL 清除本地所有 token，把登录状态置为未登录，应用跳转至登录页

#### Scenario: 刷新期间网络断开

- **WHEN** 刷新 token 请求因网络断开抛出非 401 异常
- **THEN** 客户端 SHALL NOT 清除 token，用户保持登录状态，当前请求失败

### Requirement: 每用户数据隔离

所有需要用户身份的接口 SHALL 以令牌验证后得到的当前用户作为数据查询的作用域依据（所有按用户的查询都带 user_id 条件），确保用户只能访问自己的数据。

#### Scenario: 用户 A 的 token 访问用户 B 的数据

- **WHEN** 用户 A 以自己的有效 token 请求任何资源端点
- **THEN** 服务端 SHALL 只操作与用户 A 的 `id` 相关联的数据，用户 B 的数据 SHALL NOT 被返回或修改
