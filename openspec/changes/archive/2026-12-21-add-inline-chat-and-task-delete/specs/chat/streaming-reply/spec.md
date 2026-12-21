## MODIFIED Requirements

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
