## Purpose

为已登录用户提供个人资料查看与偏好设置管理能力，涵盖时区、作息时间、语音播报开关等影响助手规划行为的参数，以及账户注销功能。设置字段如何影响助手任务规划请参考对应的日程与对话规范，本规范仅描述 API 行为、字段定义、默认值及账户注销流程。

## Requirements

### Requirement: 获取当前用户信息
`GET /users/me` SHALL 返回已认证用户的以下字段：`id`、`nickname`、`avatarUrl`、`timezone`、`language`、`languageRev`、`assistantName`、`voiceReplyEnabled`、`nightSummaryTime`、`morningGreetingTime`、`sleepStartTime`、`sleepEndTime`、`workStartTime`、`workEndTime`、`createdAt`、`needsOnboarding`。`assistantName` SHALL 始终是当前生效的秘书名字；用户没起过名时的默认名，在返回的 `languageRev` 大于 0（账号选过语言）时 SHALL 按返回的 `language` 取，否则按请求语言取；`nickname` 没有时为 `null`；`createdAt` 是秘书资料的创建时间；`languageRev` 是账号语言的修改次数，0 表示账号没选过。响应 SHALL NOT 包含邮箱、密码摘要、`termsVersion`、`status` 等字段。

#### Scenario: 获取资料成功
- **WHEN** 已登录用户调用 `GET /users/me`
- **THEN** 系统 SHALL 返回 200 和上述字段

#### Scenario: 老账号的语言字段
- **WHEN** 语言功能上线前就存在的账号调用
- **THEN** `language` SHALL 为 `zh`

#### Scenario: 老账号的昵称为空
- **WHEN** 当年昵称被清空、之后没设过的账号调用
- **THEN** `nickname` SHALL 为 `null`

#### Scenario: 注册时填写的昵称
- **WHEN** 在 curryxu.com 注册时填了昵称「小明」的账号第一次调用
- **THEN** `nickname` SHALL 为「小明」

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
| `language` | 字符串，只能是 `zh` 或 `en`；旧版客户端用，只存秘书 | `zh` |
| `accountLanguage` | 字符串，只能是 `zh` 或 `en`；用户在语言入口的选择，写进账号 | 无（不单独存） |
| `nickname` | 字符串，须符合昵称规则 | 无（注册时填写） |
| `assistantName` | 字符串，须符合昵称规则 | 空（使用默认名） |
| `assistantAvatar` | 字符串，只能是预置秘书头像的编号 | 空（默认头像） |
| `userAvatar` | 字符串，只能是预置用户头像的编号 | 空（默认头像） |

`language` 或 `accountLanguage` 传入 `zh` 和 `en` 之外的值时 SHALL 返回 HTTP 400，且不修改任何字段；`nickname` 和 `accountLanguage` 出现在同一个请求里同样 SHALL 返回 HTTP 400。

`language` 只写秘书自己的资料，SHALL NOT 请求登录服务；账号选过语言时（`languageRev` 大于 0）SHALL 忽略它（仍返回 200）。`accountLanguage` SHALL 先用令牌本人的访问令牌请求登录服务 `POST /api/auth/language/sync`，成功后按返回的语言和次数更新本人资料（只在次数更大时写）；登录服务超时或出错时 SHALL 返回 HTTP 503，语言和同一请求的其他字段 SHALL 保持不变；登录服务返回 400 时 SHALL 原样返回 400。令牌不带 `language_rev`（登录服务是旧版或退回了旧版）时，`accountLanguage` SHALL 只写秘书的资料、不改次数，返回的资料里 `languageRev` SHALL 为 0（`GET /users/me` 同样），客户端据此只用本地语言。登录服务返回 400 之外的任何失败（含 401、403、404）都按"出错"处理。`nickname` 或 `assistantName` 不符合「昵称和秘书名字的规则」时 SHALL 返回 HTTP 400，且不修改任何字段（包括同一个请求里的其他字段）；`nickname` 传 `null` 同样 SHALL 返回 HTTP 400，昵称只能改成新的合格值，不能被清空。更新成功后 SHALL 返回 `{ success: true, user: <更新后的用户资料> }`，其中 `user` 的字段与 `GET /users/me` 的响应一致。

