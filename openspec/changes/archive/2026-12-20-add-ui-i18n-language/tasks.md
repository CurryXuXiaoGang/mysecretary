四片按顺序合并，每片一个 PR。每个任务的分步实现（含完整代码和命令）写在同目录的 `plan-*.md` 里，任务编号和这里一一对应：

| 片 | 计划文件 |
|----|----------|
| 1 语言偏好与基础设施 | `plan-1-foundation.md` |
| 2 Flutter 界面文案 | `plan-2-flutter-ui.md` |
| 3 服务端文案、邮件、协议 | `plan-3-server-text-legal.md` |
| 4 助手与语音 | `plan-4-assistant-voice.md` |

总览、全局约束和文件地图见 `plan.md`。第 4 片合并之前不要发布带语言入口的 App 版本。

## 1. 第 1 片：语言偏好与基础设施

- [x] 1.1 把 `intl` 升到 `^0.20.3`，加入 `flutter_localizations`，新增 `l10n.yaml` 和只含 `appName`、`tabChat`、`settingsLanguage` 等几条的 `app_zh.arb` / `app_en.arb`，生成并提交本地化类；验证：`flutter pub get`、`flutter analyze`、`flutter test` 全部通过
- [x] 1.2 后端新增 `users.language`：迁移 SQL、`User` 实体、`UpdateSettingsDto` 只接受 `zh`/`en`、`GET /users/me` 以及登录、注册响应里的用户资料都返回 `language`；验证：新增的 vitest 通过（默认 `zh`、更新成功、`fr` 返回 400、登录响应带 `language`），迁移文件在测试库上连续执行两次都成功且小于 5000 字节
- [x] 1.3 后端请求语言：`parseLanguage`、基于 `AsyncLocalStorage` 的 `currentLanguage()`、全局中间件接进 `setupApp`、`JwtAuthGuard` 认证后补上用户语言；验证：单元测试覆盖"请求头 > 用户记录 > 中文"和无效请求头，`language.http.spec.ts` 经 `setupApp` 的 HTTP 用例和 `jwt-auth.guard.spec.ts` 新增用例通过
- [x] 1.4 后端注册时把请求语言写进新账号；验证：`auth.service.spec.ts` 新增用例（英文请求注册得到 `en`，无语言信息得到 `zh`）通过
- [x] 1.5 Flutter 语言状态：`AppUser.language`、`LanguageNotifier`（本机选择 > 服务端记录 > 系统语言）、静态的 `AppLanguage.current` 和 `currentL10n()`；验证：单元测试覆盖解析顺序的各种组合、选择持久化、老账号在英文系统上保持中文
- [x] 1.6 Flutter 接入：Dio 拦截器带 `Accept-Language`，`MaterialApp` 接入 `locale` 和本地化代理，`main()` 在 `runApp` 之前读好语言，新增 `test/support/l10n_host.dart` 并给 15 个自建 `MaterialApp` 的测试补上代理；验证：新增的请求头测试通过，`flutter test` 全部通过
- [x] 1.7 Flutter 语言选择面板，接到"我的"页和登录页，底部三个标签改用本地化文案，切换时同步到服务端；验证：widget 测试覆盖登录页切换后已填邮箱保留、切换后底部标签变英文、`PATCH /users/me/settings` 带 `language`、选项自称不随语言变化
- [x] 1.8 防回归闸门：`test/no_hardcoded_cjk_test.dart`（带按文件列出的待迁移白名单）和 `test/l10n_parity_test.dart`（两份 ARB 键一致）；验证：两个测试通过；临时往一个不在白名单里的文件加一个中文字面量，闸门测试失败，撤销后恢复
- [x] 1.9 把新迁移登记到 `docs/database.md` 的迁移表，并在同一文件的 `users` 表描述里补 `language` 列；验证：`grep` 能找到迁移文件名和 `language`

## 2. 第 2 片：Flutter 界面文案

每个页面任务的统一验证：对应文件从 `no_hardcoded_cjk_test` 白名单里删除后测试仍通过；该页的英文渲染测试（`Locale('en')`）断言页面上没有汉字；原有中文断言的测试不改断言仍通过。

