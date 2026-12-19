## Context

动机和范围见 proposal.md，行为要求见 `specs/`。这里只记下现状里决定做法的约束：

- Flutter 端没有任何本地化设施：39 个文件约 476 行带中文，真正的字符串字面量约 330 个（`billing_page.dart` 49、`settings_page.dart` 44、`avatar_widget.dart` 43、`onboarding_page.dart` 30 最多）。`intl` 只在账单页用了一次 `DateFormat`，其余日期靠手拼"月""日"。状态管理是 `StateNotifierProvider`（`flutter_riverpod ^2.5.1`），本地偏好用 `shared_preferences`（`AvatarNotifier` 是现成范例）。
- 现有 Flutter 测试：34 个文件含中文，其中 15 个自己搭 `MaterialApp`（没有本地化代理）。页面改成取本地化文案之后，这些宿主必须补上代理，否则取不到文案。
- 后端：约 38 处面向用户的报错文案分散在 12 个文件；`email/send-code`、`register`、`login`、`password/reset` 和协议三个接口是 `@Public()`，调用时没有用户记录；夜间批量没有请求。
- 防编造守卫（`llm.service.ts` 的 `CLAIM_PATTERNS`、`UNDO_CLAIM_PATTERN`）靠中文词匹配，`streamChat` 里以"这一轮没有成功调用写入工具 + 回复声称办好"为条件拦截并重试一次，仍失败则发 `HONEST_FAILURE_TEXT`。现有测试 `llm.service.guard.spec.ts` 专门保护"只查询、列清单不能被误拦"。
- `legal_documents` 在 `backend/migrations/` 里没有建表 SQL（开发和测试靠 `synchronize`，生产的表是历史上建好的），且实体上没有唯一约束。`LegalSeed` 只看"生效版本是否等于 `LEGAL_CURRENT_VERSION`"。
- 语音：`chat_page.dart:85` 的 TTS、`AppDelegate.swift:69` 的 `SFSpeechRecognizer`、`MainActivity.kt:44` 的 `RecognizerIntent` 写死 `zh-CN`；原生错误文案（"语音识别权限被拒绝"）经 `PlatformException.message` 直接显示给用户。
- 原生：iOS `Info.plist` 里有显示名和 4 条中文权限说明；Android `AndroidManifest.xml` 里 `android:label="我的秘书"`，`res/values/` 只有 `styles.xml`。
- 工具链：Flutter 3.47.2 / Dart 3.13.2；`flutter pub add flutter_localizations --sdk=flutter --dry-run` 已验证它要求 `intl ^0.20.3`，而项目锁在 `0.19.0`。`flutter gen-l10n` 的 `synthetic-package` 已废弃，生成文件写在 `output-dir`，需要提交进仓库。

## Goals / Non-Goals

**Goals:**

- 一套语言流转机制（客户端选择 → 请求头 → 服务端记录），让所有需要语言的地方（报错、邮件、协议、助手、批量）取同一个值。
- 新增面向用户的文案时，漏写某一种语言会在编译或测试阶段失败，而不是上线后才发现。
- 每一片合并后线上都能正常工作：新旧客户端和新旧后端任意组合都不报错。

**Non-Goals:**

- 不引入第三方 i18n 库；不做运行时从服务端下发翻译包。
- 不为模型看的内容（工具描述、工具返回给模型的状态词）做翻译；它们不面向用户。
- 不做"一句话一句话地检测用户用什么语言"；回复语言只看设置。
- 不改变任何计费、支付、配额行为。

## Decisions

### D1. 语言值只有 `zh` 和 `en`；来源三层，本机明确选择最优先

客户端当前语言 = 本机明确选择 ?? （已登录时）服务端用户记录的语言 ?? 系统语言（`languageCode == 'zh'` 用 `zh`，否则 `en`）。服务端一次请求的语言 = 请求头 ?? 用户记录 ?? `zh`。

- **为什么本机优先、服务端次之：**"老账号升级后保持中文"要求在没有本机选择时用服务端值（老账号默认 `zh`），而不是系统语言；用户明确选过之后又该以用户这台设备上的选择为准。
- **放弃"只存本机"：**登录前接口和夜间批量读不到本机，邮件和批量标题无从得知语言。
- **放弃"只存服务端"：**登录页没有账号，没法先选语言再注册；每次切换还要等网络。
- **放弃"本机永远优先、不看服务端"：**英文系统上的老用户升级后会无征兆地变成英文，违反"已有用户保持中文"。
- **接受的代价：**英文系统的新设备上登录一个中文账号，登录后界面会切成中文（规格里有对应场景）。这是服务端值生效的直接结果，用户可以在登录页或"我的"页随时改。

