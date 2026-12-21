## MODIFIED Requirements

### Requirement: 注册需要已验证的邮箱

系统 SHALL 仅在请求同时携带邮箱地址、该地址对应的有效注册验证码、符合密码规则的密码，以及符合昵称规则的昵称（见 `user/profile-settings` 的「昵称和秘书名字的规则」）时，才创建账户。未经验证码验证的邮箱 SHALL NOT 对应任何账户。昵称和密码的校验 SHALL 先于验证码的消耗：昵称或密码不合格时，验证码 SHALL 保持可用。

#### Scenario: 注册成功

WHEN 用户提交邮箱、该邮箱对应的正确未过期注册验证码、有效密码及有效昵称
THEN 系统 SHALL 创建账户、消耗验证码，并返回访问令牌、刷新令牌以及 `isNew` 为 true 的用户档案，档案里的昵称 SHALL 是用户填写的昵称（已去掉首尾空白）。

#### Scenario: 验证码错误或已过期

WHEN 用户提交不正确、已过期或已使用的注册验证码
THEN 系统 SHALL 返回 HTTP 400 及消息"验证码错误或已过期"，并 SHALL NOT 创建账户。

#### Scenario: 没有带昵称

WHEN 注册请求里没有昵称，或昵称是空字符串、只有空白、超过 20 个字符、含换行
THEN 系统 SHALL 返回 HTTP 400，并 SHALL NOT 创建账户或消耗验证码。

#### Scenario: 旧版客户端不带昵称

WHEN 旧版 App 提交只有邮箱、验证码、密码的注册请求
THEN 系统 SHALL 返回 HTTP 400，并 SHALL NOT 创建账户或消耗验证码，用户更新 App 后用同一个验证码重试（验证码仍在有效期内）SHALL 可以成功。

### Requirement: 新账户初始化

系统 SHALL 为新注册账户初始化默认设置、昵称（取自注册请求里用户填写的昵称，去掉首尾空白后保存）、使用默认名的秘书名字，以及 `billing/credit-account` 中定义的新用户点数礼包。系统 SHALL NOT 从邮箱地址推导昵称。

#### Scenario: 新用户点数仅赠送一次

WHEN 用户完成注册
THEN 账户 SHALL 恰好收到一次新用户点数礼包。

#### Scenario: 昵称不取自邮箱

WHEN 用户用 `alice@example.com` 注册，昵称填写"小明"
THEN 账户昵称 SHALL 为"小明"，SHALL NOT 为 `alice`。

#### Scenario: 新账户用默认的秘书名字

WHEN 用户完成注册后调用 `GET /users/me`
THEN 响应里的 `assistantName` SHALL 是当前语言的默认名（见 `user/profile-settings` 的「秘书名字的默认值」）。

### Requirement: 操作应提示缺失或无效的输入

登录、注册和密码重置页面 SHALL NOT 在操作被点击后静默无响应：当必填输入缺失或无效时，应用 SHALL 不发送任何请求，并 SHALL 显示具体原因。注册表单 SHALL 有昵称输入框，昵称为必填，并 SHALL 按昵称规则在提交时校验；"获取验证码"SHALL NOT 要求先填写昵称。

#### Scenario: 提交时输入无效

WHEN 用户点击提交操作时，邮箱地址格式无效、验证码不是 6 位数字、昵称不合格，或密码不符合密码规则
THEN 应用 SHALL 按邮箱、验证码、昵称、密码的先后顺序显示发现的第一个问题（例如"请输入正确的邮箱地址"或"密码至少需要 8 位"；未勾选协议的提示仍然最先出现），并 SHALL NOT 发送任何请求。

#### Scenario: 注册时昵称为空

WHEN 用户在注册页其他输入都有效、昵称为空或只有空白时点击"注册并登录"
THEN 应用 SHALL 显示"请输入昵称"，并 SHALL NOT 发送任何请求。

#### Scenario: 注册时昵称太长

WHEN 用户在注册页其他输入都有效、昵称超过 20 个字符时点击"注册并登录"
THEN 应用 SHALL 显示"昵称最多 20 个字符"，并 SHALL NOT 发送任何请求。

#### Scenario: 获取验证码不要求昵称

WHEN 用户在注册页只填了邮箱、勾选了协议、昵称为空，点击"获取验证码"
THEN 应用 SHALL 照常请求验证码，SHALL NOT 提示昵称。
