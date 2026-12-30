## Purpose

为用户提供语音输入与 AI 回复朗读功能。聊天页的「按住说话」在 iOS 和 Android 上是同一套交互：说话时识别出的文字实时出现在输入框，松开后留在输入框里供用户修改，点发送才发出；识别由后端转给云端流式识别服务，同时识别中文和英文，一句话里中英混说也能转写，不看界面语言；音频只在内存中转发，不留存。AI 回复可通过 TTS 自动朗读，用户可随时关闭。

## Requirements

### Requirement: 按住说话与实时出字

聊天页的语音入口 SHALL 在 iOS 和 Android 上提供同一套按住说话交互：用户按住麦克风按钮开始录音，说话过程中识别出的文字 SHALL 实时显示在输入框里；同一段话的中间结果 SHALL 替换上一条中间结果，而不是追加。录音期间输入框 SHALL 为只读，并显示「松开完成，上滑取消」的提示和已录秒数（界面为英文时显示 "Release to finish, swipe up to cancel · Ns"）。若输入框在按下前已有文字，识别文字 SHALL 接在已有文字之后，已有文字 MUST 保持不变。录音期间，识别出的文字超过输入框能显示的行数时，输入框 SHALL 随识别文字的每次变化自动滚到最新识别的那一行，使用户始终能看到刚说出口的内容；松开后输入框 SHALL 停在文字末尾。点数余额为 0 时，麦克风按钮 SHALL 置灰且按住无反应。

#### Scenario: 说话时实时出字

- **WHEN** 用户按住麦克风按钮说「明天下午三点开会」
- **THEN** 系统 SHALL 在用户还没松手时，就在输入框里逐步显示识别出的文字

#### Scenario: 输入框已有文字时追加

- **WHEN** 输入框里已有「帮我」，用户按住麦克风说话
- **THEN** 识别文字 SHALL 接在「帮我」之后显示，「帮我」保持不变

#### Scenario: 说话中途停顿后继续

- **WHEN** 用户说了一句话，停顿片刻后继续说下一句，没有松开按钮
- **THEN** 停顿前已经定稿的文字 SHALL 保留在输入框里，后面的文字接在其后显示

#### Scenario: 点数余额为 0

- **WHEN** 用户的点数余额为 0
- **THEN** 麦克风按钮 SHALL 置灰，按住不开始录音

#### Scenario: 说得比输入框高时自动滚到最新一行

- **WHEN** 用户按住麦克风连续说话，识别出的文字已经超过输入框能显示的行数，又识别出新的文字
- **THEN** 输入框 SHALL 自动滚动，使最新识别的那一行可见，用户不用手动操作

#### Scenario: 识别结果被改写时仍停在末尾

- **WHEN** 录音中某一段话的识别结果被后续识别修正，文字总长度变短或变长
- **THEN** 输入框 SHALL 仍然显示文字的末尾，不停在滚动前的旧位置

#### Scenario: 松开后停在文字末尾

- **WHEN** 用户松开麦克风按钮，识别结果进入输入框
- **THEN** 输入框 SHALL 显示文字的末尾，用户可以自己向上滚动查看前面的内容

#### Scenario: 内嵌聊天框同样滚动

- **WHEN** 用户在日历页或任务详情页底部的聊天框里按住说话，识别文字超过输入框能显示的行数
- **THEN** 该聊天框的输入框 SHALL 和聊天页一样自动滚到最新识别的那一行

### Requirement: 松开后文字进入输入框，不自动发送

用户松开麦克风按钮后，系统 SHALL 结束录音并等待最终识别结果，把带标点的最终文字放在输入框里供用户修改，光标 SHALL 位于文字末尾；系统 SHALL NOT 自动发送，也 SHALL NOT 自动弹出键盘。松开后 3 秒内仍未收到最终结果时，系统 SHALL 以已经收到的内容为准填入输入框。松开时语音连接还没有建立的，系统 SHALL 继续等待连接，最多再等 10 秒，连上之后重新给识别服务 3 秒；到点仍没连上时，系统 SHALL 提示「语音识别暂时不可用，请改用键盘输入」，MUST NOT 提示「没听清，请再说一次」。用户点击发送后，这条消息 SHALL 以 `inputType: 2` 发送，即使文字被用户修改过；这条消息发送完成后，下一条消息的 `inputType` SHALL 恢复为 1。最终识别结果为空时，系统 MUST NOT 改动输入框，并以 SnackBar 提示「没听清，请再说一次」（界面为英文时提示 "Couldn't catch that. Please try again."）。

