## MODIFIED Requirements

### Requirement: 修改资料和偏好
昵称和秘书名字的规则和失败处理 SHALL 与 `user/profile-settings` 一致：不合格不发请求并说明原因，失败保留原值。时间偏好改完 SHALL 立即保存，失败 SHALL 提示并恢复原值。语言选择 SHALL 立即生效并写进账号（`accountLanguage`）；写失败时页面保持刚选的语言、不补写，下次取到资料时以账号为准。

#### Scenario: 改昵称
- **WHEN** 用户把昵称改成「小红」并保存
- **THEN** 设置页和主页顶栏 SHALL 显示「小红」

#### Scenario: 时间保存失败
- **WHEN** 改晨间问候时间时网络失败
- **THEN** SHALL 提示失败并显示原来的时间

#### Scenario: 在网页设置里换语言
- **WHEN** 用户在设置页把语言选成 English
- **THEN** 页面 SHALL 立即变英文，账号语言 SHALL 变为 `en`
