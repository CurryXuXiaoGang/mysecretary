## MODIFIED Requirements

### Requirement: 发送消息端点与 SSE 帧格式

客户端 SHALL 向 `POST /chat/messages` 提交 `{content: string, inputType?: number}`（content 最长 500 字符，inputType 1=文字 2=语音转文字，缺省为 1），服务端 SHALL 以 `Content-Type: text/event-stream` 响应，并按以下五种帧类型推送数据：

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
