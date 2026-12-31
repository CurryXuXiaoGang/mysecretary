## MODIFIED Requirements

### Requirement: 设置页
已登录用户点主页顶栏的昵称 SHALL 进入 `/settings`。页面 SHALL 显示点数余额和大约还能聊几条（这一行的行尾 SHALL 显示「充值」，英文 SHALL 显示「Top up」，点这一行任何位置都打开充值页 `/billing`，见 `web/billing`）、复盘入口（打开 `/review`，见 `web/review`）、昵称、秘书名字、两种头像、习惯文字、六项时间偏好、语言、插件入口（打开 `/plugins`，见 `web/plugins`，写明装了几个）、意见反馈、关于、两份协议、退出和注销。语音回复开关、日历权限 SHALL NOT 出现。

#### Scenario: 进入和返回
- **WHEN** 用户点昵称，再点返回
- **THEN** SHALL 先显示设置页，再回到主页

#### Scenario: 从设置页进插件
- **WHEN** 用户在设置页点「插件」，再点返回
- **THEN** SHALL 先显示插件列表，再回到设置页

#### Scenario: 还能聊多少
- **WHEN** 余额是 128 点的用户打开设置页
- **THEN** SHALL 看到「128 点」和「≈ 64 条 AI 回复」

#### Scenario: 从余额进充值页
- **WHEN** 用户在设置页点余额那一行，再点返回
- **THEN** SHALL 先显示充值页，再回到设置页

#### Scenario: 看得出能充值
- **WHEN** 用户在电脑浏览器或手机浏览器打开设置页
- **THEN** 点数那一行的行尾 SHALL 有带浅主色底的「充值」，英文界面 SHALL 是「Top up」
