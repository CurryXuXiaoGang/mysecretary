## MODIFIED Requirements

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
