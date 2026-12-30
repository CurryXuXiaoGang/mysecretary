## ADDED Requirements

### Requirement: 回答插件的提问

带 `{ "type": "plugin", "pluginId": "…" }` 的消息，表示用户在回答这个插件到点问的那句话。这个插件是用户自己建的、装着的，并且设了到点提醒时，服务端 SHALL 先把问的那句话存成一条秘书消息，再存用户的消息，两条在聊天记录里挨着；问的那句话 SHALL 取自插件现在的设置，SHALL NOT 采信客户端带来的文字。存这句话 SHALL NOT 扣点。

服务端 SHALL 告诉助手：上一句是到点提醒替哪个插件问的，按用户的时区算是哪一天几点问的。助手 SHALL 直接用这个插件的能力去办，SHALL NOT 再问是哪个插件、要记什么；用户没说是哪一天的，SHALL 记到提醒响的那一天，那一天不是今天时 SHALL 在回复里说明；用户说没有、跳过、不记时 SHALL NOT 记；用户说的明显是别的事时，SHALL 照平常处理。只提醒、没有能力的插件，助手 SHALL 只回一句，SHALL NOT 建任务，也 SHALL NOT 说记下了。

插件不存在、不是这个用户的、没有安装或者没有设提醒时，SHALL 当作普通消息处理，SHALL NOT 存问的那句话，SHALL NOT 返回错误。余额不够或者格式不合法时 SHALL NOT 保存任何消息。

#### Scenario: 只回一个数

- **WHEN** 体重插件到点问了"今天体重多少？"，用户带着这个上下文发送"62.4"
- **THEN** 助手 SHALL 把 62.4 记进体重插件，聊天记录里 SHALL 依次是秘书的"今天体重多少？"、用户的"62.4"和秘书的回复

#### Scenario: 过了零点才回

- **WHEN** 插件每天 23:30 问一次，用户在第二天 0 点 10 分回答"做了 20 个"，没说是哪天
- **THEN** 这条 SHALL 记到前一天，回复 SHALL 说明记到了哪一天

#### Scenario: 今天没有

- **WHEN** 体重插件到点问了，用户回"今天没称"
- **THEN** 助手 SHALL NOT 记任何东西，SHALL 简单回一句

#### Scenario: 说的是别的事

- **WHEN** 体重插件到点问了，用户回"明天下午三点开会"
- **THEN** 助手 SHALL 照平常创建这条任务，SHALL NOT 往体重插件里记东西

#### Scenario: 用提醒写周报

- **WHEN** 周报助手到点问了"这周干了什么？"，用户回了一段这周做的事
- **THEN** 助手 SHALL 把这段话交给周报助手写成周报

#### Scenario: 插件已经删了

- **WHEN** 用户发送的 `pluginId` 是一个已经删除的插件，或者别人的插件
- **THEN** 系统 SHALL 照普通消息回复，聊天记录里 SHALL NOT 多出问的那句话，SHALL NOT 泄露别人有没有这个插件

#### Scenario: 换一台设备也看得到

- **WHEN** 用户在手机上回答了提醒，之后用浏览器打开网页版
- **THEN** 聊天记录里 SHALL 有问的那句话和用户的回答

## MODIFIED Requirements

### Requirement: 聊天请求可以附带页面上下文

`POST /chat/messages` 的请求体 SHALL 接受可选字段 `context`，取值只有三种：`{ "type": "calendar", "date": "YYYY-MM-DD" }` 表示用户正在日历页查看这一天；`{ "type": "task", "taskId": "<编号>" }` 表示用户正在任务详情页查看这条任务，编号为 1 到 18 位数字的字符串；`{ "type": "plugin", "pluginId": "<插件编号>" }` 表示用户在回答这个插件到点问的那句话（见「回答插件的提问」），编号是 1 到 40 个小写字母、数字和连字符。没有 `context` 的消息（聊天页发送的）SHALL 与引入本功能之前完全一样地处理。`context` 的格式不合法时——`type` 不是上述三种之一、缺少对应的字段、`date` 不是真实存在的日期、`taskId` 不是 1 到 18 位数字、`pluginId` 不合格——服务端 SHALL 返回 HTTP 400，并且 SHALL NOT 保存这条用户消息、SHALL NOT 调用模型、SHALL NOT 扣点。带 `context` 的消息 SHALL 和普通消息一样先检查点数余额、按回复的输出量扣点，SHALL NOT 因为带了上下文而额外扣点。

#### Scenario: 带日历上下文的消息被正常处理

- **WHEN** 认证用户发送 `{ "content": "把这天的会议挪到下午", "context": { "type": "calendar", "date": "2026-12-22" } }`
- **THEN** 系统 SHALL 保存这条用户消息并以 SSE 流式返回助手的回复

#### Scenario: 不带上下文时行为不变

- **WHEN** 认证用户从聊天页发送 `{ "content": "明天下午三点开会" }`，没有 `context`
- **THEN** 系统 SHALL 与引入本功能之前一样处理，助手可见的提示词里 SHALL NOT 出现任何与页面上下文有关的内容

#### Scenario: 格式不合法的上下文被拒绝

- **WHEN** 认证用户发送的 `context` 为 `{ "type": "calendar", "date": "2026-02-30" }`、`{ "type": "task", "taskId": "abc" }`、`{ "type": "calendar" }` 或 `{ "type": "somewhere" }` 之一
- **THEN** 系统 SHALL 返回 HTTP 400，聊天记录里 SHALL NOT 新增这条用户消息，模型 SHALL NOT 被调用，用户余额 SHALL 不变

#### Scenario: 带上下文的消息同样检查余额

- **WHEN** 点数余额为零的用户发送带合法 `context` 的消息
- **THEN** 系统 SHALL 与不带 `context` 时一样拒绝（HTTP 402，客户端收到点数不足的流错误事件），模型 SHALL NOT 被调用

#### Scenario: 带上下文不额外扣点

- **WHEN** 用户发送带 `context` 的消息，回复完成时输出量为 3000 个 token
- **THEN** 系统 SHALL 只按回复的输出量扣点（与 `chat/quota-check` 一致），SHALL NOT 因上下文额外扣点

### Requirement: 页面上下文只作用于这一轮，不进聊天记录

页面上下文 SHALL 只在处理这一条消息的这一轮对话里提供给助手。保存的用户消息内容 SHALL 恰好是请求里的 `content`；回答插件的提问时，问的那句话另存成一条秘书消息（见「回答插件的提问」），除此之外保存的助手消息 SHALL 只包含助手的回复；之后各轮对话从聊天记录里 SHALL NOT 看到这次的页面上下文。系统 SHALL NOT 为保存页面上下文新增数据库字段或表。

#### Scenario: 聊天记录里只有用户说的话

- **WHEN** 用户在详情页带任务上下文发送「改到 16 点」，回复完成
- **THEN** 聊天记录里这条用户消息的内容 SHALL 恰好是「改到 16 点」，拉取聊天历史得到的任何一条消息 SHALL NOT 含有上下文里的任务清单文字

#### Scenario: 下一轮不继承上一轮的上下文

- **WHEN** 用户在日历页带日历上下文发送一条消息，随后从聊天页发送一条不带 `context` 的消息
- **THEN** 第二轮助手可见的提示词 SHALL NOT 含有第一轮的页面上下文
