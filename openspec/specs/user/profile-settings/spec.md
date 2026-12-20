## Purpose

为已登录用户提供个人资料查看与偏好设置管理能力，涵盖时区、作息时间、语音播报开关等影响助手规划行为的参数，以及账户注销功能。设置字段如何影响助手任务规划请参考对应的日程与对话规范，本规范仅描述 API 行为、字段定义、默认值及账户注销流程。

## Requirements

### Requirement: 获取当前用户信息

`GET /users/me` SHALL 返回已认证用户的以下字段：`id`、`nickname`、`avatarUrl`、`timezone`、`language`、`voiceReplyEnabled`、`nightSummaryTime`、`morningGreetingTime`、`sleepStartTime`、`sleepEndTime`、`workStartTime`、`workEndTime`、`createdAt`。响应 SHALL NOT 包含 `email`、`passwordHash`、`termsVersion`、`status` 等敏感或内部字段。

#### Scenario: 获取资料成功

- **WHEN** 已登录用户调用 `GET /users/me`
- **THEN** 系统 SHALL 返回 HTTP 200，响应体包含上述 13 个字段，不包含密码哈希等敏感字段

#### Scenario: 老账号的语言字段

- **WHEN** 一个在语言功能上线之前就存在的账号调用 `GET /users/me`
- **THEN** 响应里的 `language` SHALL 为 `zh`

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

`language` 传入 `zh` 和 `en` 之外的值时 SHALL 返回 HTTP 400，且不修改任何字段。更新成功后 SHALL 返回 `{ success: true, user: <更新后的完整用户对象> }`。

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
- **THEN** 系统 SHALL 调用 `PATCH /users/me/settings` 传入 `{ language: "en" }` 并更新服务端

### Requirement: 账户注销

`DELETE /users/me` SHALL 在同一个数据库事务内完成以下全部动作，要么全部成功，要么全部不生效：(1) 将当前用户的 `status` 置为 `2`（已注销）；(2) 清除该用户的个人数据：聊天消息、任务、任务撤销历史、日历同步回执、批量排期日志、配额使用日志、用户提交的反馈记录、该邮箱的验证码记录，以及账号上的邮箱、密码摘要、昵称、头像、习惯文本和旧的微信标识；(3) 保留充值订单、点数流水和点数余额，用于退款、开票和法律要求的交易记录保存。成功时 SHALL 返回 HTTP 200，响应体为 `{ success: true, message: '账户已注销，个人数据已清除' }`。注销后该账号已签发的令牌 SHALL 立即失效，且 SHALL NOT 能再登录；该邮箱 SHALL 被释放，可以重新注册为全新的账号。客户端在收到成功响应后 SHALL 清除本地所有 token 并跳转至登录页；注销前客户端 MUST 通过确认对话框（含文字"此操作不可逆"，并说明数据会被清除、订单记录会匿名保留）让用户二次确认。

#### Scenario: 用户确认注销

- **WHEN** 用户在确认对话框中点击"确认注销"
- **THEN** 系统 SHALL 调用 `DELETE /users/me`，服务端将 `status` 置为 `2` 并清除个人数据，客户端清除 token 并跳转至登录页

#### Scenario: 用户取消注销

- **WHEN** 用户在确认对话框中点击"取消"
- **THEN** 系统 SHALL 不发送任何请求，账户保持正常状态

#### Scenario: 注销后个人数据被清除

- **WHEN** 一个有聊天消息、任务、任务撤销历史、日历回执、批量日志、配额日志、习惯文本和未使用验证码的用户注销
- **THEN** 这些数据 SHALL 全部不存在，该用户行上的邮箱、密码摘要、昵称、头像、习惯文本和微信标识 SHALL 为空，`status` SHALL 为 `2`

#### Scenario: 注销后反馈记录被清除

- **WHEN** 一个提交过反馈（含尚未同步成 GitHub Issue 的）的用户注销
- **THEN** 该用户的反馈记录 SHALL 全部不存在，已经开出的 GitHub Issue SHALL 保持原样

#### Scenario: 只清除当前用户自己的数据

- **WHEN** 用户 A 注销，而用户 B 也有聊天消息、任务、任务撤销历史和订单
- **THEN** 用户 B 的所有数据 SHALL 保持不变

#### Scenario: 交易记录保留

- **WHEN** 一个有充值订单、点数流水和点数余额的用户注销
- **THEN** 这些订单、流水和余额 SHALL 原样保留，且已无法通过邮箱等信息关联到具体的人

#### Scenario: 注销后邮箱可以重新注册

- **WHEN** 用户注销后，有人用同一个邮箱注册
- **THEN** 系统 SHALL 创建一个全新的账号，新账号 SHALL NOT 看到旧账号的任何数据

#### Scenario: 注销账户后尝试登录

- **WHEN** 已注销账户（`status=2`）的用户尝试用原邮箱和密码登录
- **THEN** 系统 SHALL 返回 HTTP 401（登录被拒绝），且该账号所有已有令牌立即失效

#### Scenario: 清除失败时整体回滚

- **WHEN** 清除过程中任何一步失败
- **THEN** 账号状态和所有数据 SHALL 保持注销前的样子，系统 SHALL 返回错误，用户可以重试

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
