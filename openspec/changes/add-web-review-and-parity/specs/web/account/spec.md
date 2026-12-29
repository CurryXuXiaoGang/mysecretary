## MODIFIED Requirements

### Requirement: 设置页
已登录用户点主页顶栏的昵称 SHALL 进入 `/settings`。页面 SHALL 显示点数余额和大约还能聊几条（并说明充值请用手机 App）、复盘入口（打开 `/review`，见 `web/review`）、昵称、秘书名字、两种头像、习惯文字、六项时间偏好、语言、插件入口（打开 `/plugins`，见 `web/plugins`，写明装了几个）、意见反馈、关于、两份协议、退出和注销。语音回复开关、日历权限 SHALL NOT 出现。

#### Scenario: 进入和返回
- **WHEN** 用户点昵称，再点返回
- **THEN** SHALL 先显示设置页，再回到主页

#### Scenario: 从设置页进插件
- **WHEN** 用户在设置页点「插件」，再点返回
- **THEN** SHALL 先显示插件列表，再回到设置页

#### Scenario: 还能聊多少
- **WHEN** 余额是 128 点的用户打开设置页
- **THEN** SHALL 看到「128 点」和「≈ 64 条 AI 回复」

### Requirement: 关于页
`/about` SHALL 介绍产品，只列网页上可用的功能，联系邮箱 SHALL 与用户协议里的一致，旁边 SHALL 有「复制」。

#### Scenario: 打开关于页
- **WHEN** 用户打开 `/about`
- **THEN** SHALL 看到产品介绍和 `support@curryxu.com`，点「复制」SHALL 得到这个邮箱

### Requirement: 注销账号
设置页的注销 SHALL 先弹确认，写明不可逆、清除什么、订单匿名保留。确认后网页 SHALL 直接调登录服务的注销接口（凭登录服务自己的刷新 Cookie，不是访问令牌），成功后跳登录页；返回 401 时 SHALL 先说明账号没有注销、要重新登录后再试，用户确认后跳登录页；其他失败 SHALL 提示并保持登录。

#### Scenario: 取消
- **WHEN** 在确认框点取消
- **THEN** SHALL NOT 发任何请求

#### Scenario: 登录已失效时注销
- **WHEN** 注销接口返回 401
- **THEN** SHALL 说明登录已失效、账号还没有注销，用户点「去登录」后 SHALL 跳登录页，账号 SHALL 仍然存在

#### Scenario: 确认注销
- **WHEN** 用户确认
- **THEN** SHALL 到登录页，原邮箱和密码 SHALL 无法登录
