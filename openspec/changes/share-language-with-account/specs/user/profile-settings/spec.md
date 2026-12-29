## MODIFIED Requirements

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

### Requirement: 设置页面可操作的项目

设置页面 SHALL 允许用户通过时间选择器修改晨间问候时间、晚间总结时间、睡眠开始时间、睡眠结束时间、工作开始时间、工作结束时间，通过开关控件切换语音播报，以及通过语言入口选择界面语言（见 `user/language`）；每次修改 SHALL 立即调用 `PATCH /users/me/settings` 持久化。

#### Scenario: 修改晨间问候时间

- **WHEN** 用户在设置页面通过时间选择器将晨间问候时间改为 `08:30`
- **THEN** 系统 SHALL 调用 `PATCH /users/me/settings` 传入 `{ morningGreetingTime: "08:30" }` 并更新服务端

#### Scenario: 在设置页选择语言

- **WHEN** 用户在设置页的语言入口选择 English
- **THEN** 系统 SHALL 调用 `PATCH /users/me/settings` 传入 `{ accountLanguage: "en" }` 并更新服务端和账号
