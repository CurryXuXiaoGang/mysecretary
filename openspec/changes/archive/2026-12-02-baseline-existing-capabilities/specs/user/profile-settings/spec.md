## Purpose

为已登录用户提供个人资料查看与偏好设置管理能力，涵盖时区、作息时间、语音播报开关等影响助手规划行为的参数，以及账户注销功能。设置字段如何影响助手任务规划请参考对应的日程与对话规范，本规范仅描述 API 行为、字段定义、默认值及账户注销流程。

## ADDED Requirements

### Requirement: 获取当前用户信息

`GET /users/me` SHALL 返回已认证用户的以下字段：`id`、`nickname`、`avatarUrl`、`timezone`、`voiceReplyEnabled`、`nightSummaryTime`、`morningGreetingTime`、`sleepStartTime`、`sleepEndTime`、`workStartTime`、`workEndTime`、`createdAt`。响应 SHALL NOT 包含 `email`、`passwordHash`、`termsVersion`、`status` 等敏感或内部字段。

#### Scenario: 获取资料成功

- **WHEN** 已登录用户调用 `GET /users/me`
- **THEN** 系统 SHALL 返回 HTTP 200，响应体包含上述 12 个字段，不包含密码哈希等敏感字段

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

更新成功后 SHALL 返回 `{ success: true, user: <更新后的完整用户对象> }`。

#### Scenario: 更新语音播报开关

- **WHEN** 用户调用 `PATCH /users/me/settings` 传入 `{ voiceReplyEnabled: false }`
- **THEN** 系统 SHALL 将该用户的 `voice_reply_enabled` 更新为 `false` 并返回更新后的用户对象

#### Scenario: 仅传部分字段

- **WHEN** 用户只传入 `{ nightSummaryTime: "22:00" }`
- **THEN** 系统 SHALL 只更新 `night_summary_time`，其他字段保持不变

### Requirement: 时区自动同步

客户端在每次登录或启动恢复会话后 SHALL 获取设备时区；若设备时区与服务端 `timezone` 字段不同，客户端 SHALL 自动调用 `PATCH /users/me/settings` 将 `timezone` 更新为设备时区，无需用户手动操作。

#### Scenario: 时区不一致时自动同步

- **WHEN** 应用启动，服务端 `timezone` 为 `Asia/Shanghai`，设备时区为 `America/New_York`
- **THEN** 客户端 SHALL 自动调用 `PATCH /users/me/settings` 传入 `{ timezone: "America/New_York" }`

### Requirement: 设置页面可操作的项目

设置页面 SHALL 允许用户通过时间选择器修改晨间问候时间、晚间总结时间、睡眠开始时间、睡眠结束时间、工作开始时间、工作结束时间，以及通过开关控件切换语音播报；每次修改 SHALL 立即调用 `PATCH /users/me/settings` 持久化。

#### Scenario: 修改晨间问候时间

- **WHEN** 用户在设置页面通过时间选择器将晨间问候时间改为 `08:30`
- **THEN** 系统 SHALL 调用 `PATCH /users/me/settings` 传入 `{ morningGreetingTime: "08:30" }` 并更新服务端

### Requirement: 账户注销

`DELETE /users/me` SHALL 将当前用户的 `status` 字段更新为 `2`（已注销），并返回 HTTP 200，响应体为 `{ success: true, message: '账户已注销，数据将在30天内清除' }`。注销后该账号已签发的令牌 SHALL 立即失效，且 SHALL NOT 能再登录。客户端在收到成功响应后 SHALL 清除本地所有 token 并跳转至登录页。注销前客户端 MUST 通过确认对话框（含文字"此操作不可逆"）让用户二次确认。

说明：这里只记录当前实现——注销只是停用账号，数据并没有被自动清除，也没有清除任务；响应里的「30 天」和隐私政策里的「15 个工作日」都还没有兑现，见本变更 design.md 的「已知差距」。

#### Scenario: 用户确认注销

- **WHEN** 用户在确认对话框中点击"确认注销"
- **THEN** 系统 SHALL 调用 `DELETE /users/me`，服务端将 `status` 置为 `2`，客户端清除 token 并跳转至登录页

#### Scenario: 用户取消注销

- **WHEN** 用户在确认对话框中点击"取消"
- **THEN** 系统 SHALL 不发送任何请求，账户保持正常状态

#### Scenario: 注销账户后尝试登录

- **WHEN** 已注销账户（`status=2`）的用户尝试用原邮箱和密码登录
- **THEN** 系统 SHALL 返回 HTTP 401（登录被拒绝），且该账号所有已有令牌立即失效
