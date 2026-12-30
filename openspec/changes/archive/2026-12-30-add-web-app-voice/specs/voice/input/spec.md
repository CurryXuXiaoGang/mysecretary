## MODIFIED Requirements

### Requirement: 语音转写接口

后端 SHALL 提供需要登录的语音转写接口，路径为 `/api/voice/transcribe`，使用 WebSocket 连接。握手时令牌缺失、无效、已过期或会话已被撤销，服务端 SHALL 以 HTTP 401 拒绝握手；App 和网页各怎样带令牌见 `auth/session-guard`。握手成功后，客户端 SHALL 在 5 秒内发送文本帧 `{"type":"start"}`，否则服务端 SHALL 关闭连接。服务端准备好接收音频后，SHALL 回复 `{"type":"ready"}`（不必等识别服务回应，识别服务要收到第一段音频才会回应）；此后客户端以二进制帧发送音频，格式为 16 位小端 PCM、16kHz、单声道。服务端 SHALL 同时识别中文和英文：识别语言 MUST NOT 取决于客户端的界面语言，客户端也 MUST NOT 需要在协议里指定语言；用户在一句话里中英文混着说时，两种语言的部分 SHALL 都被转写成文字。

识别过程中，服务端 SHALL 推送 `{"type":"partial","segment":<n>,"text":"..."}` 和 `{"type":"final","segment":<n>,"text":"..."}`：`segment` 从 0 开始递增；同一 `segment` 的 `partial` 后一条替换前一条；`final` 表示该段定稿，之后的结果属于下一个 `segment`。客户端发送 `{"type":"stop"}` 后，服务端 SHALL 等识别服务给出最后的结果，再推送 `{"type":"done","text":"<全部定稿段按 segment 顺序拼接的全文>","reason":"stop"}` 并关闭连接。客户端发送 `{"type":"cancel"}` 时，服务端 SHALL 立即终止识别，不再推送任何结果并关闭连接。单次识别达到 60 秒时，服务端 SHALL 按收到 `stop` 处理，推送 `done` 且 `reason` 为 `max_duration`。

#### Scenario: 中英文混着说

- **WHEN** 用户按住麦克风，说「帮我把明天的 meeting 改到下午三点」
- **THEN** 识别出的文字 SHALL 同时包含中文部分和英文部分（「meeting」以英文出现）

#### Scenario: 界面为中文时说英文

- **WHEN** 界面语言为中文，用户按住麦克风说一整句英文
- **THEN** 输入框 SHALL 显示英文文字

#### Scenario: 界面为英文时说中文

- **WHEN** 界面语言为英文，用户按住麦克风说一整句中文
- **THEN** 输入框 SHALL 显示中文文字

#### Scenario: 缺少令牌

- **WHEN** 客户端既不带 `Authorization` 请求头，也没有登录 Cookie，就发起握手
- **THEN** 服务端 SHALL 返回 HTTP 401，连接不建立

#### Scenario: 会话已被撤销

- **WHEN** 客户端用一个已注销账号的令牌，或已过期的令牌发起握手
- **THEN** 服务端 SHALL 返回 HTTP 401，连接不建立

#### Scenario: 一次完整识别

- **WHEN** 客户端握手成功，发送 `start`，收到 `ready` 后持续发送音频，说完后发送 `stop`
- **THEN** 服务端 SHALL 先推送若干 `partial` 和 `final`，最后推送 `done`（`text` 为全部定稿段拼接后的全文）并关闭连接

#### Scenario: 取消

- **WHEN** 客户端在识别过程中发送 `cancel`
- **THEN** 服务端 SHALL 关闭连接，且在关闭前不再推送 `partial`、`final` 或 `done`

#### Scenario: 握手后不发 start

- **WHEN** 握手成功后 5 秒内客户端没有发送 `start`
- **THEN** 服务端 SHALL 关闭连接

#### Scenario: 达到 60 秒上限

- **WHEN** 一次识别持续到 60 秒，客户端仍在发送音频
- **THEN** 服务端 SHALL 推送 `done`，`reason` 为 `max_duration`，`text` 为此前已识别的全文，并关闭连接