### D2. 请求头用 `Accept-Language`，值只发 `zh`/`en`；服务端宽松解析

客户端的 Dio 拦截器读一个同步的静态当前语言（`AppLanguage.current`），不在每次请求里读 `SharedPreferences`。服务端取第一项的主语言（`en-US` → `en`），不是 `zh`/`en` 视为没有。放弃自定义头（如 `X-App-Language`）：标准头对 curl 调试、协议页 WebView 以外的第三方调用都更自然，宽松解析也让浏览器直接访问协议接口时能用。

### D3. 服务端：请求级语言用 `AsyncLocalStorage`，提示词和守卫显式传参

- 报错、邮件、协议等"面向用户的短文案"在十几个文件里抛出，逐层给每个方法加 `lang` 参数会让改动面和测试面都很大。做法：全局中间件（放在 `setupApp`，使 `main.ts` 和集成测试共用）把请求头里的语言放进 `AsyncLocalStorage`；`JwtAuthGuard` 认证成功后把 `user.language` 补进同一个存储；`currentLanguage()` 返回 头 ?? 用户 ?? `zh`；`t(key, params)` 用它取文案。**没有请求上下文时（单元测试、批量）`currentLanguage()` 返回 `zh`**，所以现有断言中文的后端测试不用改。
- 助手的提示词、守卫、兜底文案是语义关键路径，**显式传 `lang` 参数**（`buildSystemPrompt(user, lang)`、`claimsTaskChange(text, lang)`、`streamChat(..., lang)`），测试也更直接。夜间批量用 `user.language`。
- 放弃 `nestjs-i18n` / `i18next`：为约 40 条文案新增依赖和 JSON 目录，类型安全也弱；放弃"异常里放 key、过滤器翻译"：要改动所有异常形状，现有测试断言的是消息文本。

### D4. 后端消息目录是带类型的 TypeScript 对象

`backend/src/i18n/messages.ts` 导出 `MESSAGES`，每个 key 同时有 `zh` 和 `en`；占位符用 `{name}`。TypeScript 类型保证两种语言都写了；单元测试保证 `en` 里没有汉字、`zh` 和 `en` 的占位符集合相同。放弃按语言拆成两个文件：key 和两个译文放在一起，改一条不会漏另一条。

### D5. Flutter：官方 `gen-l10n` + ARB，中文为模板

`l10n.yaml`：`arb-dir: lib/l10n`、`template-arb-file: app_zh.arb`、`nullable-getter: false`；生成的 `app_localizations*.dart` 提交进仓库。中文做模板，因为现有文案本来就是中文，迁移时直接搬。键名按页面分组（`settingsTitle`、`loginSubmit`），带参数的用 ICU（`{count, plural, ...}`）。放弃 `easy_localization`/`slang`：多一个依赖，而官方方案已覆盖需求。`test/l10n_parity_test.dart` 保证 `app_en.arb` 的键集合和 `app_zh.arb` 完全一致。

### D6. 没有 `BuildContext` 的地方：`currentL10n()`

Provider 和服务（`auth_provider` 的登录失败文案、`api_error.dart`、聊天问候、通知渠道名）拿不到 `BuildContext`。做法：`LanguageNotifier` 每次状态变化时同步写静态的 `AppLanguage.current`，`currentL10n()` 返回 `lookupAppLocalizations(Locale(AppLanguage.current))`。页面里仍然用 `context.l10n`，这样语言变化会触发重建；非页面代码拿到的是"产生文案那一刻"的语言，错误提示这类一次性文案可以接受。

### D7. 模型里的文案搬到界面层

`Task.levelName`、`Task.displayStatus` 返回中文，属于界面文案。改成接收 `AppLocalizations` 的扩展方法（`TaskLabels(l10n).level(task)`），模型不再含汉字。`OrderRecord` 里的状态文案同理。

### D8. 默认值迁移：`users.language NOT NULL DEFAULT 'zh'`

新增可重复执行的迁移：`ALTER TABLE users ADD COLUMN IF NOT EXISTS language varchar(5) NOT NULL DEFAULT 'zh'`，加 `CHECK (language IN ('zh','en'))`。老账号自然落到 `zh`；注册时由服务端写入请求语言。`legal_documents` 同样加 `language`，但因为这张表在迁移目录里没有建表 SQL，迁移要写成"表存在才改"（`DO $$ ... to_regclass('public.legal_documents') ...`），避免在没有这张表的环境里让整条发布流水线中止。

### D9. 协议：中英共用版本号，按（类型, 语言）分别发布

