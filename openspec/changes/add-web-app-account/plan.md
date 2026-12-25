# 网页版第 2 批（账号相关）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。用 `- [ ]` 跟踪。

**Goal:** 账号相关的事在网页上做完（设置、引导、反馈、关于、注销、复制、测试账户），头像选择手机和网页同步。

**Architecture:** 后端给 `users` 加两列并扩展现有接口；手机 App 同步头像；网页在 `web/` 里加页面和测试账户切换。

**Tech Stack:** NestJS + TypeORM、Flutter + Riverpod、React + Vitest。

**Spec:** 同目录 `proposal.md`、`design.md`、`specs/`、`mockups/`。规格是验收依据，本计划给接口和必测场景，实现者按 TDD 写代码。

## Global Constraints

- 头像编号固定 32 个：秘书 `suit_1..suit_8, line_1..line_4, neutral_1..neutral_3, brand, icon_briefcase, icon_clock, icon_pen, icon_laptop`；用户 `owner_1..owner_12`。默认 `suit_1`、`owner_1`。
- 接口字段名：`assistantAvatar`、`userAvatar`（`string | null`）；列名 `assistant_avatar`、`user_avatar`，`varchar(32)` 可空。`avatarUrl` 不动。
- 联系邮箱只用 `support@curryxu.com`。
- 网页运行依赖仍只有 `react`、`react-dom`、`react-router-dom`；不用 `dangerouslySetInnerHTML`；颜色只用 `theme.css` 变量。
- 中英文文案一起写；网页和手机已有的同义文案逐字一致（以 `frontend/lib/l10n/app_{zh,en}.arb` 为准）。
- TDD：先写测试、看它失败、再实现。
- 迁移可重复执行。Node 24；后端用 `./node_modules/.bin/vitest`；中文路径下用 `dart analyze`，不用 `flutter analyze`。
- 提交信息结尾 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`。

---

### Task 1: 后端头像字段（tasks 0.1）

**Files:** Create `backend/migrations/2026-12-26-user-avatars.sql`、`backend/src/users/avatar-ids.ts`；Modify `users/entities/user.entity.ts`、`users/users.service.ts`、`users/users.controller.ts`、`auth/auth-response.ts`、`users/account-purge.service.ts`、`test-account/test-account.service.ts`、`deploy/README.md`（迁移说明）、`docs/database.md`

**Interfaces (Produces):** `AI_AVATAR_IDS: readonly string[]`（20 个）、`USER_AVATAR_IDS`（12 个）；`GET /users/me`、登录、注册、测试账户切换响应带两个字段；`PATCH /users/me/settings` 接受两个字段，只接受预置编号，`null` 和其他值返回 400 且整个请求不生效。

迁移内容：
```sql
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS assistant_avatar varchar(32);
ALTER TABLE users ADD COLUMN IF NOT EXISTS user_avatar varchar(32);
COMMIT;
```
DTO（与昵称同样用 `ValidateIf`，让 `null` 被拒）：
```ts
@ValidateIf((o: UpdateSettingsDto) => o.assistantAvatar !== undefined) @IsIn(AI_AVATAR_IDS) assistantAvatar?: string;
@ValidateIf((o: UpdateSettingsDto) => o.userAvatar !== undefined) @IsIn(USER_AVATAR_IDS) userAvatar?: string;
```

必测：两个字段写入和读出；`abc`、`null`、把用户编号写进秘书字段都 400 且同请求的其他字段不变；`/users/me` 和登录响应带字段，没选过为 `null`；注销和测试账户清空后两列为空（注销的补扫 `WHERE ... IS NOT NULL` 条件也要加上两列）；编号清单长度 20 和 12，且与 `frontend/lib/widgets/avatar_widget.dart` 里的编号一致（测试直接读那个文件比对）；迁移文件连续执行两次不报错（沿用现有迁移测试的方式）。

`settings` 响应返回整个 `User` 实体是现状，不在本任务里改。

提交：`账号记录选中的头像`

---

### Task 2: 手机 App 头像同步和关于页（tasks 6.1、6.2）

**Files:** Modify `frontend/lib/widgets/avatar_widget.dart`、`models/user.dart`、`providers/auth_provider.dart`、`main.dart`、`pages/about/about_page.dart`、`l10n/app_{zh,en}.arb` 及生成文件；Test `frontend/test/avatar_sync_test.dart`、现有 `assistant_avatar_test.dart` 按需调整

**Interfaces:** Consumes Task 1 的两个字段。

行为：
- `AppUser` 增加 `String? assistantAvatar`、`String? userAvatar`（`fromJson`、`copyWith`、`updateSettings` 里手工拼的那份 map 都要带上）。
- 本机缓存按用户编号分开：`assistant_avatar_id:<userId>`、`user_avatar_id:<userId>`。
- 拿到资料时（登录、`checkAuth`、回前台、切换账户后）：有“待上传”标记的字段先上传本机值，成功后清标记，失败保留标记且显示本机值；否则服务端值非空就用它并写缓存；服务端为空且旧键 `assistant_avatar_id` / `user_avatar_id` 有值且不是测试账户，上传一次，成功后删旧键；都没有就显示默认。测试账户绝不接收旧键。
- 用户选头像：本机立即生效并缓存；调 `PATCH /users/me/settings`；失败记待上传，不弹错。
- 回前台（`AppLifecycleState.resumed`）时调 `refreshProfile()`。
- 关于页：两行邮箱合成一行「联系邮箱 / Email」`support@curryxu.com`；删掉 `aboutFeedbackLabel`、`aboutBusinessLabel`，新增 `aboutContactEmail`。

必测：规格 `user/profile-settings` 的「头像选择跨设备同步」每个场景；上传在途时用户又换了一次，最终以后一次为准；账户切换后不显示上一个账户的头像；关于页不出现 `mysecretary.app`。

验证：`flutter test` 全过、`dart analyze` 不新增问题。提交：`头像跟着账号走，关于页只留一个邮箱`

---

### Task 3: 网页令牌与测试账户底层（tasks 1.1）

**Files:** Modify `web/src/api.ts`、`api.test.ts`

**Interfaces (Produces):**
```ts
tokens.enterTest(access: string, refresh: string): void  // 先另存当前到 ownerAccess/ownerRefresh，再换上
tokens.leaveTest(): boolean                              // 换回并删除另存；没有返回 false
tokens.hasOwner(): boolean
tokens.clear(): void                                     // 连另存的一起清
```
续期被拒且 `hasOwner()` 时：换回自己的令牌，不调用 `signedOut`。换回后 `tokenSubject()` 变了，原请求不重发。

必测：进出往返；重复 `enterTest` 不能用测试令牌覆盖已另存的自己的令牌；续期被拒退回且另存清掉；自己的令牌续期被拒仍走登出；`clear` 清四个键；别的标签页已经换回时不误清。写令牌时注意：`App.tsx` 靠 `storage` 事件的 `access` 键感知换账号，所以 `access` 要最后写。

提交：`网页：测试账户的令牌切换`

---

### Task 4: 网页设置页、头像、引导（tasks 2.1–2.3、3.1、4 的前置）

**Files:** Create `web/src/pages/Settings.tsx`、`Onboarding.tsx`、`web/src/avatar.tsx`、`web/src/assets/avatars/*`（从 `frontend/assets/images/avatars/` 复制 32 张和 `NOTICE.md`）、测试；Modify `App.tsx`、`pages/Home.tsx`、`chat/Chat.tsx`、`types.ts`、`i18n.ts`、`theme.css`、`pages/Auth.tsx`

**Interfaces (Produces):** `<Avatar kind="assistant"|"user" id={string|null} size={number}/>`；`User` 增加 `assistantAvatar`、`userAvatar`、`isTestAccount`、`canUseTestAccount`、`sleepStartTime` 等六个时间字段；App 里提供 `refreshUser(): Promise<void>`，设置保存后整棵界面用新资料但**不**重建 `ChatProvider`；`Settings` 接受一个放账户操作的位置，Task 5 往里加测试账户行。

行为要点：
- 路由 `/settings`、`/onboarding`；主页顶栏昵称进设置，昵称为空显示「用户」；退出移到设置页。
- 注册成功进 `/onboarding`，登录不进。引导两步，默认 07:00、21:00、23:00–07:00、09:00–18:00。
- 时间用 `<input type="time">`；用户改完（`change` 且值非空）保存，失败恢复原值并提示。服务端时间可能带秒，显示到分。
- 头像：标签页重新可见（`visibilitychange`）时重新取 `/users/me`；不存 localStorage；选择器确认才保存，失败提示并保留原头像。
- 聊天气泡两侧显示头像。
- 习惯、注销、清除前要确认；用页面内的确认框组件，不用 `window.confirm`。
- 点数来自 `GET /billing/quota`，旁边写「充值请用手机 App」。

必测：`web/account` 除反馈、关于、复制外的全部场景和 `web/access` 增量场景；对照 `mockups/settings.html`、`onboarding.html`。

提交：`网页：设置页、头像和新手引导`

---

### Task 5: 网页测试账户界面（tasks 1.2）

**Files:** Create `web/src/TestBanner.tsx`、测试；Modify `App.tsx`、`pages/Settings.tsx`、`chat/store.tsx`、`chat/greeting.ts`、`pages/Home.tsx`、`i18n.ts`、`theme.css`

**Interfaces:** Consumes Task 3 的 `tokens`，Task 4 的 `Settings` 和 `refreshUser`。`pickGreeting(now, user, userId)`：localStorage 键带用户编号。

行为要点：规格 `web/test-account` 全部场景。切换：`POST /test-account/switch` → `tokens.enterTest` → 卸掉旧界面 → 重新取资料 → 进 `/`。切回：`tokens.leaveTest()` → 同样重建。清空：确认 → `POST /test-account/reset` → 聊天、日历、点数重新加载，草稿清掉。聊天里 `tool_result` 的 `tool` 为 `reset_test_account` 且回复 `done` 后同样处理（参照 `frontend/lib/providers/chat_provider.dart`）。测试账户不弹协议确认。`Home.tsx` 里模块级 `saved` 的标签和日期按用户编号区分（已有），草稿也不能带到另一个账户。横条文案用 `testBannerText`、`testBannerSwitchBack`。

必测：另一个标签页跟着换；切换期间旧账号的请求晚到不显示；切换失败不动令牌。

提交：`网页：测试账户`

---

### Task 6: 网页反馈、关于、复制（tasks 3.2、4.1）

**Files:** Create `web/src/pages/Feedback.tsx`、`About.tsx`、`web/src/copy.tsx`、测试；Modify `App.tsx`、`chat/Chat.tsx`、`pages/TaskPage.tsx`、`types.ts`、`i18n.ts`、`theme.css`

**Interfaces:** `<CopyButton text={string}/>`；成功显示「已复制」。插件卡片类型增加 `copyText?: string`、`link?: { url: string }`。

行为要点：反馈 `POST /feedback` `{content, category, platform?}`，规格里平台只允许 `android`、`ios`，网页**不传** `platform`；内容去空白后 1–2000 字，分类 `bug|idea|other`。关于页文字取手机端，功能只列自然语言和 AI 拆解，邮箱 `support@curryxu.com`。复制规则照 `openspec/changes/add-copy-actions` 的规格（气泡原文、正在输出的不提供、只有卡片的消息气泡不提供；卡片用 `copyText`，否则标题、正文、链接网址各一行，都没有就不提供；备注整段）。触屏常显、指针设备悬停显示，用 CSS `@media (hover: hover)`。

必测：`web/account` 的反馈、关于、复制场景；对照两个原型。

提交：`网页：反馈、关于和复制`

---

### Task 7: 文档（tasks 5.1）

更新 `openspec/prd.md`（网页功能范围、能力地图 `web` 行、头像同步）、`design.md`（网页页面）、`arch.md`（网页另存测试账户前的令牌）、`docs/architecture.md`、`docs/database.md`。提交：`文档：网页账号功能和头像同步`

之后：真实后端端到端、整支评审、开 PR（控制者做）。
