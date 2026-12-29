# 实施计划：语言和 curryxu.com 账号合一

Spec：同目录 `specs/`；做法：`design.md`；接口：`/Users/cxu160/curryxuxiaogang/curryxu` 的 `feature/add-shared-language` 分支 `docs/contracts/login.md` 3.2 和第 4 节（只读，用 `git show`）。

## Global Constraints

- `language_rev` 只认 0 到 2147483647 的整数。没有这一项和 0 是两回事；0 一律按没选过处理，不管带没带 `language`。语言只认 `zh`、`en`。
- 库里语言和次数只在「次数更大」时由账号值覆盖（条件更新，带 `status = 1`）。
- 只有用户点选才写账号（字段 `accountLanguage`）；启动、登录、恢复会话 SHALL NOT 发任何语言写请求；失败不补写。
- 令牌不带 `language_rev`：资料对外 `languageRev` 为 0；`accountLanguage` 只写本地、不动次数。
- 旧字段 `language`：只写秘书，且只在库里次数为 0 时写；不记 `setting_changed`。
- `setting_changed`（key `language`）只在用户点选且值真的变了时记；从令牌跟随不记。不改 `backend/src/analytics/events.json` 和任何事件字段。
- 昵称那条结构保证不动：测试账户里 `Session.account` 仍然没有。
- 退出登录后 App 和网页都保留最后一次的语言：包括账号没选过、本机也没点过（当时显示的是秘书记录）的情况，退出时把正在显示的语言记到本机，重开后仍是它。
- 先写失败的测试再实现。注释和测试名用中文。仓库公开，测试数据不放真实个人信息。
- 后端：`cd backend && ./node_modules/.bin/vitest run`（别用 npx）、`./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`、`npm run lint`。连库测试必须真跑。
- 网页：`cd web` 里按 package.json 的 test、typecheck/build 脚本。App：`cd frontend && flutter test`、`dart analyze`（别用 flutter analyze，路径含中文会崩）。前后端测试不同时跑。
- 提交信息末尾加 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`。不 push，不用 git stash，不用 `git add -A`。

## Task 1: 后端数据、同步和会话解析（tasks.md 1.1、1.2、2.1、2.2）

照 `session/nickname-sync.ts` 的形状做。迁移 `backend/migrations/2026-12-31-language-rev.sql`（`ADD COLUMN IF NOT EXISTS language_rev integer NOT NULL DEFAULT 0`，跟 nickname-rev 的迁移测试和部署接线一致）。`User.languageRev`。新文件 `session/language-sync.ts`：
- `parseLanguageRev(raw): number | undefined`
- `push(token, language)` → `{applied, language, languageRev}`，超时 5 秒；400 抛 LanguageRejected，其他一切失败（含 401/403/404、超时、看不懂）抛 LanguageUnavailable。`applied:false` 且 `language:null` 是合法响应。
- `adopt(userId, language, rev)`：`language_rev < rev` 才写。
- `saveLocal(userIds, language, {onlyUnchosen})`：只写本地语言；`onlyUnchosen` 时加 `language_rev = 0`。
- 抄主人语言到测试账户那一行（值不同才写）。
`Session.languageAccount?: { token: string; ownerId: string }`：令牌带合法 `language_rev` 时两种账户都给；守卫挂到请求上。`Session` 还要让接口层知道测试账户的主人编号（令牌不带 `language_rev` 时本地写要连主人那行一起写），做法自定（例如 `ownerId` 单独给）。跟随账号语言只作用于令牌本人、放在换测试账户之前；进测试账户时抄主人那行的 `language`、`language_rev`。建资料：`language_rev > 0` 且语言合格用令牌语言，否则请求语言，次数照存。
测试覆盖 `specs/auth/local-profile`、`specs/auth/test-account` 每个场景，外加：次数相等或更小不写、rev 0 带 language 不写、并发请求、没带 `language_rev`、跟随不记 `setting_changed`、语音握手。

## Task 2: 设置接口和资料（tasks.md 3.1）

`UpdateSettingsDto.accountLanguage`（`zh`/`en`）；与 `nickname` 同时出现返回 400。`PATCH /users/me/settings` 带它时放在最前面：有 `languageAccount` → `push` → `adopt` 写主人（返回次数不更大就不存，仍算成功），当前是测试账户时再抄到测试账户；400 原样返回；`LanguageUnavailable` → 503（`i18n/messages.ts` 加中英文案），同请求其他字段一概不写。没有 `languageAccount` → 本地写当前账户（测试账户连主人），不动次数。记 `setting_changed` 只在本次请求前后当前账户的语言不同时。`toUserProfile` 加 `languageRev`：没有 `languageAccount` 时一律 0；所有返回资料的地方（`GET /users/me`、`PATCH`、测试账户切换接口）都一致，切换接口返回的测试账户语言也要是主人的。
测试：HTTP 测试覆盖 `specs/user/profile-settings` 每个场景，含旧字段零外调、503 时同请求字段不变、测试账户里写主人账号、测试账户里昵称仍零外调、退回旧版。

## Task 3: App（tasks.md 4.1）

`models/user.dart` 加 `languageRev`（缺省 0）。`language_provider.dart`：`languageRev > 0` 用账号语言并写进本机键 `appLanguage`；否则本机 → 秘书记录 → 系统。删 `syncIfNeeded` 和启动/登录时的一切语言写请求。`choose` 立即切换、记本机、已登录时 `updateSettings({'accountLanguage': code})` 一次，失败吞掉不补。保存进行中忽略服务端语言；记住见过的最大次数，`0 < rev < 见过的` 时忽略，退出或换账户时清掉。只在资料真的更新（user 对象变化）时应用，避免无关状态变化用旧资料盖回去。`auth_provider.dart` 的 `updateSettings` 手工拼资料处要带上 `language`、`languageRev`，传 `accountLanguage` 时把 `language` 拼成所选值（这样随后的重取资料失败也不会弹回旧语言）。
测试覆盖 `specs/user/language` 每个场景。

## Task 4: 网页（tasks.md 5.1）

开着的 PR #143、#144、#150 都改 `App.tsx`（前两个还改 `i18n.ts`、`Settings.tsx`），所以改动要小而集中：逻辑尽量放新文件或 `session.ts`，`App.tsx` 只加几行。
- `types.ts`：`User.languageRev`，设置补丁类型加 `accountLanguage`。
- `session.ts` 删语言写回。账号语言在每次取到资料时应用：`languageRev > 0` 时 `setLang(user.language, true)`（记到本机，退出后沿用）；0 时保持现有规则（没有明确选择用秘书记录的，且不记为明确选择）。
- 保存进行中发出或返回的取资料不得把刚选的语言改回去。
- `Settings.tsx` 发 `accountLanguage`；`saveSettings` 成功后要把 `language`、`languageRev`、`assistantName` 并进资料。
测试覆盖 `specs/web/access`、`specs/web/account` 场景，含标签页重新可见、保存失败不弹回、退出后沿用、启动不发语言写请求。

## Task 5: 文档（tasks.md 6.1）

`openspec/prd.md`、`openspec/arch.md`、`docs/architecture.md`、`docs/database.md`、`deploy/README.md`（迁移表、上线和退回顺序），全文搜 `docs/`、`README.md` 里语言存在哪的说法。
