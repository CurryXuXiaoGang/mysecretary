## Purpose

允许忘记密码的用户通过验证码证明对邮箱地址的所有权并设置新密码，从而重新获得访问权限，同时确保旧会话此后无法继续使用。

## Requirements

### Requirement: 重置码请求不泄露账户是否存在

系统 SHALL 对任何格式合法的邮箱地址的密码重置码请求返回相同的成功响应，并 SHALL 仅在该邮箱对应有效账户时才发送验证码。

#### Scenario: 已注册邮箱

WHEN 为有效账户的邮箱请求重置码
THEN 系统 SHALL 发送重置码并返回 HTTP 200。

#### Scenario: 未注册邮箱

WHEN 为无对应账户的邮箱请求重置码
THEN 系统 SHALL 返回相同的 HTTP 200 响应，并 SHALL NOT 发送邮件。

### Requirement: 通过验证码重置密码

系统 SHALL 仅在同时提供账户邮箱、该邮箱对应的有效密码重置验证码以及符合密码规则的新密码时，才修改账户密码。重置密码 SHALL NOT 自动登录用户。

#### Scenario: 重置成功

WHEN 用户提交正确的重置码和有效的新密码
THEN 系统 SHALL 更新密码、消耗验证码、清除任何登录锁定和失败次数，并返回 HTTP 200，不返回令牌。

#### Scenario: 用途错误的验证码

WHEN 用户向密码重置接口提交注册验证码
THEN 系统 SHALL 返回 HTTP 400 及"验证码错误或已过期"。

#### Scenario: 为未注册邮箱重置密码

WHEN 用户为无对应账户的邮箱提交任何验证码和新密码
THEN 系统 SHALL 返回 HTTP 400 及"验证码错误或已过期"。

### Requirement: 重置后旧会话终止

系统 SHALL 拒绝所有在密码重置时刻之前签发的访问令牌和刷新令牌。

#### Scenario: 重置后使用旧令牌

WHEN 密码已重置，客户端随后使用重置前签发的访问令牌
THEN 系统 SHALL 返回 HTTP 401。

#### Scenario: 重置后重新登录

WHEN 用户在重置后以新密码登录
THEN 登录 SHALL 成功，签发的令牌 SHALL 被接受。

### Requirement: 旧密码失效

重置完成后，系统 SHALL 拒绝以旧密码登录。

#### Scenario: 旧密码被拒绝

WHEN 用户以重置前生效的密码登录
THEN 系统 SHALL 返回 HTTP 401 及"邮箱或密码错误"。
