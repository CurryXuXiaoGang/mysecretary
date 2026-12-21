## MODIFIED Requirements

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

### Requirement: 设置页面可操作的项目

设置页面 SHALL 允许用户通过时间选择器修改晨间问候时间、晚间总结时间、睡眠开始时间、睡眠结束时间、工作开始时间、工作结束时间，通过开关控件切换语音播报，以及通过语言入口选择界面语言（见 `user/language`）；每次修改 SHALL 立即调用 `PATCH /users/me/settings` 持久化。

#### Scenario: 修改晨间问候时间

- **WHEN** 用户在设置页面通过时间选择器将晨间问候时间改为 `08:30`
- **THEN** 系统 SHALL 调用 `PATCH /users/me/settings` 传入 `{ morningGreetingTime: "08:30" }` 并更新服务端

#### Scenario: 在设置页选择语言

- **WHEN** 用户在设置页的语言入口选择 English
- **THEN** 系统 SHALL 调用 `PATCH /users/me/settings` 传入 `{ language: "en" }` 并更新服务端
