## ADDED Requirements

### Requirement: 头像选择跨设备同步
账号 SHALL 记录选中的秘书头像和用户头像（预置头像的编号）。`GET /users/me` 和登录、注册、切换测试账户的响应 SHALL 带 `assistantAvatar` 和 `userAvatar`，没选过为 `null`；`PATCH /users/me/settings` SHALL 接受这两个字段，不是预置编号时返回 HTTP 400 且不修改任何字段。App 在登录、启动和回到前台时，网页在打开和标签页重新可见时，SHALL 取账号上的选择。上传失败时手机 SHALL 保留本机选择并在下次同步时重试。账号上没有记录而手机本机有升级前的选择时，App SHALL 把它上传一次；测试账户 SHALL NOT 接收这种上传。

#### Scenario: 手机改，电脑同步
- **WHEN** 用户在手机上换了秘书头像，之后打开网页
- **THEN** 网页 SHALL 显示新头像

#### Scenario: 电脑改，手机同步
- **WHEN** 用户在网页上换了自己的头像，之后手机 App 回到前台
- **THEN** App SHALL 显示新头像

#### Scenario: 升级前选过头像
- **WHEN** 手机上早已选过头像、账号上没有记录，用户升级 App 后打开
- **THEN** 账号 SHALL 记下手机上的选择，网页随后显示它

#### Scenario: 断网时更换
- **WHEN** 手机断网时换头像，之后恢复联网并回到前台
- **THEN** 账号 SHALL 记下这个选择，SHALL NOT 被账号上的旧值覆盖

#### Scenario: 测试账户不串头像
- **WHEN** 从自己的账户切到测试账户
- **THEN** SHALL 显示测试账户自己的头像（没选过为默认），测试账户 SHALL NOT 被写入我的选择

#### Scenario: 不认识的编号
- **WHEN** 请求把 `userAvatar` 设为 `abc`
- **THEN** 系统 SHALL 返回 HTTP 400

### Requirement: 关于页的联系邮箱
「关于」页的联系方式 SHALL 只列 `support@curryxu.com`，与用户协议一致，SHALL NOT 出现 `mysecretary.app` 域名的邮箱。

#### Scenario: 打开关于页
- **WHEN** 用户打开关于页
- **THEN** SHALL 看到 `support@curryxu.com`，SHALL NOT 看到 `feedback@mysecretary.app` 或 `business@mysecretary.app`

### Requirement: 保存设置的响应只含资料字段
`PATCH /users/me/settings` 响应里的 `user` SHALL 只包含资料字段（与 `GET /users/me` 相同），SHALL NOT 包含密码摘要、邮箱或其他内部字段。

#### Scenario: 保存任意设置
- **WHEN** 用户调用 `PATCH /users/me/settings` 保存任意一项设置
- **THEN** 响应里的 `user` SHALL NOT 含 `passwordHash` 和 `email`

## MODIFIED Requirements

### Requirement: 秘书头像

App SHALL 在「我的」页的「助手设置」分组里提供「秘书头像」入口，点开后以每行 4 个的网格列出 20 个预置头像：8 个西装款人像、4 个线条款人像、8 个中性款（3 个西装人像、1 个 App 品牌图标、4 个办公图标）。每个头像 SHALL 带名称，名称随当前界面语言显示中文或英文。用户选中某个头像并点「确认」后才生效；不点「确认」就关闭选择器，头像 SHALL 保持不变。

预置头像 SHALL 全部随 App 一起发布，显示和选择时 MUST NOT 联网下载，App SHALL NOT 提供上传、拍照或从相册选择自己图片的入口，断网时选择器同样可用。选择结果 SHALL 保存在账号上并在各设备间同步（见「头像选择跨设备同步」），断网时 SHALL 仍能选择并在本机立即生效；它 SHALL NOT 改变 `GET /users/me` 返回的 `avatarUrl`。

用户选中的头像 SHALL 在聊天页顶部、聊天里每条助手消息旁、「关于」页和「我的」页的「秘书头像」入口行同时显示，各处 SHALL 保持一致。用户从未选过时，App SHALL 显示默认头像，即第 1 个西装款人像。更换秘书头像 SHALL NOT 影响用户自己的头像。

#### Scenario: 全新安装显示默认头像