- `legal_documents` 加 `language`；`findActive(type, language)` 找不到时回退中文；`GET /legal/version` 和 `POST /legal/agree` 只看中文那份的版本号（四份版本号恒相同）。
- `LegalSeed` 对（类型 × 语言）逐一检查：生效版本已是 `LEGAL_CURRENT_VERSION` 就跳过。所以**补发英文版不需要升版本号**，老用户不会被要求重新确认一份没变的中文协议。
- 种子文件改名为 `terms.zh.html`、`privacy.zh.html`，新增 `terms.en.html`、`privacy.en.html`（`nest-cli.json` 里的 `legal/seeds/*.html` 已覆盖）。
- 约束写进 `legal.seed.ts` 的常量注释里：以后改任何一份文档，必须同时改另一种语言并升版本号，否则会出现两种语言内容不一致。
- 英文版由最强模型起草忠实译本，并列出需要律师确认的条款（管辖法律、跨境传输、个人信息保护法依据）。放弃"英文用户也只看中文协议"：英文用户看不懂就不是有效同意。

### D10. 助手提示词：每种语言一份完整文本，加一致性测试

`chat/prompts/system-prompt.zh.ts`（原文搬出来）和 `system-prompt.en.ts`，统一由 `buildSystemPrompt(user, lang)` 选。放弃"一份中文提示词加一句 reply in English"：规则 10 里的完成态说法（「刚送完娃回来」）和汇报示例本身带语言；模型倾向用提示词的语言回复，英文用户更容易出现回复串回中文。英文提示词里在开头和末尾都明确"必须用英文回复，即使聊天历史是中文"。工具描述、工具返回给模型的状态词保持原样不翻译（模型读得懂，不面向用户），`CORRECTION_PROMPT` 因为会直接影响下一条回复的语言，按语言各一份。

两份提示词共用的约束用测试守住：规则编号都是 1 到 N 连续（现有 `llm.service.prompt.spec.ts` 对两份都跑）；两份都含"只有工具成功之后才能说办好"的硬规则（现有 `llm.service.guard.spec.ts:186` 的断言对两份都跑）；两份规则条数相同。

### D11. 守卫：保留与语言无关的汇报格式，英文补一组窄的第一人称完成态

`claimsTaskChange(text, lang)`：

- 公共：`^·\s.+·\s*\d{1,2}[:：]\d{2}`（汇报格式）两种语言都生效。
- 中文：原来的词表不变。
- 英文：只匹配"第一人称完成态"和"被动完成态"——`I've (just |already )?(scheduled|created|added|booked|deleted|removed|updated|moved|rescheduled|marked)`、`I (scheduled|created|…)`、`(has|have) been (scheduled|created|…)`、`all set`、`you're all set`；撤销类：`I've (undone|reverted|rolled back|restored)`、`(changes|it) (has|have) been (undone|reverted)`。
- **刻意不匹配**单独的过去分词（`scheduled`、`created`），因为英文里它们也是形容词，查询回复 "You have 3 tasks scheduled today" 会被误判成声称办好，导致白白多调一次模型，甚至把一条正常回复换成"没有操作成功"。代价是少数不用第一人称的完成态说法（"Your meeting is scheduled for 3pm"）会漏过；用汇报格式匹配和下面的实测补一部分。

放弃"完全不做英文词匹配、只靠汇报格式"：模型不用固定格式、直接说 "Done, I've added it" 时就没有任何防线。

### D12. 夜间批量只加一条语言规则

`generateSchedule` 的提示词是给模型的 JSON 排期指令，保持中文；按 `user.language` 追加一条"title 字段用英文/中文书写"。批量没有请求，语言只能取用户记录；排期逻辑本身不改，也不为它单独做一份英文提示词。

### D13. 语音：语言作为参数传给原生，原生只返回错误码

`startSpeech` 带 `{ locale: 'zh-CN' | 'en-US', prompt: <本地化文案> }`；Swift 和 Kotlin 不再写死 `zh-CN`。原生错误改为只返回稳定的 `code`（`PERMISSION_DENIED`、`UNAVAILABLE`、`AUDIO_ERROR`），Flutter 按 `code` 映射本地化文案，`message` 只作为日志。TTS 在每次朗读前按当前语言 `setLanguage`。

### D14. 原生层用系统机制，默认英文

iOS：`Info.plist` 里的显示名和权限说明改为英文，新增 `en.lproj/InfoPlist.strings` 和 `zh-Hans.lproj/InfoPlist.strings`，并在 `Info.plist` 声明 `CFBundleLocalizations`。Android：`android:label="@string/app_name"`，`res/values/strings.xml` 为 `mysecretary`，`res/values-zh/strings.xml` 为"我的秘书"。因此系统语言既不是中文也不是英文时显示英文，和 App 内"其余一律英文"一致。这两层不受 App 内选择影响，规格里已写明。

### D15. 测试：宿主统一成中文，既有断言基本不动

