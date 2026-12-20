每个任务的详细步骤、代码和命令见同目录的 `plan.md`，任务编号一一对应（plan.md 里的 `Task 1.1` 就是这里的 1.1）。标了「（需要你操作）」的任务要用到你的 AWS 凭证、真机或管理员权限，不能由编码代理独自完成。

## 1. 后端：识别引擎

- [x] 1.1 新增识别引擎的抽象、音频队列和 AWS Transcribe 适配器，引入 `ws`、`@aws-sdk/client-transcribe-streaming` 两个依赖，并在 `config.example.yaml` 写上 `aws_transcribe` 配置。验证：`cd backend && npx vitest run src/voice/audio-queue.spec.ts src/voice/aws-transcribe.engine.spec.ts` 全部通过（覆盖请求参数、段号递增、繁忙和不可用错误、写入音频、取消后不再回调），且 `npm run build`、`npm run lint` 通过
- [x] 1.2（需要你操作）用一段真实的普通话录音跑一遍 AWS 流式识别，确认中文标点和延迟；再用一段中英文混着说的录音跑一遍。验证：运行 `backend/scripts/transcribe-wav.mjs`（默认走 `zh-CN,en-US` 自动识别，每条结果标出识别成的语言；第三个参数写 `zh-CN` 可以对比固定中文），输出里的定稿文字含全角标点（，。？！），英文部分以英文出现，并记录首字延迟和「音频结束到最后定稿」的等待时间；若不含标点或混说效果很差，停下来按设计里的兜底方案和你商量，不继续做第 2 步以后的任务。结果：2026-12-20 用户用真人录音在线上真机试过，反馈标点和延迟都可以接受；没有记录具体的首字延迟数字。合成语音（AWS Polly）在本机的实测：首字约 1.2 到 1.7 秒，松手后约 0.3 到 0.7 秒出全文，中文标点齐全，中英混说时英文词以英文出现

## 2. 后端：语音会话与网关

- [x] 2.1 实现 `VoiceSession`（按协议处理 `start`、音频、`stop`、`cancel`；5 秒内没有 `start`、10 秒没有音频、60 秒上限、5 秒收尾兜底；错误码 `busy`、`idle_timeout`、`unavailable`），并提供测试用的假引擎。验证：`npx vitest run src/voice/voice-session.spec.ts` 全部通过，覆盖规格里语音转写接口和并发限制两条要求的每个场景
- [x] 2.2 实现 `VoiceAuth`（握手鉴权，规则与现有登录守卫一致）、`VoiceGateway`（在 `/api/voice/transcribe` 上处理 WebSocket 升级，同一用户同时只允许 1 路）和 `VoiceModule`，并注册到 `AppModule`。验证：`npx vitest run src/voice` 通过（含用真实 WebSocket 客户端连本进程网关的集成测试：401、完整一次识别、取消、`busy`、断开后释放名额），再跑 `npm test`、`npm run build`、`npm run lint` 全部通过

## 3. 云端权限与部署文档

- [x] 3.1 在 `deploy/cfn/app.yaml` 的任务角色上加 `transcribe:StartStreamTranscription` 权限，并更新 `deploy/README.md`、`docs/configuration.md`、`backend/SETUP.md`。验证：用 PyYAML 读模板能看到 `stream-transcribe` 这条策略，`bash deploy/tests/run.sh` 全部通过；`aws cloudformation validate-template` 由你有凭证时再跑一次

## 4. 隐私政策

- [x] 4.1 在 `privacy.zh.html`（合入 main 前叫 `privacy.html`，英文版和 V1.4 见 9.4）中增加语音信息的收集说明、出境说明里的语音音频、委托处理表里的 Amazon Transcribe，并升级 `LEGAL_CURRENT_VERSION`。验证：新增的 `privacy-voice.spec.ts` 通过（含「版本号晚于 2026-12-03」「正文有语音信息和 Transcribe」「表格里有 Transcribe 一行」），`npx vitest run src/legal` 通过

