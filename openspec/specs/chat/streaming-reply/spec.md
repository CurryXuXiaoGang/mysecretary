## Purpose

描述用户发送一条聊天消息、服务端通过 SSE 流式返回 AI 回复的完整链路：端点协议、帧格式与类型约定、流终止与错误规范、消息持久化内容、历史记录分页拉取方式，以及客户端依赖的流解析与渲染行为。服务对象为安卓/iOS Flutter 客户端的普通注册用户。额度扣减与余额校验由 openspec/specs/chat/quota-check 和 openspec/specs/billing/credit-account 单独规定，本规范不重复。

## Requirements

### Requirement: 发送消息端点与 SSE 帧格式

客户端 SHALL 向 `POST /chat/messages` 提交 `{content: string, inputType?: number, context?: object}`（content 最长 500 字符，inputType 1=文字 2=语音转文字，缺省为 1，context 是可选的页面上下文，格式和含义见 `chat/page-context`，缺省表示没有页面上下文），服务端 SHALL 以 `Content-Type: text/event-stream` 响应，并按以下五种帧类型推送数据：

- `{type: "text", content: string}` — AI 文本片段，客户端累加展示
- `{type: "status", message: string}` — 进度提示，告诉用户助手正在做什么（目前只在联网搜索开始时下发，如「正在联网查资料（消耗 15 点）…」）；它不是回复内容，SHALL NOT 存入聊天记录，也 SHALL NOT 计入扣点的输出量
- `{type: "tool_result", tool: string, result: string}` — 工具调用结果（图像工具当前已停用，结果占位字符串为 `[已拍摄照片]`；联网搜索只给一句占位说明，见 `chat/llm-tools`）
- `{type: "done", outputTokens: number}` — 流结束，携带输出 token 数
- `{type: "error", message?: string, code?: string}` — 错误终止

每帧遵循 SSE 规范：`data: <JSON>\n\n`。

#### Scenario: 正常文本回复流

- **WHEN** 用户发送一条余额充足的消息
- **THEN** 服务端 SHALL 先后推送一个或多个 `type: "text"` 帧，最后推送一个 `type: "done"` 帧，然后关闭流

#### Scenario: 包含工具调用的回复

- **WHEN** 模型在回复过程中调用了工具
- **THEN** 服务端 SHALL 在工具执行后推送 `type: "tool_result"` 帧，之后继续推送 `type: "text"` 帧，直至以 `type: "done"` 结束

#### Scenario: 联网搜索开始时下发状态帧

- **WHEN** 模型调用 `web_search`，系统开始执行这次搜索
- **THEN** 服务端 SHALL 在向搜索服务发请求之前推送一个 `type: "status"` 帧，message 里写明正在联网查资料以及本次将消耗的点数，随后在搜索结束后推送该工具的 `tool_result` 帧

#### Scenario: 状态帧不进聊天记录

- **WHEN** 一次对话里服务端推送过 `type: "status"` 帧，并以 `type: "done"` 结束
- **THEN** 存入聊天记录的助手消息 SHALL 只包含 `type: "text"` 帧的内容，SHALL NOT 包含状态帧的文字

#### Scenario: 带页面上下文的消息同样流式回复

- **WHEN** 客户端提交带有合法 `context` 的消息
- **THEN** 服务端 SHALL 与不带 `context` 时一样以 SSE 推送 `text`、`tool_result`、`done` 等帧，任何帧里 SHALL NOT 回显 `context` 的内容

### Requirement: 心跳保活

服务端 SHALL 在 SSE 连接建立后，每隔 2 秒向响应流写入一条 SSE 注释行（`: \n\n`），直至流关闭，以防止 ngrok 或移动端 HTTP 客户端因静默超时断连。

#### Scenario: 长时间等待工具结果

- **WHEN** 工具执行耗时超过 2 秒而尚未返回结果
- **THEN** 服务端 SHALL 在此期间持续发送心跳注释，客户端不应因静默超时断开连接

---

### Requirement: 流终止与错误规范

流 SHALL 在且仅在以下情形之一时终止：（1）模型返回无工具调用的文本响应（正常终止，推送 `type: "done"`）；（2）工具轮次达到上限（见 llm-tools 规范，推送 `type: "done"` 且 outputTokens 为 0）；（3）发生错误（推送 `type: "error"` 后关闭）。服务端 MUST 在 `finally` 块中调用 `res.end()` 确保流总被关闭。

