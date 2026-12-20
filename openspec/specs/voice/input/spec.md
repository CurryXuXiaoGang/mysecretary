## Purpose

为用户提供语音输入与 AI 回复朗读功能。iOS 端通过原生 SFSpeechRecognizer 实现按住说话、松开发送的交互；Android 端通过提示引导用户使用系统键盘麦克风完成语音输入；语音转写后的文字发送至后端，后端无语音上传或转写接口。AI 回复可通过 TTS 自动朗读，用户可随时关闭。

## Requirements

### Requirement: iOS 原生语音识别与按住说话交互

iOS 端 SHALL 通过 MethodChannel `com.example.mysecretary/speech` 调用原生 `SFSpeechRecognizer`（locale: `zh-CN`）实现语音输入。用户 SHALL 通过按住麦克风按钮开始录音（`onPointerDown`），松开时结束并自动发送识别结果（`inputType: 2`）；录音界面 SHALL 显示计时器（秒）和"松开发送"提示。静音超时为 8 秒，超时后 SHALL 自动结束识别并返回空文本。识别仅返回最终结果（`shouldReportPartialResults = false`）。

#### Scenario: 正常语音识别并发送

- **WHEN** 用户在 iOS 端按住麦克风按钮说话并松开
- **THEN** 系统 SHALL 将识别到的文字以 `inputType: 2` 发送消息；若识别结果为空则不发送任何消息

#### Scenario: 8 秒静音超时

- **WHEN** 用户按住麦克风按钮后 8 秒内未说话（静音超时）
- **THEN** 系统 SHALL 自动结束识别，不发送任何消息

#### Scenario: 用户提前松开

- **WHEN** 用户在 8 秒内松开麦克风按钮
- **THEN** 系统 SHALL 调用 `stopSpeech`（结束音频输入），等待识别任务完成后返回结果并发送

### Requirement: Android 端语音输入引导

Android 端 SHALL NOT 显示按住说话的录音交互；麦克风按钮 SHALL 显示一个 `SnackBar`，内容为"请点击键盘右下角麦克风 🎤 进行语音输入"，持续 3 秒，引导用户使用系统键盘内置麦克风完成语音输入。

#### Scenario: Android 用户点击麦克风按钮

- **WHEN** Android 用户在聊天页点击麦克风图标
- **THEN** 系统 SHALL 弹出 SnackBar 提示"请点击键盘右下角麦克风 🎤 进行语音输入"，不启动任何录音流程

### Requirement: 语音权限处理与失败提示

iOS 端在每次启动识别前 SHALL 通过 `SFSpeechRecognizer.requestAuthorization` 请求权限。若权限被拒绝，系统 SHALL 通过 SnackBar 提示用户"语音识别不可用：语音识别权限被拒绝"，不发送消息。录音引擎出现其他错误时，系统 SHALL 同样通过 SnackBar 显示具体错误信息。

#### Scenario: 权限被拒绝

- **WHEN** 用户在 iOS 端按住麦克风按钮，但系统语音识别权限为"已拒绝"
- **THEN** 系统 SHALL 弹出 SnackBar 显示错误信息（含"语音识别不可用"），不启动录音

#### Scenario: 录音引擎不可用

- **WHEN** iOS 端 `SFSpeechRecognizer` 不可用（`isAvailable == false`）
- **THEN** 系统 SHALL 通过 SnackBar 提示"语音识别不可用"，不发送消息

### Requirement: 音频不上传，仅传输文字

语音识别 SHALL 完全在设备端完成（iOS 系统 SFSpeechRecognizer）；识别结果为纯文字，客户端仅将文字内容发送至后端 `POST /chat/messages`（字段 `inputType: 2`）。后端 SHALL NOT 提供任何语音文件上传或转写接口；`backend/src/chat/chat.controller.ts` 仅有 `POST /chat/messages` 和 `GET /chat/messages` 两个端点。

#### Scenario: 语音输入消息体

- **WHEN** 用户完成语音识别后消息被发送
- **THEN** 请求体 SHALL 为 `{ content: "<识别文字>", inputType: 2 }`，不包含任何音频数据或文件

### Requirement: 文字输入长度限制

无论文字输入还是语音转文字输入，消息内容 SHALL 不超过 500 个字符（`AppConfig.maxTextLength`）。超出时系统 SHALL 通过 SnackBar 提示"内容太长，请精简或分成几条说"，不发送消息。后端 `SendMessageDto` 同样通过 `@MaxLength(500)` 校验，超出返回 400。

#### Scenario: 文字超过 500 字

- **WHEN** 用户在文本框输入超过 500 个字符并点击发送
- **THEN** 系统 SHALL 弹出 SnackBar 提示"内容太长，请精简或分成几条说"，不发送消息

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