- [x] 2.1 登录、注册、找回密码（`login_page`、`register_page`、`forgot_password_page`、`auth_widgets`、`api_error.dart`、`auth_provider` 里的文案）；验证：同上，另加 `errorMessageOf` 在英文下返回英文的单元测试
- [x] 2.2 聊天（`chat_page`，其中三段问候抽成 `greetings.dart` 的纯函数；`message_bubble` 的消息时间抽成 `formatMessageTime`；新增 `date_text.dart` 按语言格式化日期）；验证：同上，另加问候语和消息时间的中英文单元测试，英文下不含"月""日"
- [x] 2.3 日历与任务详情（`calendar_page`、`task_detail_page`、`task.dart` 的层级名和状态词），日期改用 `DateFormat` 按语言格式化；`calendar_page` 里用中文状态文字做颜色判断的逻辑先改成 `TaskStatusKind` 枚举（`calendar_provider` 里只有日志，不用改）；验证：同上，另加层级名、状态词、日期标题和勾选语义标签的英文断言，枚举判断的单元测试
- [x] 2.4 "我的"页及子页面（`settings_page`、`habit_dialog`、`delete_account_dialog`、`avatar_widget`、`about_page`、`feedback_page`、`legal_page` 和 `legal_reconfirm_page` 的界面文字、`onboarding_page`、`app_config.dart`；头像名称、`deleteAccountWarning`、`feedbackPublicNotice` 这些 `const` 改成函数）；验证：同上；英文下 App 内显示的名称为 `mysecretary`
- [x] 2.5 账单（`billing_page`、`refund_rules`、`order_record` 里的默认套餐名、`alipay_payment` 里给用户看的文字），不改任何支付行为；验证：同上，`billing_page_test` 和 `billing_records_test` 在中文下断言不变，另加英文渲染测试和支付失败提示的英文断言
- [x] 2.6 Android 通知渠道名随语言更新；验证：单元测试断言切换语言后以新名称重新创建渠道，通知内容仍是任务标题
- [x] 2.7 iOS 和 Android 原生显示名和权限说明：iOS `InfoPlist.strings`（`en`、`zh-Hans`）和 `CFBundleLocalizations`，Android `res/values/strings.xml`（英文默认）和 `res/values-zh/strings.xml`；验证：`flutter build apk --debug` 成功，`aapt dump badging` 显示默认名为 `mysecretary`，iOS 在 Xcode 里能看到两个本地化版本并在模拟器切换系统语言后权限弹窗语言跟随（手工）
- [x] 2.8 收尾：白名单只剩语言选择面板里两个选项的自称；验证：`no_hardcoded_cjk_test` 白名单仅 1 项，`flutter analyze` 无新增告警，`flutter test` 全绿；在模拟器里用英文逐页走一遍（登录、注册、找回密码、聊天、日历、任务详情、我的、账单、关于、反馈、协议）并记录没有汉字

## 3. 第 3 片：服务端文案、邮件、协议

- [x] 3.1 后端消息目录 `i18n/messages.ts` 和 `t(key, params)`；验证：单元测试断言每个 key 两种语言都有、`en` 里没有汉字、两种语言的占位符集合相同、没有请求上下文时返回中文
- [x] 3.2 面向用户的报错文案改用 `t()`（`email.util`、`password-rules`、`verification-code.service` 的提示、`auth.service`、`tasks.controller`、`tasks.service`、`quota.service`、`jwt-auth.guard`、`chat.controller`、`users.controller`、`feedback.constants`，不碰支付宝、退款、`billing.service` 和内部路径）；验证：现有后端测试不改断言仍通过，另加英文请求头下经 `setupApp` 的 HTTP 测试断言英文提示（含 429 冷却期）
- [x] 3.3 验证码邮件主题和正文按请求语言（实现随 3.2 的 `t()` 一起完成，这一步收尾核对）；验证：`verification-code.service` 的单元测试和 `auth.language.http.spec` 断言英文请求发出英文主题和正文、没有语言信息仍是原来的中文，SES 发送器以 UTF-8 编码的测试通过
- [x] 3.4 `legal_documents.language`：表存在才改的迁移、实体、`findActive(type, language)` 带中文回退、`GET /legal/*` 返回 `language`、`LegalSeed` 按（类型, 语言）分别发布；验证：vitest 覆盖"补发英文版不升版本号且不动中文记录"、"英文缺失回退中文"、"两份文档版本号相同"，迁移连续执行两次成功
- [x] 3.5 起草英文用户协议和隐私政策（用最强的模型），种子文件改名为 `*.zh.html` 并新增 `*.en.html`，给出需要律师确认的条款清单；验证：英文 HTML 与中文版的标签结构逐项对应（`h1`/`h2`/`h3`/`p`/`li`/`table`/`tr` 等数量相同，测试断言），不含汉字，数据存放地、第三方清单、支付宝等关键事实的断言通过；启动后数据库里四份文档版本号相同；App 里退款规则的英文措辞与英文协议第五条（五）一致
- [x] 3.6 客户端协议页端到端：英文界面下打开用户协议和隐私政策得到英文版，在英文界面同意之后切换为中文不再触发重新确认；验证：widget 测试覆盖请求头和重新确认判断，本地起后端手工验证一次

## 4. 第 4 片：助手与语音

