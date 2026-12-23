## MODIFIED Requirements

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