- **WHEN** 用户首次安装并登录，打开聊天页
- **THEN** 聊天页顶部和助手消息旁 SHALL 显示默认的第 1 个西装款人像，SHALL NOT 显示任何 emoji 形象的秘书头像

#### Scenario: 升级前选过旧头像的用户

- **WHEN** 一个升级前把秘书头像选成旧的 emoji（例如 🚀）的用户，升级后第一次打开 App
- **THEN** 各处 SHALL 显示默认头像，而不是任何旧 emoji；用户可以在「我的」页重新选择

#### Scenario: 选择并确认

- **WHEN** 用户在选择器里选中第 13 个头像并点「确认」
- **THEN** 聊天页顶部、助手消息旁、「关于」页和「我的」页入口行 SHALL 同时显示该头像，重启 App 后 SHALL 仍然是它

#### Scenario: 选中后不确认就关闭

- **WHEN** 用户在选择器里选中另一个头像，但没有点「确认」就关闭选择器
- **THEN** 秘书头像 SHALL 保持原来的样子

#### Scenario: 没有上传入口，断网也能选

- **WHEN** 手机处于断网状态，用户打开「秘书头像」选择器
- **THEN** 20 个头像 SHALL 全部正常显示并可选择，选择器里 SHALL NOT 出现上传、拍照或相册入口

#### Scenario: 名称随界面语言

- **WHEN** 用户把界面语言切换为英文，打开「秘书头像」选择器
- **THEN** 每个头像下方的名称 SHALL 为英文，且 SHALL NOT 含汉字；切回中文后 SHALL 显示中文名称

#### Scenario: 不影响用户自己的头像

- **WHEN** 用户更换秘书头像
- **THEN** 用户自己的头像（「我的」页顶部和用户消息旁）SHALL 保持不变

### Requirement: 用户头像

App SHALL 在「我的」页顶部显示用户自己的头像，点击后以每行 4 个的网格列出 12 个预置头像：4 个黑西装人像、4 个换了西装颜色的人像、4 个戴墨镜的人像，全部为圆形显示，背景全部是深色，和秘书头像的浅色底一眼能分开。每个头像 SHALL 带名称，名称随当前界面语言显示中文或英文。用户选中某个头像并点「确认」后才生效；不点「确认」就关闭选择器，头像 SHALL 保持不变。

预置头像 SHALL 全部随 App 一起发布，显示和选择时 MUST NOT 联网下载，App SHALL NOT 提供上传、拍照或从相册选择自己图片的入口，断网时选择器同样可用。选择结果 SHALL 保存在账号上并在各设备间同步（见「头像选择跨设备同步」），断网时 SHALL 仍能选择并在本机立即生效；它 SHALL NOT 改变 `GET /users/me` 返回的 `avatarUrl`。

用户选中的头像 SHALL 在「我的」页顶部和聊天里每条用户自己的消息旁同时显示，两处 SHALL 保持一致。用户从未选过时，App SHALL 显示默认头像，即第 1 个。更换用户头像 SHALL NOT 影响秘书头像。

#### Scenario: 全新安装显示默认头像

- **WHEN** 用户首次安装并登录，在聊天里发出一条消息
- **THEN** 「我的」页顶部和这条消息旁 SHALL 显示默认的第 1 个头像，SHALL NOT 显示任何 emoji 形象的用户头像

#### Scenario: 升级前选过旧头像的用户

- **WHEN** 一个升级前把自己的头像选成旧的 emoji（例如 🦊）的用户，升级后第一次打开 App
- **THEN** 各处 SHALL 显示默认头像，而不是任何旧 emoji；用户可以在「我的」页重新选择

#### Scenario: 选择并确认

- **WHEN** 用户在选择器里选中第 9 个头像并点「确认」
- **THEN** 「我的」页顶部和聊天里用户自己的消息旁 SHALL 同时显示该头像，重启 App 后 SHALL 仍然是它

#### Scenario: 选中后不确认就关闭

- **WHEN** 用户在选择器里选中另一个头像，但没有点「确认」就关闭选择器
- **THEN** 用户头像 SHALL 保持原来的样子

#### Scenario: 没有上传入口，断网也能选

- **WHEN** 手机处于断网状态，用户点开「我的」页顶部的头像
- **THEN** 12 个头像 SHALL 全部正常显示并可选择，选择器里 SHALL NOT 出现上传、拍照或相册入口

