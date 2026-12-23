## Purpose

通过邮箱和密码对回头用户进行身份验证，并通过访问令牌和刷新令牌管理其会话。邮箱加密码是唯一支持的登录方式。

## Requirements

### Requirement: 邮箱和密码登录

系统 SHALL 对提交了有效账户的邮箱地址和密码的用户进行身份验证，并 SHALL 返回访问令牌、刷新令牌以及 `isNew` 为 false 的用户档案。

#### Scenario: 登录成功

WHEN 用户提交有效账户的正确邮箱和密码
THEN 系统 SHALL 返回 HTTP 200 及令牌和用户档案。

#### Scenario: 邮箱匹配大小写不敏感

WHEN 账户以 `alice@example.com` 注册，且用户以 `ALICE@example.com` 和正确密码登录
THEN 登录 SHALL 成功。

### Requirement: 统一的失败响应

无论邮箱未知、密码错误还是账户已停用或被封禁，系统 SHALL 对每次登录失败均返回 HTTP 401 及相同消息"邮箱或密码错误"，以防响应泄露账户是否存在。

#### Scenario: 未知邮箱

WHEN 用户以无对应账户的邮箱登录
THEN 系统 SHALL 返回 HTTP 401 及"邮箱或密码错误"。

#### Scenario: 密码错误

WHEN 用户以已注册邮箱和错误密码登录
THEN 系统 SHALL 返回 HTTP 401 及相同消息"邮箱或密码错误"。

#### Scenario: 已停用账户

WHEN 已停用账户的所有者提交正确的邮箱和密码
THEN 系统 SHALL 返回 HTTP 401 及"邮箱或密码错误"，并 SHALL NOT 签发令牌。

### Requirement: 暴力破解防护

连续 5 次登录失败后，系统 SHALL 对该账户的密码登录锁定 15 分钟，并 SHALL 在登录成功后重置失败次数，同时 SHALL 对每个客户端 IP 地址在登录、注册、验证码请求和密码重置接口上限制每分钟最多 10 个请求。

#### Scenario: 多次失败后账户被锁定

WHEN 同一账户连续 5 次登录尝试失败
THEN 15 分钟内第六次尝试 SHALL 被拒绝，返回 HTTP 429，说明账户已被临时锁定，即使密码正确也不例外。

#### Scenario: 计数器重置

WHEN 用户失败 3 次后成功登录
THEN 失败次数 SHALL 重置为零。

#### Scenario: IP 请求频率限制

WHEN 同一 IP 地址在一分钟内向登录、注册、验证码请求或密码重置接口发送超过 10 个请求
THEN 该分钟内的后续请求 SHALL 被拒绝，返回 HTTP 429。

### Requirement: 令牌刷新

系统 SHALL 凭有效的刷新令牌（属于拥有邮箱地址的有效账户，或属于测试账户）签发新的访问令牌和刷新令牌，并 SHALL 拒绝在账户最近一次密码修改之前签发的刷新令牌。

#### Scenario: 有效的刷新

WHEN 客户端为有效账户提交未过期的刷新令牌
THEN 系统 SHALL 返回新的令牌对。

#### Scenario: 密码修改后刷新

WHEN 客户端提交在账户最近一次密码修改之前签发的刷新令牌
THEN 系统 SHALL 返回 HTTP 401，客户端 SHALL 跳转至登录页面。

#### Scenario: 测试账户的刷新

WHEN 客户端为测试账户（没有邮箱，`status` 为 `1`）提交未过期的刷新令牌
THEN 系统 SHALL 返回新的令牌对，仍属于测试账户。

### Requirement: 旧版账户强制退出

系统 SHALL 在每个需要认证的请求及令牌刷新时，拒绝所有属于无邮箱地址账户（通过原微信或开发登录创建的账户）的令牌，使这些会话立即终止；测试账户（见 `auth/test-account`）没有邮箱是正常状态，不在此列。

#### Scenario: 旧微信会话

WHEN 客户端出示一个颁发给无邮箱地址旧版账户且尚未过期的访问令牌
THEN 系统 SHALL 返回 HTTP 401，应用 SHALL 显示登录页面。

#### Scenario: 测试账户不受影响

WHEN 客户端出示一个颁发给测试账户且尚未过期的访问令牌
THEN 系统 SHALL 正常处理请求，SHALL NOT 返回 HTTP 401。

### Requirement: 邮箱加密码是唯一登录方式

系统 SHALL NOT 暴露微信登录、开发自动登录或任何其他无需凭证的登录接口。测试账户的切换（`POST /test-account/switch`）不是登录：它要求名单内用户自己的有效访问令牌，没有令牌的请求一律被拒绝（见 `auth/test-account`）。

#### Scenario: 已移除的接口

WHEN 客户端调用 `POST /auth/wechat/login`、`POST /auth/dev-login` 或 `POST /auth/dev-login-apple`
THEN 系统 SHALL 返回 HTTP 404。

#### Scenario: 登录页面仅提供邮箱登录

WHEN 登录页面显示
THEN 其 SHALL 提供邮箱和密码登录入口、注册链接和找回密码链接，并 SHALL NOT 显示微信或自动登录选项。

#### Scenario: 切换不能当登录用

WHEN 客户端不带任何令牌调用 `POST /test-account/switch`
THEN 系统 SHALL 返回 HTTP 401，SHALL NOT 签发任何令牌。