#### Scenario: 余额不足错误

- **WHEN** 预检余额为零，服务端抛出 HTTP 402
- **THEN** 服务端 SHALL 推送 `{type: "error", code: "insufficient_credits"}` 然后关闭流；客户端 SHALL 将 errorCode 设为 `insufficient_credits` 并显示余额不足横幅

#### Scenario: 通用 LLM 错误

- **WHEN** LLM 调用抛出非 402 异常
- **THEN** 服务端 SHALL 推送 `{type: "error", message: "LLM 服务调用失败，请稍后重试"}` 然后关闭流

#### Scenario: 权限异常

- **WHEN** 服务端抛出 ForbiddenException
- **THEN** 服务端 SHALL 推送 `{type: "error", message: <异常消息>}` 然后关闭流

---

### Requirement: 消息持久化

用户消息和助手消息 SHALL 分别持久化到 `chat_messages` 表，字段如下：

| 字段 | 用户消息 | 助手消息 |
|------|---------|---------|
| role | 1 | 2 |
| content | 请求中的 content | 完整 AI 回复文本 |
| inputType | 请求中的 inputType（1 或 2） | 固定为 1 |
| countedInQuota | true | false |
| isProactiveGreeting | false | false |
| relatedTaskIds | 无（null） | 本次对话中被创建/修改任务的 ID 列表（JSONB），无任务时为 null |
| pluginCards | 无（null） | 本次对话中插件能力返回并通过检查的卡片列表（JSONB，最多 3 张，每张带插件编号、插件名字和卡片内容），没有卡片时为 null |

用户消息 MUST 在调用 LLM 之前保存；助手消息 MUST 在 `type: "done"` 帧发送之前保存，确保客户端收到 `done` 后刷新历史时消息已入库。`GET /chat/messages` 返回的每条消息 SHALL 带 `pluginCards` 字段。

#### Scenario: 助手消息包含任务 ID

- **WHEN** 本轮 `create_task`、`update_task` 或 `decompose_task` 成功
- **THEN** 助手消息的 `relatedTaskIds` SHALL 包含这些任务的 ID

#### Scenario: 主动问候消息的持久化

- **WHEN** 服务端通过 `saveProactiveGreeting` 保存主动问候消息
- **THEN** 该消息的 `isProactiveGreeting` SHALL 为 true，`countedInQuota` SHALL 为 false

---

#### Scenario: 助手消息带插件卡片

- **WHEN** 本轮对话中秘书调用了「每日AI新闻」的能力，返回了一张合格的卡片
- **THEN** 助手消息的 `pluginCards` SHALL 包含这张卡片及其插件编号和名字，`GET /chat/messages` SHALL 随这条消息返回它

#### Scenario: 没有插件卡片

- **WHEN** 本轮对话没有调用任何插件能力
- **THEN** 助手消息的 `pluginCards` SHALL 为 null

### Requirement: 历史记录分页查询

`GET /chat/messages` SHALL 支持游标分页：参数 `before_id`（消息 ID，可选）和 `limit`（整数，默认 20）。若指定 `before_id`，系统 SHALL 只返回该消息创建时间之前的记录。结果 SHALL 以 `createdAt` 升序排列（服务端降序查询后 reverse）。每次请求 MUST 只返回属于当前认证用户的消息。

#### Scenario: 首次加载历史

- **WHEN** 客户端不传 `before_id` 发起请求
- **THEN** 服务端 SHALL 返回最近 20 条消息，按时间升序排列

#### Scenario: 上拉加载更多

- **WHEN** 客户端传入当前最早消息的 ID 作为 `before_id`
- **THEN** 服务端 SHALL 返回该消息之前的最多 20 条消息，按时间升序排列；若返回数量少于 20，客户端 SHALL 判定没有更多历史

#### Scenario: 用户隔离

- **WHEN** 两个不同用户各自查询历史
- **THEN** 每个用户 SHALL 只看到自己的消息，不能看到另一个用户的消息

---

### Requirement: 客户端流解析与渲染