#### Scenario: 正常松开

- **WHEN** 用户说完话松开按钮，最终结果为「明天下午三点开会。」
- **THEN** 输入框 SHALL 显示这段带标点的文字，光标在末尾，消息没有被发送，键盘没有弹出

#### Scenario: 松开后超时兜底

- **WHEN** 用户松开按钮，3 秒内没有收到最终结果，但之前已收到「明天下午」
- **THEN** 输入框 SHALL 显示「明天下午」，用户可以继续修改和发送

#### Scenario: 松开时连接还没建立

- **WHEN** 用户松开按钮时语音连接还在建立（网络慢），3 秒后连接才建立
- **THEN** 系统 SHALL 不放弃，连上后补发已经录下的音频，并在服务端给出结果后把文字填入输入框

#### Scenario: 一直连不上

- **WHEN** 用户松开按钮后 10 秒语音连接仍没有建立
- **THEN** 系统 SHALL 提示「语音识别暂时不可用，请改用键盘输入」，不提示「没听清，请再说一次」

#### Scenario: 修改后发送

- **WHEN** 用户把识别出的文字改了几个字后点击发送
- **THEN** 请求体 SHALL 为 `{ content: "<修改后的文字>", inputType: 2 }`，之后用户直接打字发送的下一条消息 `inputType` 为 1

#### Scenario: 识别结果为空

- **WHEN** 用户按住后没有说话就松开，最终结果为空
- **THEN** 输入框 SHALL 保持按下前的内容，并弹出「没听清，请再说一次」

### Requirement: 取消录音

用户按住麦克风按钮后手指上滑超过取消阈值（按钮上方 80 逻辑像素），界面 SHALL 切换为「松开取消」状态（界面为英文时显示 "Release to cancel"）；此状态下松开 SHALL 丢弃本次录音和识别结果，输入框 SHALL 恢复为按下前的内容。手指横向滑出按钮范围 MUST NOT 触发取消。来电或应用切到后台时，系统 SHALL 立即取消本次录音并丢弃结果。

#### Scenario: 上滑取消

- **WHEN** 用户按住说话，手指上滑超过取消阈值后松开
- **THEN** 输入框 SHALL 恢复为按下前的内容，本次识别结果被丢弃，没有消息被发送

#### Scenario: 上滑后又滑回

- **WHEN** 用户上滑进入「松开取消」状态后又滑回阈值以内再松开
- **THEN** 系统 SHALL 按正常松开处理，识别文字进入输入框

#### Scenario: 手指横向滑出按钮

- **WHEN** 用户按住说话，手指横向移到按钮之外但没有上滑超过阈值
- **THEN** 录音 SHALL 继续，松开后按正常松开处理

#### Scenario: 来电或切后台

- **WHEN** 用户正在按住说话，应用被切到后台或来电
- **THEN** 系统 SHALL 取消本次录音，输入框恢复为按下前的内容

### Requirement: 录音时长上限与重复触发

单次录音最长 60 秒。达到上限时，系统 SHALL 自动结束录音并按松开处理，同时以 SnackBar 提示「已达到 60 秒上限」（界面为英文时提示 "60-second limit reached"）。录音或整理结果期间再次按下麦克风按钮 SHALL 被忽略；被忽略的那次按下 MUST NOT 影响正在进行的录音或整理，包括它抬起或被系统取消的时候。

#### Scenario: 达到 60 秒

- **WHEN** 用户按住说话超过 60 秒
- **THEN** 系统 SHALL 自动结束录音，已识别的文字进入输入框，并弹出「已达到 60 秒上限」

#### Scenario: 整理结果期间再次按下

- **WHEN** 用户刚松开按钮，系统还在等最终结果时又按下麦克风按钮
- **THEN** 这次按下 SHALL 被忽略，不开始新的录音，输入框里的文字保持不变，不会出现重复的文字；这次按下抬起时，正在整理的结果 SHALL 照常进入输入框