新增 `test/support/l10n_host.dart`：提供 `testLocalizationsDelegates`、`testSupportedLocales` 和 `localizedApp(...)`，默认中文。15 个自建 `MaterialApp` 的测试补上三个参数；断言中文的测试因此不用改。每个页面另加一个英文渲染测试：用 `Locale('en')` 渲染，断言页面上没有汉字。新增 `test/no_hardcoded_cjk_test.dart` 扫描 `lib/` 里非注释的汉字字面量，带一份按文件列出的待迁移白名单——这份白名单是迁移的进度表，每迁完一个页面就删掉对应条目，最终只剩语言选择面板里两个选项的自称。

### D16. 切片与发布顺序

四片按依赖顺序合并，每片都兼容新旧两端：

| 组合 | 行为 |
|---|---|
| 新客户端 + 旧后端 | 请求头被忽略；`PATCH language` 被校验管道丢弃（`whitelist: true`）；`GET /users/me` 没有 `language`，客户端按 `zh` 处理 |
| 旧客户端 + 新后端 | 没有请求头 → 用户记录（默认 `zh`）→ 中文，和现在一致 |

迁移由后端流水线在发布新镜像之前自动执行。第 4 片合并之前不要发布带语言入口的 App 版本，否则英文用户会遇到英文界面配中文助手。这是发布节奏的约束，不加功能开关（避免多一套要清理的代码）。

## Risks / Trade-offs

- **[DeepSeek 在英文提示词下是否稳定用英文回复、汇报格式是否走样]** → 第 4 片包含一份固定的英文输入清单（8 条，含聊天历史是中文的情况），用真实模型逐条跑，通过标准写在任务里；不通过就调英文提示词，不放宽守卫。
- **[英文守卫的漏判]** → D11 的保守选择；漏判的后果是用户看到一句"已办好"但任务没变，和现在中文守卫之外的漏判同级。实测清单里专门加几条"不调用工具就想声称办好"的诱导输入观察。
- **[`intl` 从 0.19 升到 0.20.3]** → 第 1 片第一个任务就做，立即跑 `flutter analyze` 和全部测试；`table_calendar`、`DateFormat` 是受影响面。
- **[迁移文案时漏掉带参数的字符串或复数]** → `no_hardcoded_cjk_test` 白名单是硬闸门；英文渲染测试断言无汉字；ARB 键一致性测试。
- **[译文质量]** → 机器起草、没有英语母语审校；只保证含义准确、语气一致。上线前建议找一位英文读者过一遍界面。
- **[协议英文版的法律风险]** → 起草的是忠实译本，不构成法律意见；`LEGAL_CURRENT_VERSION` 注释和交付说明里列出需要律师确认的条款。
- **[启动闪烁]** → `main()` 里先读本机语言、再恢复会话，两件事都完成之后才 `runApp`，第一帧就是最终语言。
- **[静态当前语言是全局状态]** → 只在 `LanguageNotifier` 里写、其余只读；测试里提供重置函数。

## Migration Plan

1. 第 1 片合并时，后端流水线自动执行 `users.language` 迁移（增量、可重复、有默认值），然后发布新镜像。
2. 第 3 片合并时自动执行 `legal_documents.language` 迁移；新镜像启动后 `LegalSeed` 补发英文协议（版本号不变）。
3. `docs/database.md` 的迁移表补上两个新文件（流水线自动执行，不需要手工操作）；全新部署由 `deploy/db-init.sh` 按实体建表，新列自然带上。
4. 回滚：两个迁移都是加列，旧代码不读这些列，回滚代码不需要回滚数据库。
5. `openspec/config.yaml` 里"界面"和"语言"两段背景在归档时同步（本次不改）。

## 与旧文档不一致的地方

- `openspec/specs/voice/input` 写明识别语言 `zh-CN` 和朗读语言 `zh-CN`：本次改为跟随语言设置，已在 delta 里修改。
- `openspec/specs/legal/consent` 写明"用户协议和隐私政策共用同一个版本号"：本次扩展为中英四份共用，并新增"补发英文版不升版本号"的场景。
- `openspec/specs/user/profile-settings` 的"获取当前用户信息"列出 12 个字段：本次变为 13 个。
- `openspec/specs/user/appearance` 写"App 内不提供手动切换外观的入口"：与本次无冲突（语言有手动入口，外观没有），无需修改。
- `docs/database.md` 的 `legal_documents` 和 `users` 表描述需要补 `language` 列（文档同步任务里处理）。
- `openspec/config.yaml` 的 `context` 里"产品：「我的秘书」"和"语言：所有文档一律用中文"：产品英文名为 mysecretary，文档语言仍是中文，归档时只补充前者。
