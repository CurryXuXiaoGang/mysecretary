## MODIFIED Requirements

### Requirement: 获取当前用户信息

`GET /users/me` SHALL 返回已认证用户的以下字段：`id`、`nickname`、`avatarUrl`、`timezone`、`language`、`assistantName`、`voiceReplyEnabled`、`nightSummaryTime`、`morningGreetingTime`、`sleepStartTime`、`sleepEndTime`、`workStartTime`、`workEndTime`、`createdAt`。`assistantName` SHALL 始终是当前生效的秘书名字，不会为空（见「秘书名字的默认值」）；`nickname` 在用户还没有设置昵称时为 `null`。响应 SHALL NOT 包含 `email`、`passwordHash`、`termsVersion`、`status` 等敏感或内部字段。

#### Scenario: 获取资料成功

- **WHEN** 已登录用户调用 `GET /users/me`
- **THEN** 系统 SHALL 返回 HTTP 200，响应体包含上述 14 个字段，不包含密码哈希等敏感字段

#### Scenario: 老账号的语言字段

- **WHEN** 一个在语言功能上线之前就存在的账号调用 `GET /users/me`
- **THEN** 响应里的 `language` SHALL 为 `zh`

#### Scenario: 老账号的昵称为空

- **WHEN** 一个在本能力上线之前注册的账号调用 `GET /users/me`
- **THEN** 响应里的 `nickname` SHALL 为 `null`，该账号之前由系统自动取的昵称 SHALL 不再存在

#### Scenario: 注册时填写的昵称

- **WHEN** 一个注册时填写了昵称"小明"的账号调用 `GET /users/me`
- **THEN** 响应里的 `nickname` SHALL 为"小明"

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

`language` 传入 `zh` 和 `en` 之外的值时 SHALL 返回 HTTP 400，且不修改任何字段。`nickname` 或 `assistantName` 不符合「昵称和秘书名字的规则」时 SHALL 返回 HTTP 400，且不修改任何字段（包括同一个请求里的其他字段）；`nickname` 传 `null` 同样 SHALL 返回 HTTP 400，昵称只能改成新的合格值，不能被清空。更新成功后 SHALL 返回 `{ success: true, user: <更新后的完整用户对象> }`。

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

### Requirement: 账户注销

`DELETE /users/me` SHALL 在同一个数据库事务内完成以下全部动作，要么全部成功，要么全部不生效：(1) 将当前用户的 `status` 置为 `2`（已注销）；(2) 清除该用户的个人数据：聊天消息、任务、任务撤销历史、日历同步回执、批量排期日志、配额使用日志、用户提交的反馈记录、该邮箱的验证码记录，以及账号上的邮箱、密码摘要、昵称、秘书名字、头像、习惯文本和旧的微信标识；(3) 保留充值订单、点数流水和点数余额，用于退款、开票和法律要求的交易记录保存。成功时 SHALL 返回 HTTP 200，响应体为 `{ success: true, message: '账户已注销，个人数据已清除' }`。注销后该账号已签发的令牌 SHALL 立即失效，且 SHALL NOT 能再登录；该邮箱 SHALL 被释放，可以重新注册为全新的账号。客户端在收到成功响应后 SHALL 清除本地所有 token 并跳转至登录页；注销前客户端 MUST 通过确认对话框（含文字"此操作不可逆"，并说明数据会被清除、订单记录会匿名保留）让用户二次确认。

#### Scenario: 用户确认注销

- **WHEN** 用户在确认对话框中点击"确认注销"
- **THEN** 系统 SHALL 调用 `DELETE /users/me`，服务端将 `status` 置为 `2` 并清除个人数据，客户端清除 token 并跳转至登录页

#### Scenario: 用户取消注销

- **WHEN** 用户在确认对话框中点击"取消"
- **THEN** 系统 SHALL 不发送任何请求，账户保持正常状态

#### Scenario: 注销后个人数据被清除

- **WHEN** 一个有聊天消息、任务、任务撤销历史、日历回执、批量日志、配额日志、习惯文本、自定义秘书名字和未使用验证码的用户注销
- **THEN** 这些数据 SHALL 全部不存在，该用户行上的邮箱、密码摘要、昵称、秘书名字、头像、习惯文本和微信标识 SHALL 为空，`status` SHALL 为 `2`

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

## ADDED Requirements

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