#### Scenario: 录音中另一根手指按在按钮上

- **WHEN** 用户按住说话的同时，另一根手指也按在麦克风按钮上，随后这根手指先抬起
- **THEN** 这次按下 SHALL 被忽略，第一根手指的录音 SHALL 继续，直到第一根手指抬起

### Requirement: 录音与朗读互斥

开始录音时，系统 SHALL 立即停止正在播报的 AI 回复朗读，且 SHALL NOT 在录音结束后自动恢复这条朗读。录音不改变「语音播报」开关的设置。

#### Scenario: 播报中开始录音

- **WHEN** AI 回复正在朗读，用户按住麦克风按钮
- **THEN** 朗读 SHALL 立即停止，用户松开后也不会继续朗读这条回复

#### Scenario: 开关保持不变

- **WHEN** 用户在语音播报开启的状态下完成一次录音
- **THEN** 语音播报开关 SHALL 仍为开启，之后收到的新回复仍自动朗读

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

### Requirement: 语音识别的并发限制与服务端错误

每个用户同一时刻 SHALL 最多有 1 路进行中的语音识别；已有一路进行中时再发起，服务端 SHALL 对新连接推送 `{"type":"error","code":"busy"}` 并关闭，进行中的那一路不受影响。尚未发出 `start` 的连接不算进行中：同一用户的新连接 SHALL 取代它（旧连接被关闭，不推送错误），而不是收到 `busy`。识别服务因并发配额等原因无法接受新的流时，服务端同样 SHALL 推送 `busy`（此时 `ready` 可能已经发出）。收到 `start` 后 10 秒内没有收到任何音频帧，服务端 SHALL 推送 `{"type":"error","code":"idle_timeout"}` 并关闭。识别服务出错或不可用时，服务端 SHALL 推送 `{"type":"error","code":"unavailable"}` 并关闭。客户端开始送音频后 10 秒内识别服务仍没有回应时，服务端同样 SHALL 推送 `unavailable` 并关闭，该用户的并发名额 SHALL 随之释放；之后才回应的识别流 SHALL 被立即终止。

#### Scenario: 同一用户同时发起第二路

- **WHEN** 用户已有一路识别在进行，又用另一个连接发起识别
- **THEN** 新连接 SHALL 收到 `busy` 错误并被关闭，原有的识别继续

#### Scenario: 上一条连接还没发 start

- **WHEN** 用户的上一条连接已经建立但还没有发送 `start`，用户又发起了一条新连接
- **THEN** 旧连接 SHALL 被关闭，新连接 SHALL 正常开始识别，不收到 `busy`

#### Scenario: 开始后一直没有音频

- **WHEN** 客户端发送 `start` 并收到 `ready`，之后 10 秒内没有发送任何音频
- **THEN** 服务端 SHALL 推送 `idle_timeout` 错误并关闭连接

#### Scenario: 识别服务一直没有回应

- **WHEN** 客户端收到 `ready` 并开始送音频后，识别服务 10 秒内没有回应
- **THEN** 服务端 SHALL 推送 `unavailable` 错误并关闭连接，同一用户之后可以再发起一路识别；识别服务稍后才回应的那一路 SHALL 被立即终止

#### Scenario: 识别服务要收到音频才回应

- **WHEN** 客户端收到 `ready` 后开始送音频，识别服务在收到第一段音频之后才开始回应
- **THEN** 服务端 SHALL 照常推送 `partial`、`final`，松手后推送带全文的 `done`，而不是一直没有结果

#### Scenario: 识别服务出错

- **WHEN** 识别过程中识别服务返回错误或连接中断
- **THEN** 服务端 SHALL 推送 `unavailable` 错误并关闭连接

### Requirement: 音频只经后端转发，不留存

语音音频 SHALL 只在内存中经后端转发给识别服务，SHALL NOT 写入磁盘、数据库或日志；识别出的文字同样 SHALL NOT 写入日志，服务端日志只可以记录连接开始和结束、时长、错误码，以及这次会话的音频字节数、音量峰值、识别结果条数和文字长度这几个数字（不含音频和文字内容），用来排查识别没有结果的原因。发送聊天消息的接口 SHALL 仍然只接收文字，请求体为 `{ content, inputType }`，不接收音频。