## 5. 前端：语音核心逻辑

- [x] 5.1 新增 `record`、`web_socket_channel` 依赖，实现服务端消息的解析和 WebSocket 地址的换算。验证：`cd frontend && flutter pub get` 成功，`flutter test test/voice_protocol_test.dart` 通过（含 `https://…/api` 换成 `wss://…/api/voice/transcribe`、本地 `http://localhost:3000/api` 换成 `ws://…`、未知或畸形消息返回空）
- [x] 5.2 实现识别文字的拼接（定稿段按段号排序，再接当前一段的中间结果）和 PCM 音频分块（凑满 3200 字节发一块，收尾时丢掉不成对的字节）。验证：`flutter test test/transcript_assembler_test.dart test/pcm_chunker_test.dart` 通过
- [x] 5.3 在 `ApiService` 上开放读取访问令牌和刷新令牌的方法，实现 `ApiVoiceTokens`、`WebSocketVoiceConnector`（握手被拒和网络不通分开处理）和 `RecordAudioCapture`。验证：`flutter test test/voice_tokens_test.dart test/voice_connector_test.dart` 通过（连接测试用本进程起的真实 WebSocket 服务端，覆盖令牌带上、401 被识别为握手被拒、连不上被识别为网络不通、收发文字帧和二进制帧），`flutter analyze` 无新增问题
- [x] 5.4 实现 `VoiceInputController`（按下、松开、取消、上滑取消态、60 秒上限、松开后 3 秒兜底、握手 401 后刷新令牌重连一次、六类错误提示文案）。验证：`flutter test test/voice_input_controller_test.dart` 通过，覆盖规格里「按住说话与实时出字」「松开后文字进入输入框」「取消录音」「录音时长上限」「麦克风权限与语音失败提示」的每个场景

## 6. 前端：界面与清理

- [x] 6.1 实现 `VoiceMicButton`（按下、抬起、系统取消、上滑超过 80 像素进入取消态）和 `VoiceStatusLine`。验证：`flutter test test/voice_mic_button_test.dart test/voice_status_line_test.dart` 通过
- [x] 6.2 聊天页接入语音控制器：输入框显示按下前文字加实时识别文字并在录音中只读，松开后文字留在输入框、不自动发送、不弹键盘，发送时按来源带 `inputType`；录音前停止朗读，录音结束后重设朗读的 iOS 音频会话；切后台或来电时取消；删除 `speech_to_text`、旧识别通道调用和 Android 键盘提示。验证：`flutter analyze` 没有新增问题，`flutter test` 全部通过；点数为 0 时置灰、发送时带 `inputType`、录音与朗读互斥这三个只发生在聊天页层面的场景没有自动化测试，由 8.1 和 8.2 的真机步骤覆盖
- [x] 6.3 清理原生代码：删除 iOS 的 `startSpeech`、`stopSpeech` 与 `Speech` 框架引用，删除 Android 的 `RecognizerIntent` 分支，删除 `Info.plist` 里的语音识别权限说明；保留同一通道上的 `getTimezone`。验证：`grep -rn "SFSpeech\|startSpeech\|stopSpeech\|RecognizerIntent" frontend/ios frontend/android/app/src frontend/lib` 没有输出，`flutter test`（含登录相关测试）通过；有 Android 工具链时 `flutter build apk --debug` 成功

## 7. 文档

- [x] 7.1 更新 `README.md`、`docs/architecture.md`、`frontend/SETUP.md` 里关于语音的描述。验证：`grep -n "键盘自带的麦克风\|speech_to_text\|NSSpeechRecognition" README.md docs frontend/SETUP.md` 没有输出，新增的语音数据流说明与规格一致

## 8. 联调与上线（需要你操作）

