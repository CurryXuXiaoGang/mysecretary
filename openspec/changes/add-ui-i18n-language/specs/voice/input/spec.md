## MODIFIED Requirements

### Requirement: iOS 原生语音识别与按住说话交互

iOS 端 SHALL 通过 MethodChannel `com.example.mysecretary/speech` 调用原生 `SFSpeechRecognizer` 实现语音输入，识别语言 SHALL 跟随当前语言（见 `user/language`）：中文用 `zh-CN`，英文用 `en-US`。用户 SHALL 通过按住麦克风按钮开始录音（`onPointerDown`），松开时结束并自动发送识别结果（`inputType: 2`）；录音界面 SHALL 显示计时器（秒）和"松开发送"提示（英文界面下为对应英文）。静音超时为 8 秒，超时后 SHALL 自动结束识别并返回空文本。识别仅返回最终结果（`shouldReportPartialResults = false`）。

#### Scenario: 正常语音识别并发送

- **WHEN** 用户在 iOS 端按住麦克风按钮说话并松开
- **THEN** 系统 SHALL 将识别到的文字以 `inputType: 2` 发送消息；若识别结果为空则不发送任何消息

#### Scenario: 英文界面下识别英文

- **WHEN** 当前语言为英文，用户在 iOS 端按住麦克风按钮说英文并松开
- **THEN** 系统 SHALL 以 `en-US` 识别，并将识别到的英文文字发送

#### Scenario: 8 秒静音超时

- **WHEN** 用户按住麦克风按钮后 8 秒内未说话（静音超时）
- **THEN** 系统 SHALL 自动结束识别，不发送任何消息

#### Scenario: 用户提前松开

- **WHEN** 用户在 8 秒内松开麦克风按钮
- **THEN** 系统 SHALL 调用 `stopSpeech`（结束音频输入），等待识别任务完成后返回结果并发送

### Requirement: AI 回复 TTS 朗读与开关

当 `voiceReplyEnabled` 为 `true` 时，AI 回复流式完成后 SHALL 自动通过 `flutter_tts` 朗读回复全文，朗读语言 SHALL 跟随当前语言（中文 `zh-CN`，英文 `en-US`），语速 `0.55`。用户 SHALL 可通过 AppBar 右上角的喇叭图标随时切换开关；切换 SHALL 同步调用 `PATCH /users/me/settings` 持久化 `voiceReplyEnabled` 字段；关闭时 SHALL 立即停止当前正在播报的内容。

#### Scenario: 语音播报开启时收到回复

- **WHEN** `voiceReplyEnabled` 为 `true` 且 AI 回复流式完成
- **THEN** 系统 SHALL 自动朗读该回复全文

#### Scenario: 英文界面用英文朗读

- **WHEN** 当前语言为英文，`voiceReplyEnabled` 为 `true` 且 AI 回复流式完成
- **THEN** 系统 SHALL 以 `en-US` 朗读该英文回复

#### Scenario: 切换语言后下一条回复用新语言朗读

- **WHEN** 用户把语言从中文切换为英文，随后收到一条新的 AI 回复
- **THEN** 系统 SHALL 以 `en-US` 朗读这条回复，SHALL NOT 继续使用 `zh-CN`

#### Scenario: 关闭语音播报

- **WHEN** 用户点击 AppBar 喇叭图标将语音播报关闭
- **THEN** 系统 SHALL 立即停止当前 TTS 播报，后续 AI 回复不再朗读，`voiceReplyEnabled` 设置 SHALL 被持久化至服务端

#### Scenario: 应用启动时恢复语音开关状态

- **WHEN** 应用启动，用户已登录
- **THEN** 语音播报开关 SHALL 从服务端用户配置（`voiceReplyEnabled` 字段）读取并初始化