#### Scenario: 一次识别结束后

- **WHEN** 一次语音识别结束（正常完成、取消或出错）
- **THEN** 数据库中 SHALL 没有任何新增的音频或识别文字记录，服务端日志中也没有识别出的文字

#### Scenario: 语音消息的请求体

- **WHEN** 用户把语音识别出的文字发送出去
- **THEN** 请求体 SHALL 为 `{ content: "<文字>", inputType: 2 }`，不包含任何音频数据

### Requirement: 麦克风权限与语音失败提示

用户首次按下麦克风按钮时，系统 SHALL 请求麦克风权限；权限被拒绝时，系统 SHALL 以 SnackBar 提示「需要麦克风权限才能语音输入，请在系统设置中开启」，不开始录音。语音转写过程中出现错误时，系统 SHALL 以 SnackBar 提示，并把输入框恢复为按下前的内容，不发送任何消息。各类错误的提示 SHALL 为：收到 `busy` 提示「语音服务繁忙，请稍后再试或改用键盘输入」；收到 `idle_timeout` 提示「没听到声音，请再说一次」；收到 `unavailable`、网络连接失败或握手被拒（令牌刷新后仍被拒）提示「语音识别暂时不可用，请改用键盘输入」。界面为英文时 SHALL 显示对应的英文：权限被拒 "Microphone access is required for voice input. Please enable it in system settings."，`busy` "Voice service is busy. Try again later or use the keyboard."，`idle_timeout` "Nothing heard. Please try again."，`unavailable`、网络连接失败和握手被拒 "Voice recognition is temporarily unavailable. Use the keyboard instead."。提示 SHALL 显示在输入区上方，MUST NOT 盖住麦克风按钮，用户在提示显示期间 SHALL 可以再次按住说话；新一次按下时 SHALL 收起上一条提示。握手因令牌过期被 HTTP 401 拒绝时，客户端 SHALL 刷新一次令牌并重新连接一次，仍失败才提示。

#### Scenario: 权限被拒绝

- **WHEN** 用户首次按住麦克风按钮，系统弹出的麦克风权限被拒绝
- **THEN** 系统 SHALL 弹出「需要麦克风权限才能语音输入，请在系统设置中开启」，不开始录音

#### Scenario: 服务繁忙

- **WHEN** 服务端对这次识别返回 `busy` 错误
- **THEN** 系统 SHALL 弹出「语音服务繁忙，请稍后再试或改用键盘输入」，输入框恢复为按下前的内容

#### Scenario: 网络连接失败

- **WHEN** 用户按住说话时无法连上语音转写接口
- **THEN** 系统 SHALL 弹出「语音识别暂时不可用，请改用键盘输入」，不发送任何消息

#### Scenario: 提示显示时再次按住说话

- **WHEN** 屏幕上正显示一条语音提示（例如「没听清，请再说一次」），用户立刻按住麦克风按钮
- **THEN** 这次按下 SHALL 到达麦克风按钮并开始新的录音，旧提示被收起

#### Scenario: 令牌过期后自动恢复

- **WHEN** 用户按住说话时握手被 HTTP 401 拒绝，刷新令牌成功
- **THEN** 系统 SHALL 用新令牌重新连接一次，用户无需再次按下按钮

### Requirement: 文字输入长度限制

无论文字输入还是语音转文字输入，消息内容 SHALL 不超过 500 个字符。超出时系统 SHALL 在点击发送时通过 SnackBar 提示「内容太长，请精简或分成几条说」，不发送消息；语音识别出的文字写入输入框时 MUST NOT 被截断。后端同样校验消息长度，超出返回 400。

#### Scenario: 文字超过 500 字

- **WHEN** 用户在文本框输入超过 500 个字符并点击发送
- **THEN** 系统 SHALL 弹出 SnackBar 提示「内容太长，请精简或分成几条说」，不发送消息

#### Scenario: 语音文字超过 500 字

- **WHEN** 语音识别出的文字加上输入框原有文字超过 500 个字符
- **THEN** 输入框 SHALL 完整保留这些文字，用户点击发送时才弹出「内容太长，请精简或分成几条说」，不发送消息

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
