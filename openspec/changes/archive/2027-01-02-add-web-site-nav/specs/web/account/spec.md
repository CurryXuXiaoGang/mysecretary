## MODIFIED Requirements

### Requirement: 设置页
已登录用户点第二行导航的「设置」SHALL 进入 `/settings`。页面 SHALL 显示点数余额和大约还能聊几条（这一行的行尾 SHALL 显示「充值」，英文 SHALL 显示「Top up」，点这一行任何位置都打开充值页 `/billing`，见 `web/billing`）、昵称、秘书名字、两种头像、习惯文字、六项时间偏好、语言、意见反馈、关于、两份协议、退出和注销。「目标与复盘」和「插件」在导航栏里，设置页 SHALL NOT 再列。语音回复开关、日历权限 SHALL NOT 出现。视口宽度不小于 900 像素时 SHALL 分两栏：左边点数、秘书头像名字习惯、反馈关于协议，右边时间和语言、提醒、退出和注销；更窄时单栏，顺序是先左后右。

#### Scenario: 进入和离开
- **WHEN** 用户点「设置」，再点「聊天与日历」或按浏览器后退
- **THEN** SHALL 先显示设置页，再回到主页

#### Scenario: 还能聊多少
- **WHEN** 余额是 128 点的用户打开设置页
- **THEN** SHALL 看到「128 点」和「≈ 64 条 AI 回复」

#### Scenario: 从余额进充值页
- **WHEN** 用户在设置页点余额那一行，再点返回
- **THEN** SHALL 先显示充值页，再回到设置页

#### Scenario: 看得出能充值
- **WHEN** 用户在电脑浏览器或手机浏览器打开设置页
- **THEN** 点数那一行的行尾 SHALL 有带浅主色底的「充值」，英文界面 SHALL 是「Top up」

#### Scenario: 进入和返回
- **WHEN** 用户点昵称，再点返回
- **THEN** SHALL 先显示设置页，再回到主页

#### Scenario: 从设置页进插件
- **WHEN** 用户在设置页要去插件列表
- **THEN** 设置页里 SHALL NOT 有「插件」这一行，点第二行的「插件」SHALL 显示插件列表

### Requirement: 修改资料和偏好
昵称和秘书名字的规则和失败处理 SHALL 与 `user/profile-settings` 一致：不合格不发请求并说明原因，失败保留原值。时间偏好改完 SHALL 立即保存，失败 SHALL 提示并恢复原值。语言选择 SHALL 立即生效并写进账号（`accountLanguage`）；写失败时页面保持刚选的语言、不补写，下次取到资料时以账号为准。

#### Scenario: 改昵称
- **WHEN** 用户把昵称改成「小红」并保存
- **THEN** 设置页 SHALL 显示「小红」

#### Scenario: 时间保存失败
- **WHEN** 改晨间问候时间时网络失败
- **THEN** SHALL 提示失败并显示原来的时间

#### Scenario: 在网页设置里换语言
- **WHEN** 用户在设置页把语言选成 English
- **THEN** 页面 SHALL 立即变英文，账号语言 SHALL 变为 `en`

### Requirement: 头像
网页 SHALL 提供与 App 相同的 20 个秘书头像和 12 个用户头像，选中并确认后生效，显示在聊天气泡、第二行导航（秘书头像，电脑宽度）、设置页和关于页。选择 SHALL 保存在账号上、与手机一致（见 `user/profile-settings` 的「头像选择跨设备同步」），保存失败 SHALL 提示并保留原头像；SHALL NOT 提供上传图片。

#### Scenario: 换秘书头像
- **WHEN** 用户选一个秘书头像并确认，刷新页面
- **THEN** 聊天里助手消息旁 SHALL 仍是这个头像

#### Scenario: 没选过
- **WHEN** 账号从没选过头像
- **THEN** SHALL 显示默认的第 1 个头像
