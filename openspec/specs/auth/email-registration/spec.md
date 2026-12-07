## Purpose

允许新用户通过邮箱地址和密码创建账户，前提是通过验证码证明对该地址的所有权。本流程取代微信 OAuth，成为账户创建的唯一方式。

## Requirements

### Requirement: 注册需要已验证的邮箱

系统 SHALL 仅在请求同时携带邮箱地址、该地址对应的有效注册验证码以及符合密码规则的密码时，才创建账户。未经验证码验证的邮箱 SHALL NOT 对应任何账户。

#### Scenario: 注册成功

WHEN 用户提交邮箱、该邮箱对应的正确未过期注册验证码及有效密码
THEN 系统 SHALL 创建账户、消耗验证码，并返回访问令牌、刷新令牌以及 `isNew` 为 true 的用户档案。

#### Scenario: 验证码错误或已过期

WHEN 用户提交不正确、已过期或已使用的注册验证码
THEN 系统 SHALL 返回 HTTP 400 及消息"验证码错误或已过期"，并 SHALL NOT 创建账户。

### Requirement: 邮箱地址规范化与唯一性

系统 SHALL 对邮箱地址大小写不敏感处理，并忽略首尾空白，同时 SHALL 每个规范化后的地址最多只对应一个账户。

#### Scenario: 大小写不敏感的重复邮箱

WHEN `alice@example.com` 已存在账户，且有人为 `Alice@Example.com` 请求注册验证码
THEN 系统 SHALL 返回 HTTP 409 及消息"该邮箱已注册"，并 SHALL NOT 发送验证码。

#### Scenario: 并发注册

WHEN 同一新邮箱的两个注册请求同时提交相同的有效验证码
THEN 恰好一个账户 SHALL 被创建，另一个请求 SHALL 失败，且 SHALL NOT 创建第二个账户。

#### Scenario: 格式错误的邮箱地址

WHEN 请求为一个格式不合法的字符串发送验证码
THEN 系统 SHALL 返回 HTTP 400，并 SHALL NOT 发送邮件。

### Requirement: 密码规则

系统 SHALL 要求密码长度为 8 到 64 个字符，且至少包含一个字母和一个数字。

#### Scenario: 密码过短

WHEN 用户以密码"abc1234"注册
THEN 系统 SHALL 返回 HTTP 400，说明密码至少需要 8 个字符，并 SHALL NOT 创建账户或消耗验证码。

#### Scenario: 密码不含数字

WHEN 用户以密码"abcdefghij"注册
THEN 系统 SHALL 返回 HTTP 400，说明密码必须同时包含字母和数字。

### Requirement: 密码存储

系统 SHALL 仅存储每个密码加盐的慢速单向哈希值，SHALL NOT 在任何 API 响应中存储、记录或返回明文密码或哈希值。

#### Scenario: 档案响应中不含凭证信息

WHEN 任何认证接口返回用户档案
THEN 档案 SHALL NOT 包含密码或其哈希值。

### Requirement: 新账户初始化

系统 SHALL 为新注册账户初始化默认设置、默认昵称（取邮箱地址 `@` 前的部分），以及 `billing/credit-account` 中定义的新用户点数礼包。

#### Scenario: 新用户点数仅赠送一次

WHEN 用户完成注册
THEN 账户 SHALL 恰好收到一次新用户点数礼包。

### Requirement: 注册时确认服务条款

在用户勾选同意《用户协议》和《隐私政策》之前，客户端 SHALL NOT 请求验证码或提交注册，且 SHALL 通过现有同意流程记录条款版本。"获取验证码"和"注册并登录"操作 SHALL 保持可点击状态而非置灰，以便始终告知用户操作未执行的原因。

#### Scenario: 未勾选协议

WHEN 注册表单已显示、协议复选框未勾选，且用户点击"获取验证码"或"注册并登录"
THEN 应用 SHALL NOT 发送任何请求，并 SHALL 显示消息"请先勾选同意《用户协议》和《隐私政策》"。

### Requirement: 操作应提示缺失或无效的输入

登录、注册和密码重置页面 SHALL NOT 在操作被点击后静默无响应：当必填输入缺失或无效时，应用 SHALL 不发送任何请求，并 SHALL 显示具体原因。

#### Scenario: 提交时输入无效

WHEN 用户点击提交操作时，邮箱地址格式无效、验证码不是 6 位数字，或密码不符合密码规则
THEN 应用 SHALL 显示发现的第一个问题（例如"请输入正确的邮箱地址"或"密码至少需要 8 位"），并 SHALL NOT 发送任何请求。
