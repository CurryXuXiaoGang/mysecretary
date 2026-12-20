# 界面与产品国际化（中文 / 英文）实现计划总览

> **给执行计划的 agent：** 必须使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务执行。步骤用复选框（`- [ ]`）跟踪。每一片一个 PR，片内每个任务一次提交。

**目标：** 让英文用户能完整使用「我的秘书」：用户在界面选择中文或英文，选择经 `Accept-Language` 到达服务端，界面、报错、验证码邮件、用户协议、助手回复、语音识别与朗读都跟着变。

**架构：** 客户端是语言的来源（本机明确选择 > 服务端记录 > 系统语言），每个请求带 `Accept-Language`，登录后同步到 `users.language`；服务端用 `AsyncLocalStorage` 保存请求语言，短文案经带类型的消息目录取用，助手提示词、守卫、批量显式传语言参数；Flutter 端用官方 `gen-l10n` + ARB。

**技术栈：** NestJS + TypeORM + vitest（后端）；Flutter 3.47 + Riverpod（`StateNotifierProvider`）+ `flutter_localizations` + `intl ^0.20.3`（前端）。

**规格：** 同目录的 `proposal.md`、`design.md`、`specs/`。计划里每个决定都出自 `design.md` 的 D1–D16，行为要求出自 `specs/`。

## 全局约束

下面每一条对所有任务都成立；数值照抄自规格和设计，不要凭印象改。

- 语言值只有 `zh` 和 `en`。请求头 `Accept-Language` 只发这两个值；服务端取第一项的主语言（`en-US` 按 `en`），既不是 `zh` 也不是 `en` 的视为没有。
- 服务端一次请求的语言 = 请求头 ?? 用户记录 ?? `zh`。客户端当前语言 = 本机明确选择 ?? （已登录时）服务端用户记录 ?? 系统语言（`languageCode == 'zh'` 用 `zh`，其余 `en`）。
- 数据库：`users.language varchar(5) NOT NULL DEFAULT 'zh'` 带 `CHECK (language IN ('zh','en'))`；`legal_documents.language` 同样；迁移只加列、可重复执行、不超过 5000 字节、文件名 `backend/migrations/YYYY-MM-DD-*.sql`，今天是 2026-12-19。
- 协议：中英四份文档共用 `LEGAL_CURRENT_VERSION`；补发英文版 MUST NOT 升版本号；请求的语言没有有效文档时回退中文。
- 助手：回复语言只看请求语言；任务标题用用户原话；汇报格式 `· 任务名 · 时间` 两种语言相同；守卫英文只匹配第一人称和被动完成态，不单独匹配 `scheduled`、`created` 这类过去分词。
- 不碰支付：`billing/alipay/*`、`order-refund`、`billing.service.ts` 里的后端文案不改；账单页的界面文字要翻译，但不改任何支付行为。
- 内部信息保持中文：后端日志、`debugPrint` 日志、错误分诊、反馈同步内容。
- 英文产品名是 `mysecretary`；英文文案风格：简短、口语、不翻译腔。
- Flutter 页面颜色、字号、圆角只从 `context.colors`、`AppText`、`AppRadius` 取，不写裸色值。
- 后端测试 `cd backend && npm test`，lint `npm run lint`；前端 `cd frontend && flutter analyze && flutter test`。依赖数据库的后端测试在连不上库时会自动跳过，执行前确认本机 PostgreSQL 在跑，否则这些测试没有被真正执行。
- 注释默认不写，必须写时一行；文档一律中文。
- 提交信息用中文，一句话说清为什么，结尾带 `Co-Authored-By: Claude <noreply@anthropic.com>`；不使用 `--no-verify`；没有用户明确要求不要 push。

## 文件地图

**后端新增**

