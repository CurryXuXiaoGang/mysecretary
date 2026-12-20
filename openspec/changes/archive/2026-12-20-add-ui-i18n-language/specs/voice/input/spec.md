## MODIFIED Requirements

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