- [ ] 8.1 本机后端加真机联调。验证：真机连本机后端，逐条走一遍规格里的场景（实时出字、停顿后继续、松开后文字进输入框且不发送、改后发送带 `inputType: 2`、上滑取消、60 秒上限、第二台设备同账号得到「语音服务繁忙」、令牌过期后自动恢复；界面分别设成中文和英文各试一次，说纯中文、纯英文和中英混说的句子），记录首字延迟和松开后等待时间
- [ ] 8.2 iOS 真机验证。验证：播报中按住说话会停止朗读；录音结束后再收到回复仍能朗读（含蓝牙耳机）；来电、切后台取消；首次拒绝麦克风权限的提示；中文、英文和中英混说的识别稳定
- [ ] 8.3 Android 真机验证（华为、小米、OPPO、vivo 至少各一台，没有的写明）。验证：首次授予麦克风权限后能正常按住说话；系统权限弹窗出现时录音被取消属于预期，再按一次即可；切后台取消；没有 Google 服务的机型上也能识别
- [ ] 8.4 上线顺序和 AWS 数据条款。验证：任务角色权限已于 2026-12-20 发布（线上角色有 `stream-transcribe` 策略，main 的 `app.yaml` 已同步，见 design 的迁移计划）。核实 AWS 是否会把 Transcribe 处理的内容用于改进服务以及如何关闭，需要时配置并修正隐私政策措辞；核实多语言识别是否额外收费；然后把本分支作为一个 PR 合入 main，由 CI 同时发布后端（含隐私政策 V1.4）和 Android 客户端；发布后用 `curl` 或 `wscat` 对线上地址做一次握手，确认未带令牌返回 401、带令牌能收到 `ready`

## 9. 合入 main 后的补充

- [x] 9.1 合并 `origin/main`（#53 到 #57：博客 IP 通道、联网搜索、中英文界面、角色权限补丁）并解决 7 个冲突文件：原生的 `MainActivity.kt`、`AppDelegate.swift` 取删除语音识别后的版本，`Info.plist` 保留 main 的英文默认值并去掉语音识别权限，`legal.seed.ts` 取 main 的注释并升版本，`privacy.html` 的改动落到 `privacy.zh.html`，`deploy/README.md` 两节都保留，`chat_page.dart` 保留语音接入并采用 main 的 `context.l10n`。验证：`git rev-list --count HEAD..origin/main` 为 0，后端构建和前端 `dart analyze` 通过
- [x] 9.2 后端识别语言：不看界面语言，默认让 AWS 在中文和英文之间自动识别，配置 `aws_transcribe.languages`（默认 `zh-CN,en-US`）和 `preferred_language`，只配一种语言时固定用它；协议不变，验证脚本同步。验证：`npx vitest run src/voice` 通过（覆盖默认多语言、一种语言的回退、字符串和列表两种写法、优先语言规则）；用 2 秒静音实测 AWS 接受 `zh-CN,en-US` 的多语言请求，含和部分结果稳定化同时开
- [x] 9.3 前端语音提示文案走中英文资源，控制器只报失败类型，删除 main 新增的旧原生识别辅助和只被它们用到的资源键。验证：`flutter test` 全部通过（含 `no_hardcoded_cjk_test`、`l10n_parity_test`），`dart analyze` 没有新增问题
- [x] 9.4 隐私政策中英文都加语音条款，四份协议升到 V1.4（2026-12-20）。验证：`npx vitest run src/legal` 通过（含中英文结构一一对应、英文版无汉字、版本号等于发布日）
- [x] 9.5 评审后的两处修复：录音或整理期间麦克风按钮忽略新的按下（被忽略的按下，它的抬起和系统取消也不往外传）；`VoiceSession` 在开流超过 10 秒仍未就绪时推 `unavailable` 并释放名额。验证：`flutter test test/voice_mic_button_test.dart` 和 `npx vitest run src/voice/voice-session.spec.ts` 通过
- [x] 9.6 合入后的全量验证和独立评审。验证：后端 `npm test`、`npm run build`，前端 `flutter test`、`dart analyze` 通过；评审提出的 critical、important 问题都已处理
- [x] 9.7 修复上线后每次松手都「没听清」和提示条盖住麦克风：AWS 要收到第一段音频才回应，引擎的 `open` 却等它回应才让音频进来，两边互相等；改为 `open` 立即返回，开流失败和开始送音频后 10 秒无回应都通过 `onError` 报告。提示条改为浮在输入区上方，新一次按下时收起旧提示。验证：`npx vitest run src/voice` 通过，其中用「收到第一段音频才回应」的假 AWS 做回归；`flutter test test/voice_message_test.dart` 通过（含点麦克风不被提示条拦截）；用 Polly 合成的普通话、英文、中英混说音频，经真实 WebSocket 客户端、网关、引擎打到真实 AWS，都收到 `done` 且有文字（`VOICE_SMOKE_PCM=... npx vitest run src/voice/real-aws.smoke.spec.ts`）
- [x] 9.8 修复上线后偶尔「没听清」且难以排查：松开时连接还没建立改为继续等最多 10 秒，连上后重新计 3 秒，一直连不上提示「暂时不可用」而不是「没听清」；服务端结束日志增加音频字节数、音量峰值、结果条数、文字长度，被拒的连接也记一行；尚未发 `start` 的旧连接被同一用户的新连接取代，不再把重试判成 `busy`。验证：`flutter test test/voice_input_controller_test.dart` 通过（用延迟连接的假连接器，旧行为下失败）；`npx vitest run src/voice` 通过（含会话统计、取代旧连接、取代后不误释放名额）；真实 AWS 冒烟测试仍然通过