| 文件 | 职责 |
|---|---|
| `backend/src/i18n/language.ts` | `Language` 类型、`DEFAULT_LANGUAGE`、`parseLanguage` |
| `backend/src/i18n/language-context.ts` | `AsyncLocalStorage`、`languageMiddleware`、`currentLanguage()`、`setUserLanguage()`、`runWithRequest()` |
| `backend/src/i18n/messages.ts` | 带类型的消息目录 `MESSAGES` 和 `t(key, params?)` |
| `backend/src/chat/prompts/system-prompt.zh.ts`、`system-prompt.en.ts`、`index.ts` | 两份完整系统提示词和选择函数 |
| `backend/migrations/2026-12-19-user-language.sql`、`2026-12-19-legal-language.sql` | 两个增量迁移 |
| `backend/src/legal/seeds/terms.en.html`、`privacy.en.html` | 英文协议；原 `terms.html`、`privacy.html` 改名为 `*.zh.html` |

**后端修改**：`users/entities/user.entity.ts`、`users/users.service.ts`、`users/users.controller.ts`、`app.setup.ts`、`common/guards/jwt-auth.guard.ts`、`auth/auth.service.ts`、`auth/email.util.ts`、`auth/verification-code.service.ts`、`tasks/tasks.controller.ts`、`tasks/tasks.service.ts`、`chat/quota.service.ts`、`chat/chat.controller.ts`、`chat/chat.service.ts`、`chat/llm.service.ts`、`batch-compute/batch-compute.service.ts`、`legal/*`。

**前端新增**

| 文件 | 职责 |
|---|---|
| `frontend/l10n.yaml`、`frontend/lib/l10n/app_zh.arb`、`app_en.arb` | 本地化配置和资源（生成的 `app_localizations*.dart` 也提交） |
| `frontend/lib/l10n/app_language.dart` | 静态当前语言 `AppLanguage.current`、`systemLanguageCode()`、`currentL10n()` |
| `frontend/lib/l10n/l10n_ext.dart` | `context.l10n` |
| `frontend/lib/providers/language_provider.dart` | `LanguageState`、`LanguageNotifier`、`languageProvider` |
| `frontend/lib/widgets/language_picker.dart` | 语言选择面板和 `languageSelfName` |
| `frontend/test/support/l10n_host.dart` | 测试宿主：`testMaterialApp`、`testMaterialAppRouter`、`testLanguageOverride` |
| `frontend/test/language_provider_test.dart`、`api_language_header_test.dart`、`language_picker_test.dart`、`no_hardcoded_cjk_test.dart`、`l10n_parity_test.dart` | 新增测试 |
| `frontend/ios/Runner/en.lproj/InfoPlist.strings`、`zh-Hans.lproj/InfoPlist.strings` | iOS 原生文案 |
| `frontend/android/app/src/main/res/values/strings.xml`、`values-zh/strings.xml` | Android 应用名 |

## 任务与计划文件对照

任务编号和 `tasks.md` 一一对应；每个任务在对应文件里叫"任务 X.Y"。

| 任务 | 内容 | 文件 |
|---|---|---|
| 1.1–1.9 | 语言偏好与基础设施 | `plan-1-foundation.md` |
| 2.1–2.8 | Flutter 界面文案 | `plan-2-flutter-ui.md` |
| 3.1–3.6 | 服务端文案、邮件、协议 | `plan-3-server-text-legal.md` |
| 4.1–4.7 | 助手与语音 | `plan-4-assistant-voice.md` |

## 执行顺序与发布

1. 按 1 → 2 → 3 → 4 的顺序合并，不要并行开多片：第 2 片依赖第 1 片的测试宿主和闸门，第 4 片依赖第 3 片的消息目录。
2. 每片开始前 `git pull --rebase origin main`，每片结束前跑一遍完整测试（后端 `npm test && npm run lint`，前端 `flutter analyze && flutter test`）。
3. 新旧客户端和新旧后端的任意组合都不能报错（见 `design.md` D16 的表）。第 4 片合并之前不要发布带语言入口的 App 版本。
4. 全部任务完成后，用 `/opsx:verify` 对照规格检查，再用 `/opsx:archive` 归档；归档时 `openspec/config.yaml` 的 `context` 里要补两处（英文名 `mysecretary`、界面有语言入口），本次不改。