#### Scenario: 更新语音播报开关

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ voiceReplyEnabled: false }`
- **THEN** 系统 SHALL 将该用户的 `voice_reply_enabled` 更新为 `false` 并返回更新后的用户对象

#### Scenario: 仅传部分字段

- **WHEN** 用户只传入 `{ nightSummaryTime: "22:00" }`
- **THEN** 系统 SHALL 只更新 `night_summary_time`，其他字段保持不变

#### Scenario: 更新语言

- **WHEN** 账号没选过语言的用户调用 `PATCH /users/me/settings` 传入 `{ language: "en" }`
- **THEN** 系统 SHALL 将该用户的语言更新为 `en`，其他字段保持不变，并返回更新后的用户对象，SHALL NOT 请求登录服务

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

#### Scenario: 用户的选择写进账号
- **WHEN** 账号语言次数为 1 的用户传入 `{ accountLanguage: "en" }`，登录服务返回 `en`、次数 2
- **THEN** 返回的资料 SHALL 是 `language` 为 `en`、`languageRev` 为 2

#### Scenario: 旧版 App 盖不掉账号
- **WHEN** 账号选过 English 的用户，旧版 App 传入 `{ language: "zh" }`
- **THEN** 系统 SHALL 返回 200，语言 SHALL 仍是 `en`，SHALL NOT 请求登录服务

#### Scenario: 登录服务退回旧版
- **WHEN** 资料次数为 2 的用户带不含 `language_rev` 的令牌传入 `{ accountLanguage: "zh" }`
- **THEN** 秘书 SHALL 只改自己的语言，次数仍是 2，返回的 `languageRev` SHALL 为 0，SHALL NOT 请求登录服务

#### Scenario: 登录服务不可用
- **WHEN** 传入 `{ accountLanguage: "en", workStartTime: "10:00" }` 时登录服务超时
- **THEN** 系统 SHALL 返回 HTTP 503，语言和 `workStartTime` 都 SHALL 保持不变

### Requirement: 时区自动同步

客户端在每次登录或启动恢复会话后 SHALL 获取设备时区；若设备时区与服务端 `timezone` 字段不同，客户端 SHALL 自动调用 `PATCH /users/me/settings` 将 `timezone` 更新为设备时区，无需用户手动操作。

#### Scenario: 时区不一致时自动同步

- **WHEN** 应用启动，服务端 `timezone` 为 `Asia/Shanghai`，设备时区为 `America/New_York`
- **THEN** 客户端 SHALL 自动调用 `PATCH /users/me/settings` 传入 `{ timezone: "America/New_York" }`

### Requirement: 设置页面可操作的项目

设置页面 SHALL 允许用户通过时间选择器修改晨间问候时间、晚间总结时间、睡眠开始时间、睡眠结束时间、工作开始时间、工作结束时间，通过开关控件切换语音播报，以及通过语言入口选择界面语言（见 `user/language`）；每次修改 SHALL 立即调用 `PATCH /users/me/settings` 持久化。

#### Scenario: 修改晨间问候时间

- **WHEN** 用户在设置页面通过时间选择器将晨间问候时间改为 `08:30`
- **THEN** 系统 SHALL 调用 `PATCH /users/me/settings` 传入 `{ morningGreetingTime: "08:30" }` 并更新服务端

#### Scenario: 在设置页选择语言

- **WHEN** 用户在设置页的语言入口选择 English
- **THEN** 系统 SHALL 调用 `PATCH /users/me/settings` 传入 `{ accountLanguage: "en" }` 并更新服务端和账号

### Requirement: 已注销账号的数据补扫

系统 SHALL 每天 04:00（服务器时区 `Asia/Shanghai`）对所有 `status=2` 的账号重复执行上述个人数据清除，用来清掉本能力上线前就已注销的旧账号的数据，以及注销瞬间仍在写入的数据。重复执行 SHALL 没有副作用，SHALL NOT 影响正常账号和交易记录；有数据被清掉时 SHALL 在日志里记录清理了多少条。

#### Scenario: 清掉旧账号的残留数据

- **WHEN** 库里有一个本能力上线前注销的账号，仍有聊天消息和邮箱
- **THEN** 04:00 补扫之后，该账号的个人数据 SHALL 被清除，其订单和点数流水 SHALL 保留

#### Scenario: 注销瞬间仍在写入

- **WHEN** 用户注销时有一次聊天回复正在生成，并在注销完成后才写入最后一条助手消息
- **THEN** 下一次 04:00 补扫 SHALL 清除这条消息

#### Scenario: 没有可清除的数据

- **WHEN** 所有已注销账号都已清理干净
- **THEN** 补扫 SHALL 不改变任何数据，也 SHALL NOT 报错

### Requirement: 查看和清除助手记住的习惯

已登录用户 SHALL 能查看和清除助手通过 `update_user_habit` 记下的习惯文字。`GET /users/me/habit` SHALL 返回 `{ habit: string }`，没有习惯文字时 `habit` 为空字符串；`DELETE /users/me/habit` SHALL 清除当前用户的习惯文字并返回 HTTP 200 和 `{ success: true }`，对没有习惯文字的用户重复调用也 SHALL 成功且没有副作用。两个接口都 MUST 需要登录，并且 SHALL 只作用于当前用户自己的数据。设置页 SHALL 提供「助手记住的习惯」入口：有内容时显示全文并提供「清除」操作，没有内容时说明助手还没有记住任何习惯；清除失败时 SHALL 提示「清除失败，请稍后重试」并保留原内容。

#### Scenario: 查看习惯文字

- **WHEN** 助手已经为用户记下了习惯，用户请求 `GET /users/me/habit`
- **THEN** 系统 SHALL 返回 HTTP 200 和包含该习惯全文的 `habit`

#### Scenario: 没有习惯文字

- **WHEN** 助手还没有为用户记下任何习惯，用户请求 `GET /users/me/habit`
- **THEN** 系统 SHALL 返回 `habit` 为空字符串

#### Scenario: 清除习惯文字

- **WHEN** 用户调用 `DELETE /users/me/habit`
- **THEN** 系统 SHALL 清除该用户的习惯文字，随后的 `GET /users/me/habit` SHALL 返回空字符串

#### Scenario: 重复清除没有副作用

- **WHEN** 用户在已经没有习惯文字时再次调用 `DELETE /users/me/habit`
- **THEN** 系统 SHALL 返回 HTTP 200 和 `{ success: true }`，不报错

#### Scenario: 只能看到和清除自己的

- **WHEN** 用户 A 清除了自己的习惯文字，用户 B 也有习惯文字
- **THEN** 用户 B 的习惯文字 SHALL 保持不变，用户 A 请求 `GET /users/me/habit` SHALL NOT 看到用户 B 的内容

#### Scenario: 未登录不能访问

- **WHEN** 没有携带有效令牌调用 `GET /users/me/habit` 或 `DELETE /users/me/habit`
- **THEN** 系统 SHALL 返回 HTTP 401，且 SHALL NOT 清除任何数据

#### Scenario: 设置页清除失败

- **WHEN** 用户在设置页点击「清除」，请求失败
- **THEN** 客户端 SHALL 提示「清除失败，请稍后重试」，对话框里仍显示原来的习惯文字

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

### Requirement: 昵称和秘书名字的规则

昵称和秘书名字 SHALL 遵守同一套规则：保存前 SHALL 去掉首尾空白；去掉之后长度 SHALL 为 1 到 20 个字符（按字符计，一个汉字、一个字母各算 1 个），SHALL NOT 含换行或其他控制字符；中间的空格 SHALL 原样保留。名字 SHALL 允许重复，系统 SHALL NOT 要求唯一，也 SHALL NOT 用昵称登录或识别用户。不符合规则的名字 SHALL 被拒绝并返回 HTTP 400，SHALL NOT 被截断后保存。

#### Scenario: 首尾空白被去掉

- **WHEN** 用户提交的昵称是"  小明 "
- **THEN** 系统 SHALL 保存为"小明"

#### Scenario: 中间空格保留

- **WHEN** 用户提交的昵称是"小 明"
- **THEN** 系统 SHALL 保存为"小 明"

#### Scenario: 恰好 20 个字符

- **WHEN** 用户提交一个恰好 20 个字符的昵称
- **THEN** 系统 SHALL 接受并原样保存

#### Scenario: 超过 20 个字符

- **WHEN** 用户提交一个 21 个字符的昵称
- **THEN** 系统 SHALL 返回 HTTP 400，SHALL NOT 截断保存

#### Scenario: 只有空白

- **WHEN** 用户提交的昵称是"   "
- **THEN** 系统 SHALL 返回 HTTP 400

#### Scenario: 含换行

- **WHEN** 用户提交的秘书名字含换行符
- **THEN** 系统 SHALL 返回 HTTP 400

#### Scenario: 不同用户可以同名

- **WHEN** 用户 A 已经使用昵称"小明"，用户 B 也把昵称改成"小明"
- **THEN** 系统 SHALL 接受，两个账号 SHALL 互不影响

### Requirement: 秘书名字的默认值

用户没有设置过秘书名字时，系统 SHALL 使用默认名：请求语言为中文时是「小白」，为英文时是 `Xiaobai`（请求语言的取法见 `user/language`）。因此没有改过名字的用户切换语言后，秘书名字 SHALL 跟着换。用户设置过秘书名字后，系统 SHALL 始终使用用户填写的名字，SHALL NOT 随语言变化。

#### Scenario: 中文下的默认名

- **WHEN** 没有设置过秘书名字的用户在中文请求下调用 `GET /users/me`
- **THEN** 响应里的 `assistantName` SHALL 为"小白"

#### Scenario: 英文下的默认名

- **WHEN** 没有设置过秘书名字的用户在英文请求下调用 `GET /users/me`
- **THEN** 响应里的 `assistantName` SHALL 为 `Xiaobai`

#### Scenario: 设置过的名字不随语言变化

- **WHEN** 把秘书名字设置为"阿福"的用户在英文请求下调用 `GET /users/me`
- **THEN** 响应里的 `assistantName` SHALL 为"阿福"

### Requirement: 设置页修改昵称和秘书名字

「我的」页顶部显示的昵称 SHALL 可以点击，点击后弹出输入框修改昵称，输入框预填当前昵称（还没有昵称时为空）；昵称为空的账号 SHALL 在顶部显示「用户」，并 SHALL 同样可以点击。「助手设置」里 SHALL 有「秘书名字」入口，点击后弹出输入框，预填当前的秘书名字。输入框 SHALL 按「昵称和秘书名字的规则」在客户端校验，不合格时 SHALL 不发送请求并提示具体原因。保存时 SHALL 调用 `PATCH /users/me/settings`，成功后页面上的名字 SHALL 立即更新；失败时 SHALL 提示"保存失败，请稍后重试"，保留原来的名字，输入框 SHALL 保持打开以便重试。

#### Scenario: 修改昵称

- **WHEN** 用户点击「我的」页顶部的昵称，在输入框里改成"小红"并保存
- **THEN** 客户端 SHALL 调用 `PATCH /users/me/settings` 传入 `{ nickname: "小红" }`，成功后顶部 SHALL 立即显示"小红"

#### Scenario: 老账号第一次取昵称

- **WHEN** 一个昵称为空的账号打开「我的」页
- **THEN** 顶部 SHALL 显示"用户"，点击后输入框 SHALL 为空，保存合格的昵称后顶部 SHALL 显示这个昵称

#### Scenario: 修改秘书名字

- **WHEN** 用户在「助手设置」点击「秘书名字」，在输入框里改成"阿福"并保存
- **THEN** 客户端 SHALL 调用 `PATCH /users/me/settings` 传入 `{ assistantName: "阿福" }`，成功后「助手设置」里 SHALL 显示"阿福"

#### Scenario: 输入不合格时不发请求

- **WHEN** 用户在输入框里留空或只输入空格后点击保存
- **THEN** 客户端 SHALL NOT 发送任何请求，并 SHALL 提示"请输入名字"，输入框保持打开

#### Scenario: 保存失败

- **WHEN** 用户点击保存，请求失败
- **THEN** 客户端 SHALL 提示"保存失败，请稍后重试"，页面上的名字 SHALL 保持原样，输入框 SHALL 仍然打开

### Requirement: 头像选择跨设备同步
账号 SHALL 记录选中的秘书头像和用户头像（预置头像的编号）。`GET /users/me` 和切换测试账户的响应 SHALL 带 `assistantAvatar` 和 `userAvatar`，没选过为 `null`；`PATCH /users/me/settings` SHALL 接受这两个字段，不是预置编号时返回 HTTP 400 且不修改任何字段。App 在登录、启动和回到前台时，网页在打开和标签页重新可见时，SHALL 取账号上的选择。上传失败时手机 SHALL 保留本机选择并在下次同步时重试。账号上没有记录而手机本机有升级前的选择时，App SHALL 把它上传一次；测试账户 SHALL NOT 接收这种上传。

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

### Requirement: 注销在登录服务发起、秘书清除数据
注销 SHALL 由网页和 App 向登录服务发起，发起前 MUST 通过确认框二次确认（写明「此操作不可逆」、会清除的数据、订单匿名保留；其中 SHALL 写明博客上的点赞、收藏和评论也会删除，博客作者的文章和图片也会全部删除，想保留文章要先在博客退出写作；还 SHALL 写明上架到插件市场的插件也会停用，已经装了的人不能再使用），注销请求 SHALL 用刷新令牌认证，访问令牌 SHALL NOT 能注销账号。成功后 SHALL 清除本机登录信息并回到登录；秘书数据由随后的通知清除。秘书 SHALL NOT 再提供 `DELETE /users/me`。秘书收到注销通知后（见 `auth/account-events`）SHALL 在一个事务里：把资料状态置为已注销；清除聊天消息、任务、任务撤销历史、日历同步回执、批量排期日志、配额使用日志、反馈记录、插件安装记录与插件数据、第三方账号连接，以及资料上的昵称、秘书名字、头像和习惯文本；保留充值订单、点数流水和余额。测试账户 SHALL NOT 能被注销。

#### Scenario: 确认框写明插件市场
- **WHEN** 用户打开注销确认框
- **THEN** 博客作者那句之后、「此操作不可逆」之前 SHALL 是"您上架到插件市场的插件也会停用，已经装了的人不能再使用。"（英文界面为 "Plugins you listed in the plugin market will stop working too, and people who installed them can no longer use them."）

#### Scenario: 用户确认注销
- **WHEN** 用户在确认框确认
- **THEN** 客户端 SHALL 调用登录服务的注销接口，成功后回到登录

#### Scenario: 用户取消
- **WHEN** 用户取消
- **THEN** SHALL NOT 发任何请求

#### Scenario: 数据被清除、交易保留
- **WHEN** 秘书处理完一个有任务、聊天和订单的用户的注销通知
- **THEN** 任务和聊天 SHALL 不存在，订单和点数流水 SHALL 保留

#### Scenario: 不影响别人
- **WHEN** 用户 A 注销
- **THEN** 用户 B 的数据 SHALL 不变

#### Scenario: 注销发起失败
- **WHEN** 登录服务返回错误
- **THEN** 客户端 SHALL 提示失败并保持登录

#### Scenario: 测试账户
- **WHEN** 测试模式下打开设置页
- **THEN** SHALL NOT 提供注销入口

#### Scenario: 反馈记录
- **WHEN** 注销用户提交过反馈
- **THEN** 反馈记录 SHALL 被清除，已开出的 Issue 保持原样

#### Scenario: 清除失败整体回滚
- **WHEN** 清除中任一步失败
- **THEN** 账号状态和数据 SHALL 保持原样

#### Scenario: 注销后旧令牌
- **WHEN** 注销通知处理完后旧令牌访问
- **THEN** 系统 SHALL 返回 401

#### Scenario: 确认框提示博客内容
- **WHEN** 用户在 App 或网页打开注销确认框
- **THEN** SHALL 写明博客的点赞、收藏和评论会删除，作者的文章和图片也会删除，并说明想保留文章要先在博客退出写作

#### Scenario: 小屏大字号
- **WHEN** 用户在小屏手机上用放大的系统字号打开注销确认框
- **THEN** 提示 SHALL 能滚动看全，取消和确认按钮 SHALL 仍可点

### Requirement: 保存昵称以账号为准
`PATCH /users/me/settings` 带合格的 `nickname`、当前账户是本人的真实资料、且访问令牌带 `nickname_rev` 时，系统 SHALL 先用这个访问令牌请求登录服务 `POST /api/auth/nickname/sync`（不带 `ifRev`，最多等 5 秒），成功后只在返回的次数大于资料里记的次数时保存返回的昵称和次数；不大于时 SHALL NOT 改昵称和次数，这次请求仍然算成功。同一请求里的其他字段照常保存。登录服务的请求 SHALL 带上用户本次请求的语言。登录服务返回 400 时，系统 SHALL 以 400 把它的错误响应返回给客户端；超时、连不上、其他状态码或看不懂的响应 SHALL 返回 503。返回 400 或 503 时，这次请求里的任何字段 SHALL NOT 被保存。令牌没有 `nickname_rev` 时 SHALL 只保存在秘书。测试账户改昵称 SHALL 只保存在秘书，SHALL NOT 用任何人的令牌请求登录服务。已注销的资料 SHALL NOT 被写入昵称。

#### Scenario: 两边一起改
- **WHEN** 令牌带 `nickname_rev` 的用户把昵称改成「小红」，登录服务返回成功、次数 2
- **THEN** 响应里的昵称 SHALL 为「小红」，库里次数 SHALL 为 2

#### Scenario: 返回的次数不比库里大
- **WHEN** 资料次数已经是 3，登录服务对这次改名返回次数 2
- **THEN** 系统 SHALL 返回 200，昵称和次数 SHALL 保持库里的值，同一请求的其他字段 SHALL 照常保存

#### Scenario: 改完后旧令牌访问
- **WHEN** 「两边一起改」之后（库里次数 2），用户仍带次数 1、昵称「小明」的令牌访问
- **THEN** 昵称 SHALL 仍是「小红」

#### Scenario: 网页用 Cookie 改昵称
- **WHEN** 网页用登录 Cookie 改昵称
- **THEN** 系统 SHALL 用 Cookie 里的访问令牌以 `Authorization: Bearer` 请求登录服务

#### Scenario: 登录服务超时
- **WHEN** 请求带 `{ nickname: "小红", workStartTime: "10:00" }`，登录服务超过 5 秒没有响应
- **THEN** 系统 SHALL 返回 503，秘书里的昵称和 `workStartTime` SHALL 都不变

#### Scenario: 账号那边认为昵称不合规
- **WHEN** 登录服务返回 400
- **THEN** 系统 SHALL 返回 400，秘书里的昵称 SHALL 不变

#### Scenario: 秘书的规则先挡住
- **WHEN** 昵称不符合「昵称和秘书名字的规则」
- **THEN** 系统 SHALL 返回 400，SHALL NOT 请求登录服务

#### Scenario: 旧版登录服务
- **WHEN** 令牌没有 `nickname_rev` 的用户改昵称
- **THEN** 系统 SHALL 只保存在秘书，SHALL NOT 请求登录服务

#### Scenario: 测试账户改昵称
- **WHEN** 名单内用户带 `X-Test-Account: 1` 改昵称
- **THEN** 只有测试账户的昵称 SHALL 改变，SHALL NOT 向登录服务发任何请求

#### Scenario: 不改昵称的保存
- **WHEN** 请求不带 `nickname`
- **THEN** SHALL NOT 因保存设置请求登录服务，登录服务不可用时其他设置 SHALL 照常保存

### Requirement: 设置没存上时说明原因
在手机「我的」页改晨间问候、晚间总结、睡眠、工作的时间，或者开关语音播报，没有存上时，App SHALL 提示原因（沿用统一的错误提示），页面上 SHALL 仍显示原来的值；几次一起没存上的 SHALL 只提示一次。聊天页的喇叭没存上时 SHALL 翻回来，和「我的」页的开关一致。已经存上、只是随后重取资料失败的，SHALL NOT 提示没存上，页面上 SHALL 显示新的值。

#### Scenario: 没网时改问候时间
- **WHEN** 手机没有网，用户把晨间问候从 07:00 改成 08:30
- **THEN** SHALL 提示「网络连接失败，请检查网络后重试」，页面上 SHALL 仍是 07:00

#### Scenario: 存上以后断了网
- **WHEN** 用户把晨间问候改成 08:30，服务端存上了，紧接着断了网
- **THEN** 页面上 SHALL 是 08:30，SHALL NOT 提示失败
