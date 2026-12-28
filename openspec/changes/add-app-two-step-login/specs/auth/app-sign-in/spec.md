## ADDED Requirements

### Requirement: App 支持两步验证登录
登录请求被拒且响应是 401、`mfaRequired` 为 `true` 时，登录页 SHALL 显示 6 位数字的验证码输入框，邮箱和密码保留；App SHALL 只按这个字段判断，SHALL NOT 比对提示文字。输入框显示后提交 SHALL 在 `code` 字段带上验证码，不足 6 位时 SHALL NOT 发请求。改邮箱 SHALL 收起输入框。没有收到过 `mfaRequired` 时登录页 SHALL NOT 显示输入框，请求 SHALL NOT 带 `code`。

#### Scenario: 账号开启了两步验证
- **WHEN** 用户输入正确的邮箱和密码登录，响应是 401 且 `mfaRequired` 为 `true`
- **THEN** SHALL 显示验证码输入框和 App 自己的说明「请输入验证器里的 6 位验证码」，SHALL NOT 显示这次响应的提示（它是写给没有输入框的旧版 App 的）

#### Scenario: 带验证码登录成功
- **WHEN** 用户填 6 位验证码后提交
- **THEN** 请求 SHALL 带邮箱、密码和 `code`，成功后和普通登录一样进入主页

#### Scenario: 验证码错误或过期
- **WHEN** 带 `code` 提交后返回 401 且 `mfaRequired` 为 `true`
- **THEN** SHALL 显示服务端的提示，输入框保留，再输入即替换原来的验证码

#### Scenario: 验证码不足 6 位
- **WHEN** 输入框已显示、验证码不足 6 位时点登录
- **THEN** SHALL 提示输入 6 位验证码且不发请求

#### Scenario: 没开两步验证
- **WHEN** 账号没开启两步验证
- **THEN** SHALL NOT 出现验证码输入框，登录流程不变

### Requirement: App 登录被限流时写明等待时间
登录返回 429 且带 `retryAfterSeconds` 时 App SHALL 显示服务端的提示，并在后面按这个字段写明还要等多久（不足 1 分钟按秒，不足 1 小时按分钟，否则按小时和分钟，向上取整），已输入的内容 SHALL 保留。

#### Scenario: 验证码错误次数用满
- **WHEN** 登录返回 429、`retryAfterSeconds` 为 18000
- **THEN** SHALL 显示服务端的提示和「约 5 小时后可重试」