#### Scenario: 名称随界面语言

- **WHEN** 用户把界面语言切换为英文，打开用户头像选择器
- **THEN** 每个头像下方的名称 SHALL 为英文，且 SHALL NOT 含汉字；切回中文后 SHALL 显示中文名称

#### Scenario: 背景是深色

- **WHEN** 用户打开用户头像选择器
- **THEN** 12 个头像的背景 SHALL 全部是深色，不出现秘书头像那样的浅色粉彩底

#### Scenario: 不影响秘书头像

- **WHEN** 用户更换自己的头像
- **THEN** 秘书头像（聊天页顶部、助手消息旁、「关于」页和「我的」页的「秘书头像」入口行）SHALL 保持不变

### Requirement: 更新用户设置

`PATCH /users/me/settings` SHALL 接受以下可选字段（均为可选，仅传入字段会被更新）：

| 字段 | 类型 | 数据库默认值 |
|------|------|------------|
| `nightSummaryTime` | 时间字符串 | `21:00:00` |
| `morningGreetingTime` | 时间字符串 | `07:00:00` |
| `voiceReplyEnabled` | 布尔值 | `true` |
| `sleepStartTime` | 时间字符串 | `23:00` |
| `sleepEndTime` | 时间字符串 | `07:00` |
| `workStartTime` | 时间字符串 | `09:00` |
| `workEndTime` | 时间字符串 | `18:00` |
| `timezone` | 字符串 | `Asia/Shanghai` |
| `language` | 字符串，只能是 `zh` 或 `en` | `zh` |
| `nickname` | 字符串，须符合昵称规则 | 无（注册时填写） |
| `assistantName` | 字符串，须符合昵称规则 | 空（使用默认名） |
| `assistantAvatar` | 字符串，只能是预置秘书头像的编号 | 空（默认头像） |
| `userAvatar` | 字符串，只能是预置用户头像的编号 | 空（默认头像） |

`language` 传入 `zh` 和 `en` 之外的值时 SHALL 返回 HTTP 400，且不修改任何字段。`nickname` 或 `assistantName` 不符合「昵称和秘书名字的规则」时 SHALL 返回 HTTP 400，且不修改任何字段（包括同一个请求里的其他字段）；`nickname` 传 `null` 同样 SHALL 返回 HTTP 400，昵称只能改成新的合格值，不能被清空。更新成功后 SHALL 返回 `{ success: true, user: <更新后的用户资料> }`，其中 `user` 的字段与 `GET /users/me` 的响应一致。

#### Scenario: 更新语音播报开关

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ voiceReplyEnabled: false }`
- **THEN** 系统 SHALL 将该用户的 `voice_reply_enabled` 更新为 `false` 并返回更新后的用户对象

#### Scenario: 仅传部分字段

- **WHEN** 用户只传入 `{ nightSummaryTime: "22:00" }`
- **THEN** 系统 SHALL 只更新 `night_summary_time`，其他字段保持不变

#### Scenario: 更新语言

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ language: "en" }`
- **THEN** 系统 SHALL 将该用户的语言更新为 `en`，其他字段保持不变，并返回更新后的用户对象

#### Scenario: 不支持的语言

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ language: "fr" }`
- **THEN** 系统 SHALL 返回 HTTP 400，该用户的语言和其他字段 SHALL 保持不变

#### Scenario: 更新昵称

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ nickname: "  小明 " }`
- **THEN** 系统 SHALL 将昵称保存为"小明"，其他字段保持不变，并返回更新后的用户对象

#### Scenario: 昵称不合格

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ nickname: "   ", workStartTime: "10:00" }`
- **THEN** 系统 SHALL 返回 HTTP 400，昵称和 `workStartTime` 都 SHALL 保持不变

#### Scenario: 昵称不能被清空

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ nickname: null }`
- **THEN** 系统 SHALL 返回 HTTP 400，昵称 SHALL 保持不变

#### Scenario: 更新秘书名字

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ assistantName: "阿福" }`
- **THEN** 系统 SHALL 将秘书名字保存为"阿福"，并返回的用户对象里 `assistantName` 为"阿福"

#### Scenario: 秘书名字不合格

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ assistantName: "" }`
- **THEN** 系统 SHALL 返回 HTTP 400，秘书名字 SHALL 保持不变