## 遗留项（归档时没有完成，需要有人接手）

上面第 8 节的四项没有勾。语音功能已经在线上使用，下面是每一项实际做到哪一步、没做的风险是什么。

- **8.1 本机后端加真机联调：** 没有按这一项写的方式做（连本机后端、逐条走完规格场景）。实际是用户在线上真机试过实时出字、松开后文字进入输入框、中英混说，反馈可用；上滑取消、60 秒上限、第二台设备同账号得到「语音服务繁忙」、令牌过期后自动恢复这几个场景没有逐条验证，只有单元和集成测试覆盖。
- **8.2 iOS 真机验证：** 没做。风险：iOS 的 Swift 改动（删除 `startSpeech`、`stopSpeech` 和 `Speech` 框架引用）从来没有在 Xcode 里编译过；播报中按住说话会停止朗读、录音结束后再朗读（含蓝牙耳机）这条音频会话切换也没有在 iOS 上验证。
- **8.3 Android 多品牌真机验证：** 没做。只在用户的一台设备上用过，品牌没有记录；华为、小米、OPPO、vivo 各一台的覆盖没有。这是做语音功能的初衷之一（没有 Google 语音服务的国产机型），所以仍然值得补。
- **8.4 AWS 数据条款和价格：** 没核实。（1）AWS 是否会把 Transcribe 处理的内容用于改进服务、如何关闭；隐私政策 V1.4 没有声称 AWS 一侧不保存音频，但这是个合规问题，需要核实后决定是否要配置退出并修正措辞。（2）多语言识别是否额外收费，AWS 文档没写。已完成的部分：任务角色权限已发布、main 的 `app.yaml` 已同步，上线按 CI 流程完成。
- **线上语音偶发卡顿的根因没有查清：** 2026-12-20 21:21 前后出现过一次短暂的连接卡顿（手机和服务器握手后没有任何数据），之后自己恢复。#68 之后结束日志里有音频字节数、音量峰值、结果条数、文字长度，下次再出现可以直接看。
- **多语言识别对中文准确率的影响没有量化：** 只用合成语音和用户的主观反馈评估过；如果觉得中文识别变差，把 `aws_transcribe.languages` 配成 `zh-CN` 即可回退，不用发版。
