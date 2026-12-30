## MODIFIED Requirements

### Requirement: 设置页
已登录用户点主页顶栏的昵称 SHALL 进入 `/settings`。页面 SHALL 显示点数余额（并说明充值请用手机 App）、昵称、秘书名字、两种头像、习惯文字、六项时间偏好、语言、插件入口（打开 `/plugins`，见 `web/plugins`）、意见反馈、关于、两份协议、退出和注销。语音回复开关、日历权限 SHALL NOT 出现。

#### Scenario: 进入和返回
- **WHEN** 用户点昵称，再点返回
- **THEN** SHALL 先显示设置页，再回到主页

#### Scenario: 从设置页进插件
- **WHEN** 用户在设置页点「插件」，再点返回
- **THEN** SHALL 先显示插件列表，再回到设置页