- [x] 4.1 系统提示词拆成 `system-prompt.zh.ts`（原文搬出）和 `system-prompt.en.ts`，`buildSystemPrompt(user, lang)` 选择；验证：先在改动前存下中文提示词的黄金文件，拆分后逐字比对一致；两份规则编号连续且条数相同、都含"工具成功之后才能说办好"硬规则；英文版无汉字、开头和结尾都要求用英文回复；现有提示词和守卫测试（默认中文）不改断言仍通过
- [x] 4.2 防编造守卫、兜底文案和纠正提示按语言：`claimsTaskChange(text, lang)`、`HONEST_FAILURE_TEXT`、`CORRECTION_PROMPT`；验证：中文的命中和不命中用例不变，英文新增命中用例（含汇报格式清单行）和不命中用例（"You have 3 tasks scheduled today" 等），纠正失败时英文如实告知
- [x] 4.3 `chat.service` 取请求语言传给 `llm.service` 的 `streamChat`（连同 `buildTools`），撤销时间的格式按语言；验证：`chat.service` 测试断言英文请求传 `en`、无语言信息传 `zh`，撤销时间的中英文格式单元测试通过，中文请求的提示词与改动前逐字一致（沿用 4.1 的黄金文件）
- [x] 4.4 夜间批量按 `user.language` 追加标题语言规则；验证：单元测试断言英文用户的排期提示词含"title 用英文书写"，中文用户的提示词与改动前一致
- [x] 4.5 语音：`startSpeech` 带 `locale` 和 `prompt`，Swift 和 Kotlin 不再写死 `zh-CN`，原生只返回错误码、Flutter 映射为本地化文案，TTS 每次朗读前按语言设置；验证：Dart 单元测试断言传给原生的 `locale`、错误码到文案的映射，真机（iOS）手工验证英文识别和英文朗读（归档时备注：识别部分——给原生传 `locale` 和错误码映射——已被 `add-streaming-voice-input`（#59）的后端流式转写取代，识别改为中英文自动识别；语音朗读跟随语言仍然有效，主规格只同步这一部分）
- [ ] 4.6 用真实模型跑英文实测清单（9 条，见 `plan-4-assistant-voice.md`），含"聊天历史是中文但当前为英文""诱导不调用工具就说办好"；验证：每条按清单里的通过标准记录结果，不通过的先调英文提示词，不放宽守卫（归档时备注：未逐条记录结果。线上由用户手工实测，实测中发现的问题已修复：英文输入标题被存成中文 #61、删除/撤销只回一句话而没动手 #65，另有英文点数显示成 `#` #60；各条的回复原文没有留存。生产模型为 DeepSeek，我这边没法连真实模型。）
- [x] 4.7 文档同步与收尾：根 `README.md`、`docs/`（architecture、database、local-development、configuration）、`frontend/SETUP.md`、`backend/SETUP.md` 里涉及界面语言、表结构、种子文件名的描述；整理归档时 `openspec/config.yaml` 需要补充的两处；验证：`grep` 无语言后缀的旧种子路径（`seeds/` 下的 `terms.html`、`privacy.html`）在仓库里没有残留，`openspec validate add-ui-i18n-language --strict` 通过


## 5. 未做事项（归档时记录，将来再做）

中英文已于 2026-12-20 上线，用户在线上实测后认为问题不大，下面这些没做，记在这里，做的时候勾掉。

**手工验证（需要真机或真实模型）**

- [ ] 5.1 任务 4.6 的 9 条英文实测清单（`plan-4-assistant-voice.md`），逐条记录结果和回复原文。线上已手工实测过，没有留存记录；以后改英文提示词或守卫时，要重跑全部 9 条并记录
- [ ] 5.2 iOS 真机：英文界面下的语音识别、语音朗读、切换语言后下一条回复用新语言朗读、拒绝权限后的提示（识别已改为 #59 的后端流式转写，中英文自动识别，不再按界面语言）
- [ ] 5.3 用英文把每个页面走一遍：登录、注册、找回密码、聊天、日历、任务详情、我的、账单、关于、反馈、协议，确认没有汉字和溢出（任务 2.8 的手工部分）
- [ ] 5.4 手机系统语言为英文、中文时，桌面上的 App 名称和权限弹窗语言（iOS `InfoPlist.strings`、Android `values` 与 `values-zh`），以及 App 内选择语言不改变桌面名称

**需要别人确认或决定**

- [ ] 5.5 英文用户协议和隐私政策请律师确认，条款清单在同目录 `legal-review.md`（含 V1.3 联网搜索服务商 Tavily 的披露译文，以及中文版退款措辞前后不一致的问题）
- [ ] 5.6 英文下支付宝图标目前是占位字母 `A`，换成正式 logo
- [ ] 5.7 iOS `project.pbxproj` 里本地化文件是用文本编辑登记的（构建已验证），在 Xcode 里确认一次登记正常
- [ ] 5.8 系统日历名称仍是「我的秘书」，英文手机上会看到中文名。它同时是查找已有日历的标识，改名要做迁移，否则老用户会多出一个日历

**观察项（出现问题再处理）**

- [ ] 5.9 看线上日志里守卫的触发情况：`模型没有调用工具就声称已办好` 和 `模型只查询过、没有改动任务就声称已办好`。频率高或内容里出现漏拦的说法，就补词表；仍复现“说办好却没动手”，再考虑按用户意图强制调用修改工具（见 `fix-guard-after-lookup` 的 design.md）
- [ ] 5.10 `query_tasks` 返回给模型的状态词仍是中文（设计如此，工具返回不翻译）；如果英文回复里出现状态词用错，再按语言给英文状态词
- [ ] 5.11 英文守卫对第一人称否定句（如 "I scheduled nothing for you"）会误拦一次，纠正后通常能正常发出；如果线上常见再收窄
- [ ] 5.12 日历页 `statusKind` 里按时间判断的几个分支（进行中、未开始、未确认）没有单元测试
