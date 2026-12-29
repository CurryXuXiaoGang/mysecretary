## ADDED Requirements

### Requirement: 测试账户的语言跟主人的账号
语言算"这个人的"，不算测试账户的。进入测试账户的每次请求，系统 SHALL 让测试账户的语言和修改次数等于发起人本人的；`GET /users/me` SHALL 返回这两个值。在测试账户里做语言选择（`accountLanguage`）SHALL 用发起人本人的访问令牌写到发起人的账号，成功后本人和测试账户的资料 SHALL 一起更新。这一点和昵称不同：测试账户的昵称 SHALL NOT 读写账号，测试账户的其他资料和数据照旧和主人分开。清空测试账户 SHALL NOT 改变语言。

#### Scenario: 切进测试账户语言不跳
- **WHEN** 主人账号选了 English，测试账户里存的还是中文，主人切到测试账户
- **THEN** 返回的 `language` SHALL 为 `en`

#### Scenario: 在测试账户里切语言
- **WHEN** 主人在测试账户里选中文
- **THEN** 主人的账号语言 SHALL 变为 `zh`，切回本人账户 SHALL 是中文

#### Scenario: 测试账户昵称仍不碰账号
- **WHEN** 主人在测试账户里改昵称
- **THEN** 主人账号的昵称 SHALL 不变
