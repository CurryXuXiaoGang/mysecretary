## MODIFIED Requirements

### Requirement: 每位用户一个点数余额账户
系统 SHALL 为每个在秘书里有资料的用户维护唯一一个点数余额账户，以毫点精度存储（1 点数 = 1000 毫点）。赠送的 50 点 SHALL 在秘书第一次为该用户建资料时发放，且只发一次。

#### Scenario: 新用户账户初始化
- **WHEN** 新账号第一次访问秘书
- **THEN** 账户 SHALL 获赠 50 点（50,000 毫点）

#### Scenario: 防止重复赠送
- **WHEN** 同一新账号的首次请求并发到达
- **THEN** SHALL 只赠一次

#### Scenario: 老账号不重复赠
- **WHEN** 本变更上线前已有账户的用户访问
- **THEN** 余额 SHALL 不变