客户端 SHALL 以 `text/event-stream` 格式消费 SSE 流，使用 UTF-8 解码后按 `\n\n` 切帧，解析 `data: ` 前缀后的 JSON。客户端 SHALL：

- 收到 `type: "text"` 时将内容累加到 `streamingContent`，实时渲染流式气泡（带光标 `▌`）
- 收到 `type: "status"` 时在聊天页顶部的状态行显示该帧的 message（平时流式期间这里显示「正在思考…」）；收到后续的 `text`、`done` 或 `error` 帧时恢复
- 收到 `type: "done"` 时停止流式状态，刷新完整历史，触发 TTS 朗读（如已开启）
- 收到 `type: "error"` 时停止流式状态，根据 `code` 字段决定是否显示余额不足横幅
- 忽略不认识的帧类型，不报错、不中断流

在 `done` 或 `error` 之前，客户端 MUST 维持乐观渲染的用户消息气泡（临时 ID）；收到 `done` 后通过刷新历史替换为持久化的真实消息。状态行的文字 SHALL NOT 被朗读，也 SHALL NOT 进入 `pendingSpeech`。

#### Scenario: 实时流式展示

- **WHEN** 服务端持续推送 `type: "text"` 帧
- **THEN** 客户端 SHALL 将每帧内容追加到气泡文本，气泡末尾显示 `▌` 光标

#### Scenario: 完成后刷新历史

- **WHEN** 收到 `type: "done"` 帧
- **THEN** 客户端 SHALL 调用 `loadHistory(refresh: true)` 拉取最新历史，并将 accumulated 文本暂存为 `pendingSpeech` 供 TTS 播报

#### Scenario: 搜索期间显示状态

- **WHEN** 客户端流式接收时收到 `type: "status"` 帧，message 为「正在联网查资料（消耗 15 点）…」
- **THEN** 顶部状态行 SHALL 显示这句话，直到收到下一个 `text`、`done` 或 `error` 帧

#### Scenario: 状态消失后恢复

- **WHEN** 状态行正在显示联网状态，随后收到 `type: "text"` 帧
- **THEN** 状态行 SHALL 恢复为「正在思考…」，状态文字 SHALL NOT 出现在 `streamingContent` 或 `pendingSpeech` 中

#### Scenario: 忽略不认识的帧

- **WHEN** 客户端收到一个它不认识 `type` 的帧
- **THEN** 客户端 SHALL 忽略该帧，流 SHALL 继续正常处理后面的帧

### Requirement: 上下文窗口

系统 MUST 从数据库中拉取当前用户最近 40 条消息，然后取其中最近 20 条作为发送给模型的历史上下文（不含当前新消息），按时间升序排列。发送日期不是用户时区今天的历史消息，发给模型时 SHALL 在开头标上发送日期（中文如「（发于12月30日）」，英文如 "(sent Dec 30)"，不是今年的带年份），语言跟界面语言，只标日期、不带时刻和其他字段；这个标记 SHALL NOT 入库，模型照抄进回复时 SHALL 在下发前删掉。

#### Scenario: 超过 20 条历史时截断

- **WHEN** 用户历史消息超过 20 条
- **THEN** 仅最近 20 条历史消息 SHALL 随本次消息一起发送给模型，更早的消息 SHALL 不出现在上下文中

#### Scenario: 历史带上实际做了什么

- **WHEN** 把历史里的助手回复发给模型
- **THEN** 每条回应用户消息的回复 SHALL 附带那一轮实际新建、修改、删除任务的条数（没有则写明没有），并写明撤销和插件里的操作不计在内；这段说明 SHALL NOT 发给客户端，也 SHALL NOT 入库

#### Scenario: 昨天的消息带日期

- **WHEN** 历史里有一条昨天发的消息和一条今天发的消息
- **THEN** 发给模型的昨天那条 SHALL 以发送日期开头，今天那条 SHALL 原样发送

### Requirement: 回复的字被网络切开时照常显示
回复是一段段到达客户端的，一个汉字或表情可能被分在前后两段里。客户端 SHALL 把它们拼完整再显示，SHALL NOT 因此中断这条回复或显示乱码。

#### Scenario: 汉字分在两段里
- **WHEN** 回复「好的，已经安排好了」传到手机时，「好」字的前半在一段、后半在下一段
- **THEN** 用户 SHALL 看到完整的回复，没有乱码
