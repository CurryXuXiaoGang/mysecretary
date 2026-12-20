## Why

聊天输入框的语音输入现在两端体验差距很大：iOS 松开后才一次性出字并直接发送，说话时看不到文字、发错了也没法改；Android 应用内没有语音输入，只提示用户去点键盘上的麦克风。而系统自带的识别在没有 Google 语音服务的国产安卓机上基本不可用（`speech_to_text` 包的公开 Issue 里有华为、荣耀机型启动即崩溃的报告），支付宝支付目前也只在 Android 上开放，Android 才是主要平台。

现在做的原因：产品要把语音输入做成豆包那样「按住说话、边说边出字、松开后带标点、可修改再发」；而且据 2026-12-17 的生产查询只有 1 个活跃用户，这次必须修改隐私政策（会强制所有用户重新确认），用户越少，这个代价越小。

## What Changes

- 聊天页的「按住说话」在 iOS 和 Android 上改成同一套交互：说话时识别出的文字实时出现在输入框；松开后文字（带标点）留在输入框里，用户可以修改，再手动点发送。**BREAKING**：iOS 现有的「松开自动发送」被取代。
- 新增后端语音转写接口（需登录）：手机把麦克风音频流发给后端，后端转交 AWS Transcribe 流式识别（新加坡区域；识别语言不看界面语言，同时识别中文和英文，由 AWS 逐段判断，中英文混着说也能转写），把中间结果和最终结果实时回传。音频只在转发途中经过后端和 AWS，不落盘、不入库。**BREAKING**：现有规格中「音频不上传」「后端不提供转写接口」的要求被推翻。
- 移除 iOS 原生 `SFSpeechRecognizer` 识别逻辑（`startSpeech`、`stopSpeech`）和 Android「请点击键盘麦克风」的提示，以及已不被使用的 `speech_to_text` 包和 Android `RecognizerIntent` 分支。同一个原生通道上的 `getTimezone` 仍被登录流程使用，必须保留。
- 新增的所有提示文案同时提供中文和英文（走 `frontend/lib/l10n` 的资源文件），不在代码里写死文字。
- 补全按住说话的边界行为：上滑取消、手指滑出按钮取消、来电或切后台时中止、防止重复启动、录音前停止正在播报的朗读。
- 更新隐私政策（中文、英文两版）：新增语音信息的收集说明，并把 Amazon Transcribe 加入委托处理方表格。用户协议和隐私政策的中英文四份共用一个版本号，本次升到 `2026-12-20`（V1.4），升版本后所有已登录用户下次导航会被强制跳到重新确认页。
- 后端 ECS 任务角色增加 Transcribe 流式识别权限，新增识别相关的配置项。

不做什么：
- 不做实时语音通话（AI 在用户说话时开口、可被打断）。
- 不接入或对比 AWS 以外的识别厂商；厂商放在后端适配层后面，以后要换不用发版，但这次不做第二个适配器。
- 不做端侧离线识别（如 sherpa-onnx）作为兜底。
- 不做识别语言的手动选择：识别语言由后端配置 `aws_transcribe.languages`（默认 `zh-CN,en-US`）决定，只配一种语言时固定用它。
- 不改动「AI 回复自动朗读」（`voiceReplyEnabled` 开关和 `flutter_tts` 朗读），除了录音开始时停止播报。
- 不保存录音，不提供发送语音消息本身的能力；发送的仍然只有文字，`inputType: 2` 的含义不变。

尚未确认的假设和待决事项见 `design.md` 的「待确认」。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `voice/input`：语音输入从「iOS 端侧识别、松开即发送，Android 只给提示」改为「两端统一的流式识别，说话时实时出字、松开后进输入框可修改」；新增后端转写接口的要求；「音频不上传」改为「音频只经后端转发、不留存」；权限提示和失败提示相应调整；删除 Android 引导要求。「文字输入长度限制」和「AI 回复 TTS 朗读与开关」的要求保持不变，只补充识别文字写入输入框时同样受 500 字限制。

`legal/consent` 的机制（版本号、强制重新确认）不变，本次只改隐私政策的内容并升版本号，不改它的规格。

## Impact

- 前端 `frontend/`：`lib/pages/chat/chat_page.dart`（语音相关的状态和界面）、`ios/Runner/AppDelegate.swift`（删除识别通道）、`android/.../MainActivity.kt`（删除 `RecognizerIntent` 分支）、`pubspec.yaml`（去掉 `speech_to_text`，增加采集 PCM 音频和 WebSocket 的依赖）、`ios/Runner/Info.plist` 以及 `en.lproj`、`zh-Hans.lproj` 的 `InfoPlist.strings`（语音识别权限说明不再需要，麦克风说明保留并改成转文字用途）、`lib/l10n/app_zh.arb` 和 `app_en.arb`（语音提示文案）。
- 后端 `backend/`：新增语音转写的 WebSocket 网关模块、对应依赖（WebSocket 适配器、AWS 流式转写 SDK）、`config.example.yaml` 的识别配置（`aws_transcribe.languages`、`preferred_language`）；`src/legal/seeds/` 下的 `privacy.zh.html`、`privacy.en.html`、`terms.zh.html`、`terms.en.html` 和 `LEGAL_CURRENT_VERSION`。
- 云端 `deploy/`：`cfn/app.yaml` 的任务角色权限，`deploy/README.md` 的权限和配置说明。
- 文档：`README.md`、`docs/architecture.md`、`docs/configuration.md`、`frontend/SETUP.md`、`backend/SETUP.md`、`deploy/README.md` 中涉及语音的描述。
- 用户可见：所有已登录用户下次打开应用会被要求重新确认隐私政策；iOS 用户说完话不再自动发送。
- 成本：AWS Transcribe 新加坡区流式单价 0.01 美元/分钟（AWS 公开价目表，2026-11-21 版），前 12 个月每月 60 分钟免费；目前生产用户极少，成本可忽略。
