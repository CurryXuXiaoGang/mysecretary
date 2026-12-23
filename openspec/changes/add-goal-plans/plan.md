# 拆解方案（add-goal-plans）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 官方"拆解方案"插件：中文用户装上《表达力 12 周》后，说"今年想锻炼一下表达能力"，秘书先问开始前的问题、给预览，用户同意后建好记着方案的目标和前 30 天任务（标题、时长、做法、链接、来源都取自方案原文）；之后每晚夜间排期照方案接着排后面几周，同一目标同一天不重复、每周次数不超过方案；任务详情里的链接能点开，插件列表里方案有"方案"标签。

**Architecture:** 方案写成 `backend/src/plugins/goal-plans/plans/*.yaml`，启动时用 zod 检查，每份生成一个 `GoalPlanProvider`（复用插件框架：目录、安装、详情、插件页、能力），只对同语言用户可用；方案记在目标任务上（`tasks` 新增四列），由聊天里的 `create_task` / `decompose_task` 写入，插件本身不碰任务；标题、时长、备注由纯函数 `practiceTaskFields` 按练习代号从方案里取，聊天和夜间排期共用；夜间排期通过只读的 `GoalPlanCatalog` 取方案，按方案周排，并新增"同一目标同一天不重复"和"每周次数不超过方案"两道代码硬检查。

**Tech Stack:** NestJS + TypeORM + PostgreSQL、zod 4、js-yaml、LangChain.js 工具、LangGraph.js（夜间排期）、vitest；Flutter（Riverpod）、url_launcher。

**Spec:** `openspec/changes/add-goal-plans/` 的 `proposal.md`、`design.md`、`specs/plugin/goal-plans/spec.md`、`specs/plugin/catalog/spec.md`、`specs/chat/assistant-behavior/spec.md`、`specs/chat/llm-tools/spec.md`、`specs/planning/nightly-batch/spec.md`、`specs/task/hierarchy/spec.md`、`tasks.md`、`plans/expression-12w.md`。跨任务的名字、签名和文字以本文"跨任务契约"一节为准。

## Global Constraints

- 插件红线不变：方案插件的上下文只有用户编号、时区、语言、当前时间，插件模块不引用任务服务；建任务只走聊天里的 `create_task` / `decompose_task`。
- 方案文件规则（数字与规格逐字一致）：编号以 `plan-` 开头、只含小写字母数字连字符、≤ 40 字符；语言 `zh`|`en`；图标字 zh 一个汉字、en 1–2 个大写字母；简介 zh ≤ 30 字、en ≤ 80 字符；开始前的问题 0–2 个、每个 2–4 个选项；阶段 1–6 个、每段 1–12 周、合计 ≤ 52 周；每阶段练习 1–3 项、代号方案内唯一；任务标题 ≤ 20 字；做法 ≤ 150 字；每次 5–120 分钟；每周 1–7 次；每阶段链接 ≤ 3 个、必须 `https://`。
- 已上线方案的练习代号不能改名或删除（`plans/practice-codes.lock` 由测试守住）。
- 能力说明 ≤ 200 字（按 `String.length`，只查方案自己那种语言）；`view_plan` 的 `changesData` 为 false。
- 按方案生成的任务备注：做法 + 每个链接一行"名字 地址" + 最后一行 `来源：《方案名》· 阶段名`（en `Source: <name> · <stage>`）；任务记下 `plan_practice`。
- 按方案建目标：`plan_started_on` 为用户时区当天，`period_end` 由系统算成方案最后一周的最后一天；同一用户同一方案同一时间只能有一个未完成目标；日级任务带方案参数直接报错。
- `decompose_task` 的 sub_tasks 超过 30 条整次失败；父目标的方案可用时，每条必须带 `plan_practice`，缺或代号不存在整次失败、一条都不写；方案卸载或语言不符时按普通目标拆。
- 夜间排期：窗口起点按 `Asia/Shanghai` 当天；方案周只按日期相减计算，与时区无关；同一目标同一天已有子任务就不再补（对所有目标）；没有方案目标时发给模型的提示逐字不变。
- 预览里不用「· 名称 · 时间」格式的行；防编造纠正提示加"如果你是在给预览、等用户确认，就重新给预览"。
- 面向用户的文字中英文都要：后端 `messages.ts`，前端 ARB；方案正文只用方案自己的语言。
- 测试先行；数据库测试必须真的跑；zod 4（`error.issues`）；Nest 注入的类不用 `import type`；前端本机静态检查用 `dart analyze --no-fatal-warnings`；前后端整套测试按顺序跑，不并行。
- 提交信息 `拆解方案：<做了什么>`，结尾 `Co-Authored-By: Claude <noreply@anthropic.com>`；只 `git add` 本任务的文件；不推送。
- 归档顺序：`add-profile-names` → `add-plugin-framework` → `add-feishu-notes-plugin` → 本变更。

## 与 tasks.md 的对照

| 计划里的任务 | tasks.md | 依赖 |
|---|---|---|
| Task 1.1 – 1.2 | 1.1 – 1.2 | 无 |
| Task 2.1 – 2.2 | 2.1 – 2.2 | 无 |
| Task 3.1 – 3.5 | 3.1 – 3.5 | 2.1、2.2 |
| Task 4.1 | 4.1 | 3.1 |
| Task 5.1 – 5.4 | 5.1 – 5.4 | 1.1、2.2、3.2、3.5 |
| Task 6.1 – 6.4 | 6.1 – 6.4 | 1.1、2.2、3.2、3.5 |
| Task 7.1 – 7.2 | 7.1 – 7.2 | 2.1（7.1） |
| Task 8.1 – 8.2 | 8.1 – 8.2 | 全部代码任务 |
| Task 9.1 – 9.4 | 9.1 – 9.4 | 全部 |

---

## 跨任务契约

> 名字、签名、文字以这一节为准；各任务的 Interfaces 都从这里来。实现时发现与真实代码冲突，先改这一节再改任务。

仓库根：`/Users/cxu160/orca/workspaces/mysecretary/插件机制`。规格与设计：`openspec/changes/add-goal-plans/`（proposal.md、design.md、tasks.md、specs/**、plans/expression-12w.md）。计划里的任务编号与 tasks.md 完全一致（Task 1.1 … Task 9.4）。

### 契约 通用约定

- 计划用中文写；代码、命令、文件路径原样。
- 每个任务：**Files**（Create/Modify/Test，Modify 尽量带行号）、**Interfaces**（Consumes/Produces，写出精确名字和类型）、然后按 TDD 的小步骤：写失败测试（给出完整测试代码）→ 运行看它失败（给出命令和预期失败信息）→ 最小实现（给出完整代码或精确的改动片段）→ 运行看它通过 → 提交。
- 不许出现 TBD、TODO、"类似 Task N"、"补充适当的错误处理"这类占位；所有代码步骤都要有代码块。
- 后端测试命令：`cd backend && npx vitest run <路径>`；前端：`cd frontend && flutter test <路径>`；前端静态检查用 `dart analyze --no-fatal-warnings`（中文路径下 flutter analyze 会崩）。
- 前后端整套测试不要并行跑（并行时后端连库会超时）。
- 数据库测试用 `backend/src/auth/testing/test-db.ts` 的 `createTestDataSource` / `destroyTestDataSource`，必须真的连库跑（`describe.skipIf(!ds)` 只是本机没库时的兜底，CI 不允许跳过）。
- zod 版本是 4（错误在 `error.issues`）；Nest 注入的类不要用 `import type`。
- 提交信息：`拆解方案：<做了什么>`，空一行后结尾 `Co-Authored-By: Claude <noreply@anthropic.com>`；只 `git add` 本任务改到的文件；不推送。
- 面向用户的后端文字放 `backend/src/i18n/messages.ts`（`t(key, params, language)`，占位符 `{name}`），前端文字放 ARB（`frontend/lib/l10n/app_zh.arb`、`app_en.arb`，再跑 `flutter gen-l10n`）。

### 契约 1. 数据库与任务实体（Task 1.1、1.2）

- 迁移文件：`backend/migrations/2026-12-23-task-plan.sql`：
  ```sql
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_id varchar(40) NULL;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_start_stage smallint NULL;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_started_on date NULL;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_practice varchar(40) NULL;
  ```
- `Task` 实体（`backend/src/tasks/entities/task.entity.ts`）新增：
  - `planId: string | null` ← `@Column({ name: 'plan_id', type: 'varchar', length: 40, nullable: true })`
  - `planStartStage: number | null` ← `@Column({ name: 'plan_start_stage', type: 'smallint', nullable: true })`
  - `planStartedOn: string | null` ← `@Column({ name: 'plan_started_on', type: 'date', nullable: true })`（YYYY-MM-DD 字符串）
  - `planPractice: string | null` ← `@Column({ name: 'plan_practice', type: 'varchar', length: 40, nullable: true })`
- 撤销：`backend/src/tasks/task-undo.service.ts` 的 `TASK_COLUMNS` 和 `taskSelect()` 加入 `plan_id`、`plan_start_stage`、`plan_started_on`（`::text`，和其他 date 列一样的写法）、`plan_practice`。

### 契约 2. 插件框架（Task 2.1、2.2）

`backend/src/plugins/plugin.types.ts`：
```ts
export type PluginKind = 'plugin' | 'plan';
export interface PluginAudience { userId: string; language: Language }
export function audienceOf(user: { id: string; language: Language }): PluginAudience {
  return { userId: user.id, language: user.language };
}
// PluginManifest 新增两个可选字段：
//   kind?: PluginKind;            // 缺省视为 'plugin'
//   singleLanguage?: Language;    // 只写一种语言的插件（方案插件）；登记检查只查这一种
// PluginProvider.isAvailableTo 改为：
//   isAvailableTo?(audience: PluginAudience): boolean;
```
`backend/src/plugins/plugin-registry.ts`：
- `availableTo(audience: PluginAudience): PluginProvider[]`
- `getAvailable(id: string, audience: PluginAudience): PluginProvider`（不存在或不可用抛 `PluginNotFoundError`，不变）
- `all()` 不变。
- 登记检查：`singleLanguage` 有值时，`checkLocalized`、简介长度、图标字、能力说明长度只检查那一种语言；缺那种语言时报错信息格式不变（`插件 "<id>" 缺少中文简介`）。普通插件照旧两种都查。
- 所有调用处改成传 audience：`plugins.controller.ts`（`audienceOf(user)`）、`plugin-runtime.ts`（`audienceOf(user)`）、`plugin-connection.service.ts` 的 `start()`（`audienceOf(user)`）和 `handleCallback()`（`{ userId, language }`，language 是它已经从库里读出的变量）。`plugin-oauth.controller.ts` 的 `registry.all()` 不改。
- 飞书笔记 `isAvailableTo(audience)` 用 `audience.userId` 判断白名单；`testing/fake-plugin.ts` 的 `isAvailableToFn?: (audience: PluginAudience) => boolean`。
- DTO：`PluginSummaryDto` 新增 `kind: PluginKind`（`m.kind ?? 'plugin'`），`toSummary`/`toDetail` 带上。

### 契约 3. 方案插件模块（Task 3.1–3.5、4.1）

目录：`backend/src/plugins/goal-plans/`。

`plan-file.ts`：
```ts
export interface GoalPlanPractice { code: string; title: string; minutes: number; timesPerWeek: number; howTo: string }
export interface GoalPlanLink { label: string; url: string }
export interface GoalPlanStage { name: string; weeks: number; outcome: string; practices: GoalPlanPractice[]; links: GoalPlanLink[] }
export interface GoalPlanQuestion { text: string; options: string[] }
export interface GoalPlan {
  id: string; language: Language; name: string;
  icon: { glyph: string; color: string };
  intro: string; description: string; fitFor: string[]; notFitFor: string[];
  questions: GoalPlanQuestion[]; startRule: string; stages: GoalPlanStage[];
}
export class GoalPlanFileError extends Error { constructor(readonly fileName: string, readonly reason: string) }
export const goalPlanFileSchema: z.ZodType<GoalPlan>;            // 规则见规格「方案文件的内容与检查」
export function parseGoalPlan(raw: unknown, fileName: string): GoalPlan;   // 不合格抛 GoalPlanFileError，reason 用中文，例如 "任务标题超过 20 个字"
export function loadGoalPlans(dir: string, logger: { error(msg: string): void }): GoalPlan[];  // 读 dir 下 *.yaml（js-yaml），不合格的 logger.error(`方案文件 ${fileName} 不合格：${reason}`) 后跳过；编号重复的后一个跳过
export const GOAL_PLANS_DIR: string;   // join(__dirname, 'plans')
```
规则（与规格逐字一致的数字）：编号 `^plan-[a-z0-9-]{1,35}$`（总长 ≤ 40）；language `zh`|`en`；glyph：zh 一个汉字、en 1–2 个大写字母；color `^#[0-9A-Fa-f]{6}$`；intro zh ≤ 30 字、en ≤ 80 字符；questions 0–2 个、每个 2–4 个选项；stages 1–6 个；weeks 1–12；practices 1–3 项；code `^[a-z0-9-]{1,40}$` 且整份方案内唯一；title ≤ 20 字；howTo ≤ 150 字；minutes 5–120；timesPerWeek 1–7；links 每阶段 ≤ 3 个，url 以 `https://` 开头；各阶段 weeks 之和 ≤ 52。

`plan-tasks.ts`（纯函数，不碰数据库）：
```ts
export interface PracticeRef { stageIndex: number; stage: GoalPlanStage; practice: GoalPlanPractice }
export function findPractice(plan: GoalPlan, code: string): PracticeRef | null;
export interface PracticeTaskFields { title: string; estimatedDurationMin: number; description: string; planPractice: string }
export function practiceTaskFields(plan: GoalPlan, code: string): PracticeTaskFields | null;
// description = howTo + '\n' + 每个链接一行 `${label} ${url}` + '\n' + 来源行；来源行 zh: `来源：《${plan.name}》· ${stage.name}`，en: `Source: ${plan.name} · ${stage.name}`；没有链接时中间那段省略
export type PlanDayPosition =
  | { kind: 'before' }
  | { kind: 'ended' }
  | { kind: 'active'; planWeek: number; stageIndex: number; weekStart: string; weekEnd: string };
// planWeek 从 1 开始，按 floor((date - startedOn)/7)+1；起步阶段之前的阶段不算；weekStart/weekEnd 是这个方案周的第一天和最后一天（YYYY-MM-DD）
export function planDayPosition(plan: GoalPlan, startStage: number, startedOn: string, date: string): PlanDayPosition;
export function planEndDate(plan: GoalPlan, startStage: number, startedOn: string): string;  // 最后一个方案周的最后一天
export function totalPlanWeeks(plan: GoalPlan, startStage: number): number;
```
日期运算只用 YYYY-MM-DD 字符串按 UTC 午夜换算（`Date.UTC`），与时区无关。

`goal-plan.catalog.ts`：
```ts
export const GOAL_PLANS = Symbol('GOAL_PLANS');   // provider：GoalPlan[]，由 loadGoalPlans(GOAL_PLANS_DIR, logger) 得到
@Injectable()
export class GoalPlanCatalog {
  constructor(@Inject(GOAL_PLANS) plans: GoalPlan[], installations: PluginInstallationsService) {}
  get(id: string): GoalPlan | undefined;
  all(): GoalPlan[];
  // 方案存在、语言与 audience.language 相同、且该用户已安装 → 返回方案；否则 null
  usableFor(planId: string, audience: PluginAudience): Promise<GoalPlan | null>;
}
```
`PluginsModule` 导出 `GoalPlanCatalog`（`exports` 数组加上它）；`PLUGIN_PROVIDERS` 工厂加 `...plans.map(p => new GoalPlanProvider(p))`（inject `GOAL_PLANS`）。

`goal-plan.texts.ts`：固定文字，按 `Language` 取：
- dataLocation zh：`方案内容由我们提供并保存；按方案排出来的任务就是你自己的任务，和其他任务一样保存。` en：`The plan content is provided and stored by us. Tasks scheduled from the plan are your own tasks and are stored like any other task.`
- willDo zh：`你说出对得上的目标时，先问几个问题、给你看按方案排的预览，你同意后再排进日程`、`每条任务附上做法和参考链接，并注明来自这份方案`、`之后每晚接着按方案排后面几周`；en：`When you name a goal it fits, it asks a few questions and shows a preview first, and only schedules after you agree`、`Each task comes with how-to steps and reference links, and notes which plan it came from`、`Every night it keeps scheduling the following weeks from the plan`
- cannotDo zh：`你的聊天记录`、`不经你同意不会建任何任务`；en：`Your chat history`、`It never creates a task without your agreement`
- 详细说明拼法（zh）：`${plan.description}\n\n适合谁：\n- …\n\n不适合谁：\n- …\n\n阶段：\n- 第 1–3 周 · 开口与声音\n- …`；en 用 `Good for:` / `Not for:` / `Stages:` / `Weeks 1–3 · …`
- 阶段标题：zh `第 ${from}–${to} 周 · ${name}`（from=to 时 `第 ${from} 周 · ${name}`），en `Weeks ${from}–${to} · ${name}`（单周 `Week ${from} · ${name}`）；这里的周数按完整方案从第 1 阶段数起（用于详情、插件页、看方案卡片）。
- view_plan 能力说明 zh（179 字）：`用户说出和这份方案对得上的宽泛目标、要拆解时先调用。有开始前的问题就一个一个问，再按方案给预览：起步阶段、共几周到哪天结束、每周几次每次多久、打算排在哪几天几点、前30天建几条；预览里不用「· 名称 · 时间」的行，也不说排好了。用户同意后才用create_task建带方案的目标、用decompose_task按练习代号建前30天。用户说不用方案就照常拆。`；en（197 字符）：`Use when the user names a broad goal this plan fits. Ask its start questions, then preview stages, end date, days and times (no "· name · time" lines). Create goal and tasks only after user agrees.`

`goal-plan.provider.ts`：
```ts
export class GoalPlanProvider implements PluginProvider {
  constructor(readonly plan: GoalPlan)
  readonly manifest: PluginManifest;   // id=plan.id, kind='plan', singleLanguage=plan.language, needsAccount=false, hasDailyCard=false；两种语言字段都填同一份（plan.language 的）文字
  readonly capabilities: [PluginCapability];  // name 'view_plan', changesData false, schema z.object({})
  isAvailableTo(audience: PluginAudience): boolean;   // audience.language === plan.language
  getPage(ctx, name): Promise<unknown>;   // 'home' 返回方案页；其他名字返回 empty 积木
  handleAction(ctx, req): Promise<unknown>;   // 没有动作，返回 {}
  onUninstall(): Promise<void>;   // 什么都不做
}
```
`view_plan` 的 `result`（交给模型）：
```ts
{ planId, name, startRule, questions: [{ text, options }], stages: [{ index /*1 起*/, name, weeks, weekFrom, weekTo, outcome,
  practices: [{ code, title, minutes, timesPerWeek, howTo }], links: [{ label, url }] }] }
```
`card`：`{ title: plan.name, blocks: [{ type: 'card_list', items: stages.map(s => ({ title: 阶段标题, body: 每项练习一行 `${title}：每周 ${n} 次，每次 ${m} 分钟`（en `${title}: ${n}× a week, ${m} min`） })) }] }`。

方案数据文件：`backend/src/plugins/goal-plans/plans/plan-expression-12w.yaml`；代号锁：`backend/src/plugins/goal-plans/plans/practice-codes.lock`（每行 `plan-expression-12w s1-read`）。`backend/nest-cli.json` 的 `assets` 加 `{ "include": "plugins/goal-plans/plans/*.yaml", "watchAssets": true }` 和 `{ "include": "plugins/goal-plans/plans/practice-codes.lock" }`。

### 契约 4. 聊天（Task 5.1–5.4）

`backend/src/chat/llm.service.ts`：
- 注入 `GoalPlanCatalog`（`@Optional()`，没有时方案参数一律报错"方案不可用"）。
- `create_task` schema 新增：`plan_id: z.string().optional()`、`plan_start_stage: z.number().int().optional()`。
  - 带 `plan_id` 且 `level === 4` → 返回 `{ error: t('plan.error.dayTask', …) }` 的 JSON 字符串，不建任务。
  - `catalog.usableFor(plan_id, audienceOf(user))` 为 null → `{ error: t('plan.error.notInstalled', { name: plan_id }) }`。
  - 起步阶段缺省为 1，不在 1..stages.length → `{ error: t('plan.error.badStage', { max }) }`。
  - 同一用户已有 `status = 1`、`plan_id` 相同的任务 → `{ error: t('plan.error.alreadyInUse', { name: plan.name }) }`。
  - 成功：`planStartedOn = todayCN(user.timezone)`（`common/date.util.ts`），`periodStart = planStartedOn`，`periodEnd = planEndDate(plan, stage, planStartedOn)`，写 `planId`、`planStartStage`。
- `decompose_task` 的 sub_tasks 元素新增 `plan_practice: z.string().optional()`；`sub_tasks.length > 30` → `{ error: t('plan.error.tooManySubTasks') }`，不写任何子任务。父任务有 `planId` 且 `catalog.usableFor(...)` 不为 null 时：每条必须有 `plan_practice`，缺 → `{ error: t('plan.error.practiceMissing') }`；代号不存在 → `{ error: t('plan.error.practiceUnknown', { code }) }`；都对时用 `practiceTaskFields` 覆盖 title、estimatedDurationMin、description，并写 `planPractice`。先全部校验再开始写。
- messages.ts 新键（中英文）：`plan.error.dayTask`、`plan.error.notInstalled`、`plan.error.badStage`、`plan.error.alreadyInUse`、`plan.error.tooManySubTasks`、`plan.error.practiceMissing`、`plan.error.practiceUnknown`。
- 系统提示词（`chat/prompts/system-prompt.zh.ts` 规则 3 行末尾追加）：`如果用户装了和这个目标对得上的拆解方案，按方案能力的说明先问、先预览，用户同意后再建。`；en（`system-prompt.en.ts` 规则 3 行末尾追加）：` If the user has installed a goal plan that fits this goal, follow that plan's capability description: ask first, preview first, and create only after the user agrees.`
- 纠正提示（`chat/claim-guard.ts` 的 `CORRECTION_PROMPTS` 和 `LOOKUP_CORRECTION_PROMPTS`，中英文都在"不要重复你上一条的内容"那一句之前加）：zh `如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。`；en `If you were giving a preview and waiting for the user to confirm, give the preview again — don't say it's scheduled and don't create any tasks. `

### 契约 5. 夜间排期（Task 6.1–6.4）

目录 `backend/src/batch-compute/`。
- 窗口：`windowStart = todayCN('Asia/Shanghai')`，`windowEnd` = windowStart 往后 30 天（按 YYYY-MM-DD 字符串加天数，用 `Date.UTC` 计算）。
- `BatchComputeModule` 的 imports 加 `PluginsModule`，`BatchComputeService` 注入 `GoalPlanCatalog`（`@Optional()`）。
- 读取阶段：目标查询多取 `plan_id`、`plan_start_stage`、`plan_started_on`；日任务多取 `parent_id`、`plan_practice`。对每个有 `planId` 的目标调 `catalog.usableFor(planId, { userId, language: user.language })`；不为 null 的目标在 state 里记成
  ```ts
  interface PlanGoalContext { goalId: string; plan: GoalPlan; startStage: number; startedOn: string;
    days: Array<{ date: string; planWeek: number; stageIndex: number; weekStart: string; weekEnd: string }>;  // 窗口里 kind==='active' 的日子
    ended: boolean }   // 窗口起点已在方案结束之后
  ```
- 发给模型：普通目标照旧；方案目标在 user message 里多一段（中英文按用户语言）：方案周 → 可做的练习（代号、标题、每次几分钟、每周几次、本周已有几条）。要求每条返回任务带 `practice` 字段（方案目标）。没有方案目标时提示词与原来逐字一致。
- 写入阶段新增两道检查（在原有"已排好的日子""与手动任务重叠"之后）：
  1. `existingChildDays: Set<string>`，元素为 `${parentId}|${date}`（本次运行开始时窗口内全部日任务，不论来源和状态）；生成任务的 `${parentId}|${periodStart}` 命中就丢弃，计入 `droppedSameGoalDay`。
  2. 方案目标：练习必须 `findPractice` 得到、且 `stageIndex` 等于那天的 stageIndex；每个 `(goalId, planWeek, practice)` 的已有数（库里 `plan_practice` 相同、日期在该方案周内的子任务，开始时统计）+ 本次已写数 < timesPerWeek，否则丢弃，计入 `droppedPlan`；目标 `ended` 时它的生成任务全部丢弃。
  - 通过检查的方案任务用 `practiceTaskFields(plan, practice)` 填 title、estimatedDurationMin、description、planPractice。
  - 两类丢弃各写一条 Logger.log：`用户 ${userId}：同一目标同一天已有任务，丢弃 ${n} 个` 和 `用户 ${userId}：不符合方案，丢弃 ${n} 个`。

### 契约 6. 前端（Task 7.1、7.2）

- `frontend/lib/models/plugin.dart`：`PluginSummary` 加 `final String kind;`（`fromJson` 读 `json['kind'] ?? 'plugin'`），以及 `bool get isPlan => kind == 'plan';`。
- ARB 新键：`pluginKindPlan`（zh `方案`，en `Plan`）。
- 插件列表页每行、详情页标题下：`isPlan` 时显示和"需要连接账号"同样样式的标签（`AppText.micro`，`textWeak`）。
- 新组件 `frontend/lib/widgets/notes_text.dart`：`class NotesText extends ConsumerWidget { const NotesText(this.text, {super.key}); final String text; }`，用 `RegExp(r'https://\S+')` 切分，链接部分 `TextSpan`（颜色 `context.colors.primary`，下划线），点击调用 `openLinkOrToast(context, ref, url)`（`services/link_opener.dart`）；其余文字原样。`pages/calendar/task_detail_page.dart` 备注处把 `Text(task.description!)` 换成 `NotesText(task.description!)`。

### 契约 7. 文档与上线（Task 8.1–9.4）

- 迁移文件名 `2026-12-23-task-plan.sql`，登记进 `deploy/README.md` 的迁移列表。
- 归档顺序：add-profile-names → add-plugin-framework → add-feishu-notes-plugin → add-goal-plans。

---

### Task 1.1: 迁移和实体：tasks 表四列

**Files:**
- Create: `backend/migrations/2026-12-23-task-plan.sql`
- Create: `backend/src/tasks/task-plan.migration.spec.ts`
- Modify: `backend/src/tasks/entities/task.entity.ts`（第 81 行 `lastSyncedAt: Date | null;` 之后、第 82 行 `@CreateDateColumn` 之前，插入四个字段）

**Interfaces:**
- Consumes: 无（本 branch 第一个数据库任务）
- Produces:
  - `Task.planId: string | null` — `backend/src/tasks/entities/task.entity.ts`；列名 `plan_id`，`varchar(40)`，可空
  - `Task.planStartStage: number | null` — `backend/src/tasks/entities/task.entity.ts`；列名 `plan_start_stage`，`smallint`，可空
  - `Task.planStartedOn: string | null` — `backend/src/tasks/entities/task.entity.ts`；列名 `plan_started_on`，`date`，可空，存取 YYYY-MM-DD 字符串
  - `Task.planPractice: string | null` — `backend/src/tasks/entities/task.entity.ts`；列名 `plan_practice`，`varchar(40)`，可空
  - 迁移文件 `2026-12-23-task-plan.sql`（Task 1.2、8.2、9.1 依赖）

---

- [ ] **Step 1: 写失败的迁移测试**

新建 `backend/src/tasks/task-plan.migration.spec.ts`：

```typescript
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(
  join(__dirname, '../../migrations/2026-12-23-task-plan.sql'),
  'utf8',
);
// createTestDataSource 用 synchronize:true 建出完整的 tasks 表（含 Task 实体当前定义的所有列）；
// beforeEach 把四列先删掉，让每个用例都从"迁移前"的状态开始运行 SQL。
const ds: DataSource | null = await createTestDataSource([User, Task]);

describe.skipIf(!ds)('2026-12-23-task-plan.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    // 删掉四列（IF EXISTS：Task 实体尚未加这四列时为 no-op）
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS plan_id');
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS plan_start_stage');
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS plan_started_on');
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS plan_practice');
    // 清空数据，避免 FK 残留
    await ds!.query('TRUNCATE tasks, users RESTART IDENTITY CASCADE');
  });

  const colNames = async (): Promise<string[]> =>
    ((await ds!.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'tasks'`,
    )) as { column_name: string }[]).map((r) => r.column_name);

  it('四列都存在', async () => {
    await ds!.query(SQL);
    const cols = await colNames();
    expect(cols).toContain('plan_id');
    expect(cols).toContain('plan_start_stage');
    expect(cols).toContain('plan_started_on');
    expect(cols).toContain('plan_practice');
  });

  it('四列均为可空，可以不填这些字段插入任务', async () => {
    await ds!.query(SQL);
    const [{ id: userId }] = await ds!.query(
      `INSERT INTO users (email) VALUES ('plan-migrate@example.com') RETURNING id`,
    );
    await expect(
      ds!.query(
        `INSERT INTO tasks (user_id, level, title, period_start, period_end, status, source)
         VALUES ($1, 4, '测试任务', '2026-12-23', '2026-12-23', 1, 1)`,
        [userId],
      ),
    ).resolves.not.toThrow();
  });

  it('四列在 is_nullable 上全部是 YES', async () => {
    await ds!.query(SQL);
    const rows = (await ds!.query(
      `SELECT column_name, is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'tasks'
         AND column_name IN ('plan_id','plan_start_stage','plan_started_on','plan_practice')`,
    )) as { column_name: string; is_nullable: string }[];
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r.is_nullable).toBe('YES');
    }
  });

  it('连续执行两次不报错，已有数据不变', async () => {
    await ds!.query(SQL);
    const [{ id: userId }] = await ds!.query(
      `INSERT INTO users (email) VALUES ('idempotent@example.com') RETURNING id`,
    );
    await ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, status, source, plan_id)
       VALUES ($1, 2, '幂等目标', '2026-12-01', '2026-12-31', 1, 1, 'plan-expression-12w')`,
      [userId],
    );
    // 第二次执行不报错
    await expect(ds!.query(SQL)).resolves.not.toThrow();
    // 已有数据不变
    const [{ n }] = await ds!.query(
      `SELECT count(*)::int AS n FROM tasks WHERE plan_id = 'plan-expression-12w'`,
    );
    expect(n).toBe(1);
  });
});
```

- [ ] **Step 2: 运行测试 — 预期 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/tasks/task-plan.migration.spec.ts
```

预期失败输出（迁移文件不存在）：
```
Error: ENOENT: no such file or directory, open '.../migrations/2026-12-23-task-plan.sql'
```

- [ ] **Step 3: 写迁移 SQL**

新建 `backend/migrations/2026-12-23-task-plan.sql`：

```sql
-- task-plan: 给 tasks 表加四列记录绑定的拆解方案。
-- 幂等：ADD COLUMN IF NOT EXISTS，可以重复执行。

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_id          varchar(40) NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_start_stage smallint    NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_started_on  date        NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_practice    varchar(40) NULL;
```

- [ ] **Step 4: 运行测试 — 预期 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/tasks/task-plan.migration.spec.ts
```

预期：4 个用例通过（`TEST_DATABASE_URL` 未设置时 suite skip，不算失败）。

- [ ] **Step 5: 更新 Task 实体**

在 `backend/src/tasks/entities/task.entity.ts` 第 80 行（`lastSyncedAt: Date | null;`）之后、第 82 行（`@CreateDateColumn`）之前，插入：

```typescript
  // 拆解方案
  @Column({ name: 'plan_id', type: 'varchar', length: 40, nullable: true })
  planId: string | null;

  @Column({ name: 'plan_start_stage', type: 'smallint', nullable: true })
  planStartStage: number | null;

  // YYYY-MM-DD 字符串；TypeORM 返回 date 列时用文本取避免时区挪一天
  @Column({ name: 'plan_started_on', type: 'date', nullable: true })
  planStartedOn: string | null;

  @Column({ name: 'plan_practice', type: 'varchar', length: 40, nullable: true })
  planPractice: string | null;

```

修改后 `task.entity.ts` 第 81–96 行变为：

```typescript
  @Column({ name: 'last_synced_at', type: 'timestamptz', nullable: true })
  lastSyncedAt: Date | null;

  // 拆解方案
  @Column({ name: 'plan_id', type: 'varchar', length: 40, nullable: true })
  planId: string | null;

  @Column({ name: 'plan_start_stage', type: 'smallint', nullable: true })
  planStartStage: number | null;

  @Column({ name: 'plan_started_on', type: 'date', nullable: true })
  planStartedOn: string | null;

  @Column({ name: 'plan_practice', type: 'varchar', length: 40, nullable: true })
  planPractice: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
```

- [ ] **Step 6: TypeScript 编译检查**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx tsc --noEmit
```

预期：无报错。

- [ ] **Step 7: 再次运行迁移测试确认仍为 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/tasks/task-plan.migration.spec.ts
```

预期：4 个用例通过（TypeORM synchronize 建出含四列的表，beforeEach 先删再跑迁移，行为不变）。

- [ ] **Step 8: 提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add \
  backend/migrations/2026-12-23-task-plan.sql \
  backend/src/tasks/task-plan.migration.spec.ts \
  backend/src/tasks/entities/task.entity.ts
git commit -m "$(cat <<'EOF'
拆解方案：迁移 tasks 四列并更新 Task 实体

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 1.2: 撤销覆盖四列

**Files:**
- Modify: `backend/src/tasks/task-undo.service.ts`
  - `TASK_COLUMNS`：第 44–62 行，在 `'updated_at',` 之后、`] as const;` 之前追加四项
  - `taskSelect()`：第 85 行，在 `` `${p}updated_at::text AS updated_at`, `` 之后、`].join(', ')` 之前追加四项
- Test: `backend/src/tasks/task-undo.service.spec.ts`（在现有 `describe.skipIf(!ds)` 末尾追加两个用例）

**Interfaces:**
- Consumes:
  - `Task.planId / planStartStage / planStartedOn / planPractice`（Task 1.1 产出）
  - 迁移 `2026-12-23-task-plan.sql` 已应用（tasks 表有四列）
- Produces:
  - `TASK_COLUMNS`（22 项，包含 `plan_id`、`plan_start_stage`、`plan_started_on`、`plan_practice`）——Task 5.1–5.2、6.4 依赖快照完整性
  - `taskSelect()`（22 个 SELECT 表达式）——同上

---

- [ ] **Step 1: 写失败的撤销测试**

在 `backend/src/tasks/task-undo.service.spec.ts` 第 283 行（最后一个 `it(...)` 结束的 `});` 之后、外层 `describe` 关闭的 `});` 之前）追加以下两个用例：

```typescript
  it('改过方案字段的目标撤销后四列恢复原值', async () => {
    const user = await seedUser();

    // 直接插入带方案字段的任务（模拟 Task 5.1 一步建好之后的状态）
    const [inserted] = await ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, status, source,
                          plan_id, plan_start_stage, plan_started_on, plan_practice)
       VALUES ($1, 2, '表达力目标', '2026-12-01', '2027-03-28', 1, 1,
               'plan-expression-12w', 1, '2026-12-23', null)
       RETURNING id`,
      [user],
    );
    const taskId = String(inserted.id);

    // 取快照作为 before_state（Task 1.2 修复前：快照里没有四列）
    const before = await undo.snapshotTask(ds!.createEntityManager(), taskId, user);
    expect(before).not.toBeNull();

    // RED 阶段在这里失败：taskSelect() 不含 plan_id，before['plan_id'] 是 undefined
    expect(before!['plan_id']).toBe('plan-expression-12w');
    expect(before!['plan_start_stage']).toBe(1);
    expect(String(before!['plan_started_on'])).toMatch(/^2026-12-23/);
    expect(before!['plan_practice']).toBeNull();

    // 修改 plan_practice 和 title（模拟未来 Task 5.2 decompose 时的写入）
    await ds!.query(
      'UPDATE tasks SET title = $1, plan_practice = $2 WHERE id = $3',
      ['改后的标题', 's1-read', taskId],
    );
    const after = await undo.snapshotTask(ds!.createEntityManager(), taskId, user);

    // 记录 update 操作
    const change = { userId: user, batchKey: 'plan-update-batch' };
    await undo.recordOperation(ds!.createEntityManager(), change, {
      kind: 'update',
      taskId,
      before: before!,
      after: after ?? undefined,
    });

    // 撤销
    const result = await tasks.undoLastChange(user);
    expect(result.done).toBe(true);
    expect(result.reverted).toEqual({ created: 0, updated: 1, deleted: 0 });

    // 四列恢复原值
    const restored = await taskRow(taskId);
    expect(restored.plan_id).toBe('plan-expression-12w');
    expect(Number(restored.plan_start_stage)).toBe(1);
    expect(String(restored.plan_started_on)).toMatch(/^2026-12-23/);
    expect(restored.plan_practice).toBeNull();
    // 普通字段也一并还原
    expect(restored.title).toBe('表达力目标');
  });

  it('撤销建目标那一批后目标和它的方案记录都不在', async () => {
    const user = await seedUser();

    // 直接插入带 plan_id 的目标（模拟 Task 5.1 建目标时一并写入方案字段）
    const [goalRow] = await ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, status, source,
                          plan_id, plan_start_stage, plan_started_on)
       VALUES ($1, 2, '表达力目标', '2026-12-01', '2027-03-28', 1, 1,
               'plan-expression-12w', 1, '2026-12-23')
       RETURNING id`,
      [user],
    );
    const goalId = String(goalRow.id);

    // 取快照作为 after_state（RED 阶段：快照不含 plan_id，断言在此失败）
    const goalAfter = await undo.snapshotTask(ds!.createEntityManager(), goalId, user);
    expect(goalAfter).not.toBeNull();
    expect(goalAfter!['plan_id']).toBe('plan-expression-12w');

    const change = { userId: user, batchKey: 'create-plan-goal' };
    await undo.recordOperation(ds!.createEntityManager(), change, {
      kind: 'create',
      taskId: goalId,
      after: goalAfter ?? undefined,
    });

    // 在目标下建方案子任务（带 plan_practice）
    const [subRow] = await ds!.query(
      `INSERT INTO tasks (user_id, parent_id, level, title,
                          period_start, period_end, status, source, plan_practice)
       VALUES ($1, $2, 4, '朗读训练',
               '2026-12-02', '2026-12-02', 1, 2, 's1-read')
       RETURNING id`,
      [user, goalId],
    );
    const subId = String(subRow.id);
    const subAfter = await undo.snapshotTask(ds!.createEntityManager(), subId, user);
    expect(subAfter!['plan_practice']).toBe('s1-read');

    await undo.recordOperation(ds!.createEntityManager(), change, {
      kind: 'create',
      taskId: subId,
      after: subAfter ?? undefined,
    });

    // 撤销这一批
    const result = await tasks.undoLastChange(user);
    expect(result.done).toBe(true);
    expect(result.reverted).toMatchObject({ created: 2 });

    // 目标和子任务都已删除
    expect(await taskRow(goalId)).toBeUndefined();
    expect(await taskRow(subId)).toBeUndefined();

    // 没有任何残余的方案关联行
    const [{ n }] = await ds!.query(
      `SELECT count(*)::int AS n FROM tasks
       WHERE user_id = $1 AND (plan_id IS NOT NULL OR plan_practice IS NOT NULL)`,
      [user],
    );
    expect(n).toBe(0);
  });
```

- [ ] **Step 2: 运行测试 — 预期 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/tasks/task-undo.service.spec.ts
```

预期：已有 6 个用例仍然通过；新增两个用例各自在 `expect(before!['plan_id']).toBe('plan-expression-12w')` 和 `expect(goalAfter!['plan_id']).toBe('plan-expression-12w')` 处失败，因为 `taskSelect()` 尚不含 `plan_id`，快照里的值为 `undefined`。

- [ ] **Step 3: 更新 TASK_COLUMNS 和 taskSelect()**

**改动一：`TASK_COLUMNS`（`task-undo.service.ts` 第 60–62 行）**

将：
```typescript
  'synced_to_system_calendar',
  'last_synced_at',
  'created_at',
  'updated_at',
] as const;
```

改为：
```typescript
  'synced_to_system_calendar',
  'last_synced_at',
  'created_at',
  'updated_at',
  'plan_id',
  'plan_start_stage',
  'plan_started_on',
  'plan_practice',
] as const;
```

**改动二：`taskSelect()`（`task-undo.service.ts` 第 83–86 行）**

将：
```typescript
    `${p}last_synced_at::text AS last_synced_at`,
    `${p}created_at::text AS created_at`,
    `${p}updated_at::text AS updated_at`,
  ].join(', ');
```

改为：
```typescript
    `${p}last_synced_at::text AS last_synced_at`,
    `${p}created_at::text AS created_at`,
    `${p}updated_at::text AS updated_at`,
    `${p}plan_id`,
    `${p}plan_start_stage`,
    `${p}plan_started_on::text AS plan_started_on`,
    `${p}plan_practice`,
  ].join(', ');
```

说明：
- `plan_id`、`plan_practice` 是 `varchar`，无需 `::text` 转换。
- `plan_start_stage` 是 `smallint`，PostgreSQL 直接返回 JS number，无需转换。
- `plan_started_on` 是 `date`，与 `period_start` / `period_end` 同样加 `::text`，确保快照写回时不会因为时区把日期挪一天。

- [ ] **Step 4: 运行测试 — 预期 GREEN**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/tasks/task-undo.service.spec.ts
```

预期：全部 8 个用例通过（原有 6 个 + 新增 2 个）。

- [ ] **Step 5: 提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add \
  backend/src/tasks/task-undo.service.ts \
  backend/src/tasks/task-undo.service.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：撤销服务覆盖 tasks 四个方案字段

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 2.1: 类别 kind 和单一语言 singleLanguage 的登记检查、DTO 带 kind

**Files:**
- Modify: `backend/src/plugins/plugin.types.ts`（行 5–20，`PluginManifest` 加两个可选字段，新增 `PluginKind` type）
- Modify: `backend/src/plugins/plugin-registry.ts`（行 10–88，`checkLocalized`/`validateManifestTexts`/`validateProviders` 按 `singleLanguage` 过滤）
- Modify: `backend/src/plugins/plugins.dto.ts`（行 5–50，`PluginSummaryDto` 加 `kind`，`toSummary`/`toDetail` 带上）
- Test: `backend/src/plugins/plugin-registry.spec.ts`（文件末尾追加新 describe）
- Test: `backend/src/plugins/plugins.catalog.http.spec.ts`（文件末尾追加两个新 `describe.skipIf(!ds)` 块）

**Interfaces:**
- Consumes: 现有 `PluginProvider`、`PluginManifest`、`PluginRegistry`、`toSummary`/`toDetail`
- Produces:
  - `export type PluginKind = 'plugin' | 'plan'` — `plugin.types.ts`
  - `PluginManifest.kind?: PluginKind` — `plugin.types.ts`（缺省视为 `'plugin'`）
  - `PluginManifest.singleLanguage?: Language` — `plugin.types.ts`
  - `PluginSummaryDto.kind: PluginKind` — `plugins.dto.ts`
  - `toSummary(m, installed, language, extra?): PluginSummaryDto` — 现有签名不变，返回值新增 `kind: m.kind ?? 'plugin'`
  - `toDetail(m, installed, language, extra?): PluginDetailDto` — 同上（通过 `...toSummary(...)` 继承）

---

- [ ] **Step 1: 在 `plugin-registry.spec.ts` 末尾追加失败测试**

在现有最后一行 `}` 之后追加：

```ts
import { PluginNotFoundError } from './plugin-errors';

describe('PluginRegistry kind 和 singleLanguage', () => {
  it('kind=plan、singleLanguage=zh、只有中文字段：能注册', () => {
    const p = new FakePluginProvider({
      id: 'plan-zh',
      manifest: { kind: 'plan', singleLanguage: 'zh' },
    });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('singleLanguage=zh、中文简介为空：抛错，消息写明缺少中文简介', () => {
    const p = new FakePluginProvider({
      id: 'plan-no-zh',
      manifest: { kind: 'plan', singleLanguage: 'zh', intro: { zh: '', en: '练好表达' } },
    });
    expect(() => new PluginRegistry([p])).toThrow(/plan-no-zh.*缺少中文简介/);
  });

  it('普通插件缺英文简介：仍然抛错', () => {
    const p = new FakePluginProvider({
      id: 'no-en-intro',
      manifest: { intro: { zh: '简介', en: '' } },
    });
    expect(() => new PluginRegistry([p])).toThrow(/缺少英文简介/);
  });
});
```

> **注意**：`FakePluginProvider` 的默认 manifest 有 `icon.glyph.zh = '假'`（合法汉字）、`icon.glyph.en = 'F'`、`intro.zh = '用于测试'`。对于 `singleLanguage: 'zh'` 的插件，只校验 zh 字段，所以 `glyph.en = 'F'` 不会被 EN_GLYPH_RE 拒绝——这正是第一个用例要证明的。

---

- [ ] **Step 2: 运行看失败**

```bash
cd backend && npx vitest run src/plugins/plugin-registry.spec.ts 2>&1 | tail -20
```

预期输出（前两个新用例报错）：
```
AssertionError: expected [Function] to not throw but got
  "插件 "plan-zh" 的英文图标上的字必须是一到两个大写字母"
AssertionError: expected [Function] to throw error matching /plan-no-zh.*缺少中文简介/
  但实际没有抛错（因为目前不管 singleLanguage，连中文也不查）
```

旧测试全部通过。

---

- [ ] **Step 3a: 修改 `plugin.types.ts`**

在 `export const PLUGIN_PROVIDERS` 一行（行 5）之前插入：

```ts
export type PluginKind = 'plugin' | 'plan';
```

把 `PluginManifest`（行 16–20）改为：

```ts
export interface PluginManifest {
  id: string; name: Localized; icon: PluginIcon; intro: Localized; description: Localized;
  dataLocation: Localized; willDo: Localized[]; cannotDo: Localized[];
  needsAccount: boolean; hasDailyCard: boolean;
  kind?: PluginKind;
  singleLanguage?: Language;
}
```

---

- [ ] **Step 3b: 修改 `plugin-registry.ts`**

把整个文件（行 1–108）替换成以下完整版本（变动点：加 `type LangsArray`；`checkLocalized` 加 `langs` 参数；`validateManifestTexts` 接收 `langs` 并按 `singleLanguage` 分路检查；`validateProviders` 计算 `langs` 传入）：

```ts
import { Inject, Injectable } from '@nestjs/common';
import type { Language } from '../i18n/language';
import type { Localized, PluginProvider } from './plugin.types';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { PluginNotFoundError } from './plugin-errors';

const PLUGIN_ID_RE = /^[a-z0-9-]{1,40}$/;
const CAPABILITY_NAME_RE = /^[a-z][a-z0-9_]{0,30}$/;
const HAN_CHAR_RE = /^[一-鿿]$/;
const EN_GLYPH_RE = /^[A-Z]{1,2}$/;
const LANGS = [['zh', '中文'], ['en', '英文']] as const;

type LangsArray = ReadonlyArray<readonly [string, string]>;

// 按 langs 只查指定语言；缺了报出插件编号、语言和字段
function checkLocalized(
  id: string,
  label: string,
  text: Localized | undefined,
  langs: LangsArray = LANGS,
): void {
  for (const [lang, langLabel] of langs) {
    const v = text?.[lang as keyof Localized];
    if (typeof v !== 'string' || v.trim() === '') {
      throw new Error(`插件 "${id}" 缺少${langLabel}${label}`);
    }
  }
}

function validateManifestTexts(p: PluginProvider, langs: LangsArray): void {
  const m = p.manifest;
  const id = m.id;
  const sl = m.singleLanguage;

  checkLocalized(id, '名字', m.name, langs);
  checkLocalized(id, '图标上的字', m.icon?.glyph, langs);
  checkLocalized(id, '简介', m.intro, langs);
  checkLocalized(id, '详细说明', m.description, langs);
  checkLocalized(id, '"数据存在哪"', m.dataLocation, langs);
  m.willDo.forEach((x, i) => checkLocalized(id, `"它会"第 ${i + 1} 条`, x, langs));
  m.cannotDo.forEach((x, i) => checkLocalized(id, `"它碰不到"第 ${i + 1} 条`, x, langs));

  if (!sl || sl === 'zh') {
    if (m.intro.zh.length > 30) {
      throw new Error(`插件 "${id}" 的中文简介超过 30 字（当前 ${m.intro.zh.length} 字）`);
    }
    if (!HAN_CHAR_RE.test(m.icon.glyph.zh)) {
      throw new Error(`插件 "${id}" 的中文图标上的字必须是一个汉字`);
    }
  }
  if (!sl || sl === 'en') {
    if (m.intro.en.length > 80) {
      throw new Error(`插件 "${id}" 的英文简介超过 80 个字符（当前 ${m.intro.en.length} 个）`);
    }
    if (!EN_GLYPH_RE.test(m.icon.glyph.en)) {
      throw new Error(`插件 "${id}" 的英文图标上的字必须是一到两个大写字母`);
    }
  }
}

function validateProviders(providers: PluginProvider[]): void {
  const seenIds = new Set<string>();
  for (const p of providers) {
    const id = p.manifest.id;
    if (!PLUGIN_ID_RE.test(id)) {
      throw new Error(`插件 "${id}" 编号不合格：必须匹配 ^[a-z0-9-]{1,40}$`);
    }
    if (seenIds.has(id)) {
      throw new Error(`插件 "${id}" 编号重复`);
    }
    seenIds.add(id);

    const sl = p.manifest.singleLanguage as Language | undefined;
    const langs: LangsArray = sl ? LANGS.filter(([l]) => l === sl) : LANGS;

    validateManifestTexts(p, langs);

    if (p.manifest.needsAccount && !p.account) {
      throw new Error(`插件 "${id}" 声明了 needsAccount: true 但没有提供 account`);
    }
    if (!p.manifest.needsAccount && p.account) {
      throw new Error(`插件 "${id}" 有 account 但 needsAccount 不为 true`);
    }
    if (p.account) {
      checkLocalized(id, 'serviceName', p.account.serviceName);
    }
    if (p.capabilities.length > 5) {
      throw new Error(`插件 "${id}" 能力数量超过 5 项（当前 ${p.capabilities.length} 项）`);
    }
    for (const cap of p.capabilities) {
      if (!CAPABILITY_NAME_RE.test(cap.name)) {
        throw new Error(`插件 "${id}" 能力名 "${cap.name}" 不合格：必须匹配 ^[a-z][a-z0-9_]{0,30}$`);
      }
      if (typeof cap.changesData !== 'boolean') {
        throw new Error(`插件 "${id}" 能力 "${cap.name}" 没有声明会不会改动数据（changesData）`);
      }
      checkLocalized(id, `能力 "${cap.name}" 的说明`, cap.description, langs);
      for (const [lang, langLabel] of langs) {
        const len = cap.description[lang as keyof Localized].length;
        if (len > 200) {
          throw new Error(`插件 "${id}" 能力 "${cap.name}" 的${langLabel}说明超过 200 字（当前 ${len} 字）`);
        }
      }
    }
  }
}

@Injectable()
export class PluginRegistry {
  constructor(@Inject(PLUGIN_PROVIDERS) private readonly providers: PluginProvider[]) {
    validateProviders(providers);
  }

  all(): PluginProvider[] { return this.providers; }

  availableTo(userId: string): PluginProvider[] {
    return this.providers.filter(p => !p.isAvailableTo || p.isAvailableTo(userId));
  }

  // 不存在或对该用户不可用时抛 PluginNotFoundError
  getAvailable(id: string, userId: string): PluginProvider {
    const provider = this.availableTo(userId).find(p => p.manifest.id === id);
    if (!provider) throw new PluginNotFoundError();
    return provider;
  }
}
```

> `availableTo` 和 `getAvailable` 的签名此时仍接收 `userId: string`——Task 2.2 再改。

---

- [ ] **Step 3c: 修改 `plugins.dto.ts`**

在文件顶部 import 行加 `PluginKind`：

```ts
import { pick, type ConnectionStatus, type PluginKind, type PluginManifest } from './plugin.types';
```

把 `PluginSummaryDto` 加 `kind` 字段（行 5–12）：

```ts
export type PluginSummaryDto = {
  id: string; name: string; icon: { glyph: string; color: string }; intro: string;
  needsAccount: boolean; hasDailyCard: boolean; installed: boolean;
  serviceName: string | null;
  connection: ConnectionStatus | null;
  kind: PluginKind;
};
```

在 `toSummary` 返回值对象末尾加 `kind`（行 25–34 返回块）：

```ts
  return {
    id: m.id,
    name: pick(m.name, language),
    icon: { glyph: pick(m.icon.glyph, language), color: m.icon.color },
    intro: pick(m.intro, language),
    needsAccount: m.needsAccount,
    hasDailyCard: m.hasDailyCard,
    installed,
    serviceName: extra?.serviceName ?? null,
    connection: extra?.connection ?? null,
    kind: m.kind ?? 'plugin',
  };
```

`toDetail` 通过 `...toSummary(...)` 继承 `kind`，不需额外改动。

---

- [ ] **Step 4: 运行注册器测试，确认 GREEN**

```bash
cd backend && npx vitest run src/plugins/plugin-registry.spec.ts 2>&1 | tail -10
```

预期：所有用例（含新三个）通过，无失败。

---

- [ ] **Step 5: 在 `plugins.catalog.http.spec.ts` 末尾追加 HTTP 层的 kind 测试**

在文件最后一行 `}` 之后追加（注意 `ds` 是文件顶层 `const ds = await createTestDataSource(...)` 变量，在 `describe.skipIf` 里共用）：

```ts
describe.skipIf(!ds)('GET /api/plugins：kind 字段', () => {
  const PLAN_ZH = new FakePluginProvider({
    id: 'plan-zh',
    manifest: { kind: 'plan' as const, singleLanguage: 'zh' as const },
  });

  let kindCtx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;

  beforeAll(async () => {
    kindCtx = await createPluginsApp(ds!, [FAKE_PROVIDER, PLAN_ZH]);
  });
  afterAll(async () => { await kindCtx?.app.close(); });
  beforeEach(async () => {
    [userA] = await resetPluginsDb(ds!);
  });

  it('列表：每项都有 kind 字段，普通插件为 plugin，方案插件为 plan', async () => {
    const res = await request(kindCtx.baseUrl)
      .get('/api/plugins')
      .set({ Authorization: `Bearer ${kindCtx.tokenFor(userA)}` });
    expect(res.status).toBe(200);
    const fake = res.body.find((p: { id: string }) => p.id === 'test-plugin');
    expect(fake?.kind).toBe('plugin');
    const plan = res.body.find((p: { id: string }) => p.id === 'plan-zh');
    expect(plan?.kind).toBe('plan');
  });

  it('详情：kind 字段也返回', async () => {
    const res = await request(kindCtx.baseUrl)
      .get('/api/plugins/plan-zh')
      .set({ Authorization: `Bearer ${kindCtx.tokenFor(userA)}` });
    expect(res.status).toBe(200);
    expect(res.body.kind).toBe('plan');
  });
});
```

---

- [ ] **Step 6: 运行 plugins 测试套件，全部通过**

```bash
cd backend && npx vitest run src/plugins/plugin-registry.spec.ts src/plugins/plugins.catalog.http.spec.ts 2>&1 | tail -10
```

预期：所有用例（含新增）通过。

---

- [ ] **Step 7: 提交**

```bash
cd backend && git add \
  src/plugins/plugin.types.ts \
  src/plugins/plugin-registry.ts \
  src/plugins/plugins.dto.ts \
  src/plugins/plugin-registry.spec.ts \
  src/plugins/plugins.catalog.http.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：插件登记支持 kind 和 singleLanguage，DTO 带 kind

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 2.2: isAvailableTo / availableTo / getAvailable 改为接收 PluginAudience，所有调用处一起改

**Files:**
- Modify: `backend/src/plugins/plugin.types.ts`（行 82，`isAvailableTo?` 签名；文件末尾追加 `PluginAudience` 和 `audienceOf`）
- Modify: `backend/src/plugins/plugin-registry.ts`（行 98–105，`availableTo`/`getAvailable` 参数类型）
- Modify: `backend/src/plugins/plugins.controller.ts`（行 11：加 `audienceOf` import；行 29、56、82、94、123：五处 `user.id` → `audienceOf(user)`）
- Modify: `backend/src/plugins/plugin-runtime.ts`（行 10：加 `audienceOf` import；行 46、50、73：三处 `user.id` → `audienceOf(user)`）
- Modify: `backend/src/plugins/plugin-connection.service.ts`（行 10：加 `audienceOf` import；行 53：`start()` 调用处；行 127：`handleCallback()` 调用处）
- Modify: `backend/src/plugins/feishu-notes/feishu-notes.provider.ts`（行 7：import 加 `PluginAudience`；行 378：`isAvailableTo` 签名和实现）
- Modify: `backend/src/plugins/testing/fake-plugin.ts`（行 1：import 加 `PluginAudience`；行 38：`isAvailableToFn` 类型；行 86–87：`isAvailableTo` 签名）
- Test: `backend/src/plugins/feishu-notes/feishu-notes.provider.spec.ts`（行 166、171、178、186、187：五处直接调用改传 `audience`）
- Test: `backend/src/plugins/plugin-connection.callback.http.spec.ts`（行 22–26：import 加 `PluginAudience`；行 93：`FakeAccountPlugin.isAvailableTo` 签名）
- Test: `backend/src/plugins/plugin-registry.spec.ts`（Task 2.1 新 describe 之后追加 `availableTo` 语言过滤 describe）
- Test: `backend/src/plugins/plugins.catalog.http.spec.ts`（Task 2.1 新 describe 之后追加语言过滤 HTTP describe）

**Interfaces:**
- Consumes: `PluginKind`、`PluginManifest`（Task 2.1 产出）
- Produces:
  - `export interface PluginAudience { userId: string; language: Language }` — `plugin.types.ts`
  - `export function audienceOf(user: { id: string; language: Language }): PluginAudience` — `plugin.types.ts`
  - `PluginProvider.isAvailableTo?(audience: PluginAudience): boolean` — `plugin.types.ts`（行 82）
  - `PluginRegistry.availableTo(audience: PluginAudience): PluginProvider[]` — `plugin-registry.ts`
  - `PluginRegistry.getAvailable(id: string, audience: PluginAudience): PluginProvider` — `plugin-registry.ts`

---

- [ ] **Step 1: 在 `plugin-registry.spec.ts` 末尾（Task 2.1 新 describe 之后）追加失败测试**

```ts
// 此 describe 依赖 Task 2.2 的签名变更；测试前 availableTo 仍接收 string，这里传 object 会 TS 报错
describe('PluginRegistry availableTo 和 getAvailable 按 audience 过滤', () => {
  const makeZhPlan = (id: string) =>
    new FakePluginProvider({
      id,
      manifest: { kind: 'plan' as const, singleLanguage: 'zh' as const },
      isAvailableToFn: (audience) => audience.language === 'zh',
    });

  it('zh 用户能看到 singleLanguage=zh 的方案插件', () => {
    const registry = new PluginRegistry([makeZhPlan('plan-a')]);
    const result = registry.availableTo({ userId: 'u1', language: 'zh' });
    expect(result.map(p => p.manifest.id)).toContain('plan-a');
  });

  it('en 用户看不到 singleLanguage=zh 的方案插件', () => {
    const registry = new PluginRegistry([makeZhPlan('plan-b')]);
    const result = registry.availableTo({ userId: 'u1', language: 'en' });
    expect(result.map(p => p.manifest.id)).not.toContain('plan-b');
  });

  it('en 用户调 getAvailable 拿 zh 方案：抛 PluginNotFoundError', () => {
    const registry = new PluginRegistry([makeZhPlan('plan-c')]);
    expect(() => registry.getAvailable('plan-c', { userId: 'u1', language: 'en' }))
      .toThrow(PluginNotFoundError);
  });
});
```

---

- [ ] **Step 2: 运行看失败**

```bash
cd backend && npx vitest run src/plugins/plugin-registry.spec.ts 2>&1 | tail -20
```

注意：vitest 用 esbuild 转译、**不做类型检查**，这三个注册处单元测试在运行时可能已经通过（对象照样传进 `isAvailableTo`，`.language` 读得到），看不到真正的失败。真正的失败要从调用处看：**现在就把 Step 5 的 HTTP 测试也加进 `plugins.catalog.http.spec.ts`**，然后运行：

```bash
cd backend && npx vitest run src/plugins/plugins.catalog.http.spec.ts 2>&1 | tail -20
```

预期失败：`zh 用户列表里能看到中文方案插件` 不通过——控制器现在把 `user.id` 字符串传给 `availableTo`，测试插件的 `isAvailableToFn` 读 `audience.language` 得到 `undefined`，中文用户也看不到这个插件。

---

- [ ] **Step 3a: 修改 `plugin.types.ts`——新增 `PluginAudience`、`audienceOf`，改 `isAvailableTo?` 签名**

把行 82（`isAvailableTo?(userId: string): boolean;`）改为：

```ts
  isAvailableTo?(audience: PluginAudience): boolean;
```

在文件末尾（`onUninstall` 行之后）追加：

```ts
export interface PluginAudience { userId: string; language: Language }

export function audienceOf(user: { id: string; language: Language }): PluginAudience {
  return { userId: user.id, language: user.language };
}
```

---

- [ ] **Step 3b: 修改 `plugin-registry.ts`——`availableTo`/`getAvailable` 换签名，加 `PluginAudience` import**

把行 2（`import type { Localized, PluginProvider } from './plugin.types';`）改为：

```ts
import type { Localized, PluginAudience, PluginProvider } from './plugin.types';
```

把类内的 `availableTo` 和 `getAvailable`（行 98–107）改为：

```ts
  availableTo(audience: PluginAudience): PluginProvider[] {
    return this.providers.filter(p => !p.isAvailableTo || p.isAvailableTo(audience));
  }

  // 不存在或对该用户不可用时抛 PluginNotFoundError
  getAvailable(id: string, audience: PluginAudience): PluginProvider {
    const provider = this.availableTo(audience).find(p => p.manifest.id === id);
    if (!provider) throw new PluginNotFoundError();
    return provider;
  }
```

---

- [ ] **Step 3c: 修改 `plugins.controller.ts`——5 处调用改传 audience**

把行 11（`import { pick, type ConnectionStatus } from './plugin.types';`）改为：

```ts
import { pick, audienceOf, type ConnectionStatus } from './plugin.types';
```

逐处改动（行号以当前文件为准）：

| 行 | 改前 | 改后 |
|---|---|---|
| 29 | `this.registry.availableTo(user.id)` | `this.registry.availableTo(audienceOf(user))` |
| 56 | `this.registry.getAvailable(id, user.id)` | `this.registry.getAvailable(id, audienceOf(user))` |
| 82 | `this.registry.getAvailable(id, user.id)` | `this.registry.getAvailable(id, audienceOf(user))` |
| 94 | `this.registry.getAvailable(id, user.id)` | `this.registry.getAvailable(id, audienceOf(user))` |
| 123 | `this.registry.getAvailable(id, user.id)` | `this.registry.getAvailable(id, audienceOf(user))` |

---

- [ ] **Step 3d: 修改 `plugin-runtime.ts`——3 处调用改传 audience**

把行 10（`import { pick, type CapabilityResult, ...`）中加入 `audienceOf`：

```ts
import { pick, audienceOf, type CapabilityResult, type PluginActionRequest, type PluginCapability, type PluginProvider, type PluginUserContext } from './plugin.types';
```

逐处改动：

| 行 | 改前 | 改后 |
|---|---|---|
| 46 | `this.registry.availableTo(user.id)` | `this.registry.availableTo(audienceOf(user))` |
| 50 | `this.registry.getAvailable(pluginId, user.id)` | `this.registry.getAvailable(pluginId, audienceOf(user))` |
| 73 | `this.registry.getAvailable(pluginId, user.id)` | `this.registry.getAvailable(pluginId, audienceOf(user))` |

---

- [ ] **Step 3e: 修改 `plugin-connection.service.ts`——`start()` 和 `handleCallback()` 两处调用**

把行 10（`import type { ConnectionStatus, AccessHandle, TokenSet, PluginProvider, PluginUserContext } from './plugin.types';`）改为：

```ts
import { audienceOf, type ConnectionStatus, type AccessHandle, type TokenSet, type PluginProvider, type PluginUserContext } from './plugin.types';
```

行 53（`start()` 方法内）：

```ts
// 改前：
const provider = this.registry.getAvailable(pluginId, user.id);
// 改后：
const provider = this.registry.getAvailable(pluginId, audienceOf(user));
```

行 127（`handleCallback()` 方法内；`language` 是该方法内第 115 行已读出的 `const language: Language = userRows[0]?.language ?? 'zh'`）：

```ts
// 改前：
provider = this.registry.getAvailable(pluginId, userId);
// 改后：
provider = this.registry.getAvailable(pluginId, { userId, language });
```

---

- [ ] **Step 3f: 修改 `feishu-notes/feishu-notes.provider.ts`——`isAvailableTo` 签名改用 `audience.userId`**

在行 7（`import type { ... } from '../plugin.types';`）的类型列表里追加 `PluginAudience`：

```ts
import type {
  PluginProvider,
  PluginCapability,
  PluginManifest,
  PluginUserContext,
  CapabilityResult,
  PluginActionRequest,
  PluginAccount,
  PluginAudience,
} from '../plugin.types';
```

把行 378–380（`isAvailableTo`）改为：

```ts
  isAvailableTo(audience: PluginAudience): boolean {
    return this.cfg.allowedUserIds.some(id => id === audience.userId);
  }
```

---

- [ ] **Step 3g: 修改 `testing/fake-plugin.ts`——`isAvailableToFn` 类型和 `isAvailableTo` 实现**

把行 1（`import type { ... } from '../plugin.types';`）中加入 `PluginAudience`：

```ts
import type {
  AccountConnector, CapabilityResult, Localized, PluginAccount, PluginAudience,
  PluginActionRequest, PluginCapability, PluginManifest,
  PluginProvider, PluginUserContext,
} from '../plugin.types';
```

把行 38（`isAvailableToFn?: (userId: string) => boolean;`）改为：

```ts
  isAvailableToFn?: (audience: PluginAudience) => boolean;
```

把行 86–87（`isAvailableTo` 方法）改为：

```ts
  isAvailableTo(audience: PluginAudience): boolean {
    return this.opts.isAvailableToFn ? this.opts.isAvailableToFn(audience) : true;
  }
```

---

- [ ] **Step 3h: 更新受签名影响的三个测试文件**

**`feishu-notes/feishu-notes.provider.spec.ts`**：把 describe `'FeishuNotesProvider: isAvailableTo'`（行 163–189）内的五处直接调用改传 audience 对象：

| 行 | 改前 | 改后 |
|---|---|---|
| 166 | `provider.isAvailableTo('u-allowed-1')` | `provider.isAvailableTo({ userId: 'u-allowed-1', language: 'zh' })` |
| 171 | `provider.isAvailableTo('u-other-99')` | `provider.isAvailableTo({ userId: 'u-other-99', language: 'zh' })` |
| 178 | `provider.isAvailableTo('u-allowed-1')` | `provider.isAvailableTo({ userId: 'u-allowed-1', language: 'zh' })` |
| 186 | `provider.isAvailableTo('42')` | `provider.isAvailableTo({ userId: '42', language: 'zh' })` |
| 187 | `provider.isAvailableTo(42 as unknown as string)` | `provider.isAvailableTo({ userId: 42 as unknown as string, language: 'zh' })` |

**`plugin-connection.callback.http.spec.ts`**：在行 22–26 的 import 对象里追加 `PluginAudience`（`type` 导入即可）；把 `FakeAccountPlugin`（行 69–97）的 `isAvailableTo` 方法签名（行 93）改为：

```ts
  isAvailableTo(_audience: PluginAudience): boolean { return true; }
```

---

- [ ] **Step 4: 运行单元测试看通过**

```bash
cd backend && npx vitest run src/plugins/plugin-registry.spec.ts 2>&1 | tail -10
```

预期：所有用例（含新增三个）通过。

---

- [ ] **Step 5: 核对语言过滤 HTTP 测试（Step 2 时已追加到 `plugins.catalog.http.spec.ts` 末尾、Task 2.1 新 describe 之后；内容如下）**

```ts
describe.skipIf(!ds)('GET/POST /api/plugins：方案插件按用户语言过滤', () => {
  const ZH_PLAN = new FakePluginProvider({
    id: 'plan-zh-filter',
    manifest: { kind: 'plan' as const, singleLanguage: 'zh' as const },
    isAvailableToFn: (audience) => audience.language === 'zh',
  });

  let langCtx: Awaited<ReturnType<typeof createPluginsApp>>;
  let zhUserId: string;
  let enUserId: string;

  beforeAll(async () => {
    langCtx = await createPluginsApp(ds!, [ZH_PLAN]);
  });
  afterAll(async () => { await langCtx?.app.close(); });
  beforeEach(async () => {
    await ds!.query(
      'TRUNCATE plugin_feishu_notes_targets, plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE',
    );
    const [zhRow] = await ds!.query(
      `INSERT INTO users (email, password_hash) VALUES ('zh@filter.com', 'x') RETURNING id`,
    );
    zhUserId = String(zhRow.id);
    const [enRow] = await ds!.query(
      `INSERT INTO users (email, password_hash, language) VALUES ('en@filter.com', 'x', 'en') RETURNING id`,
    );
    enUserId = String(enRow.id);
  });

  it('zh 用户列表里能看到中文方案插件', async () => {
    const res = await request(langCtx.baseUrl)
      .get('/api/plugins')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(zhUserId)}` });
    expect(res.status).toBe(200);
    const plan = res.body.find((p: { id: string }) => p.id === 'plan-zh-filter');
    expect(plan).toBeDefined();
    expect(plan?.kind).toBe('plan');
  });

  it('en 用户列表里看不到中文方案插件', async () => {
    const res = await request(langCtx.baseUrl)
      .get('/api/plugins')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(enUserId)}` });
    expect(res.status).toBe(200);
    const plan = res.body.find((p: { id: string }) => p.id === 'plan-zh-filter');
    expect(plan).toBeUndefined();
  });

  it('en 用户请求中文方案插件详情：404', async () => {
    const res = await request(langCtx.baseUrl)
      .get('/api/plugins/plan-zh-filter')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(enUserId)}` });
    expect(res.status).toBe(404);
  });

  it('en 用户安装中文方案插件：404', async () => {
    const res = await request(langCtx.baseUrl)
      .post('/api/plugins/plan-zh-filter/installation')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(enUserId)}` });
    expect(res.status).toBe(404);
  });

  it('en 用户请求中文方案插件页面：404', async () => {
    // zh 用户先安装，确保插件存在安装记录，再用 en 用户请求页面
    await request(langCtx.baseUrl)
      .post('/api/plugins/plan-zh-filter/installation')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(zhUserId)}` });
    const res = await request(langCtx.baseUrl)
      .get('/api/plugins/plan-zh-filter/page')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(enUserId)}` });
    expect(res.status).toBe(404);
  });

  it('飞书白名单：isAvailableToFn 以 audience.userId 判断，白名单用户可见、非白名单不可见', async () => {
    const feishuLike = new FakePluginProvider({
      id: 'allow-test',
      isAvailableToFn: (audience) => audience.userId === zhUserId,
    });
    const fCtx = await createPluginsApp(ds!, [feishuLike]);
    try {
      const zhRes = await request(fCtx.baseUrl)
        .get('/api/plugins')
        .set({ Authorization: `Bearer ${fCtx.tokenFor(zhUserId)}` });
      const enRes = await request(fCtx.baseUrl)
        .get('/api/plugins')
        .set({ Authorization: `Bearer ${fCtx.tokenFor(enUserId)}` });
      expect(zhRes.body.some((p: { id: string }) => p.id === 'allow-test')).toBe(true);
      expect(enRes.body.some((p: { id: string }) => p.id === 'allow-test')).toBe(false);
    } finally {
      await fCtx.app.close();
    }
  });
});
```

---

- [ ] **Step 6: 运行整个 plugins 目录测试，全部通过**

```bash
cd backend && npx vitest run src/plugins 2>&1 | tail -20
```

预期：所有文件、所有用例通过，包括：
- `plugin-registry.spec.ts`（所有旧用例 + 新三个）
- `plugin-runtime.spec.ts`（无变动，全通过；`isAvailableToFn: () => false` 兼容新签名）
- `plugins.catalog.http.spec.ts`（所有旧用例 + Task 2.1/2.2 新用例）
- `feishu-notes/feishu-notes.provider.spec.ts`（`isAvailableTo` 白名单测试用新签名）
- `plugin-connection.callback.http.spec.ts`（`FakeAccountPlugin.isAvailableTo` 更新签名）

---

- [ ] **Step 7: 提交**

```bash
cd backend && git add \
  src/plugins/plugin.types.ts \
  src/plugins/plugin-registry.ts \
  src/plugins/plugins.controller.ts \
  src/plugins/plugin-runtime.ts \
  src/plugins/plugin-connection.service.ts \
  src/plugins/feishu-notes/feishu-notes.provider.ts \
  src/plugins/testing/fake-plugin.ts \
  src/plugins/plugin-registry.spec.ts \
  src/plugins/plugins.catalog.http.spec.ts \
  src/plugins/feishu-notes/feishu-notes.provider.spec.ts \
  src/plugins/plugin-connection.callback.http.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：isAvailableTo 改为接收 PluginAudience，所有调用处跟进

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 3.1: 方案文件 Schema 和加载

**Files:**
- Create: `backend/src/plugins/goal-plans/plan-file.ts`
- Create: `backend/src/plugins/goal-plans/plan-file.spec.ts`

**Interfaces:**

Consumes: 无（此任务是本模块第一个）

Produces:
```ts
// backend/src/plugins/goal-plans/plan-file.ts
export interface GoalPlanPractice { code: string; title: string; minutes: number; timesPerWeek: number; howTo: string }
export interface GoalPlanLink { label: string; url: string }
export interface GoalPlanStage { name: string; weeks: number; outcome: string; practices: GoalPlanPractice[]; links: GoalPlanLink[] }
export interface GoalPlanQuestion { text: string; options: string[] }
export interface GoalPlan {
  id: string; language: 'zh' | 'en'; name: string;
  icon: { glyph: string; color: string };
  intro: string; description: string; fitFor: string[]; notFitFor: string[];
  questions: GoalPlanQuestion[]; startRule: string; stages: GoalPlanStage[];
}
export class GoalPlanFileError extends Error { constructor(readonly fileName: string, readonly reason: string) }
export const goalPlanFileSchema: z.ZodType<GoalPlan>;
export function parseGoalPlan(raw: unknown, fileName: string): GoalPlan;
export function loadGoalPlans(dir: string, logger: { error(msg: string): void }): GoalPlan[];
export const GOAL_PLANS_DIR: string;   // join(__dirname, 'plans')
```

---

- [ ] **Step 1: 写失败测试**

创建 `backend/src/plugins/goal-plans/plan-file.spec.ts`：

```typescript
import { describe, it, expect, vi } from 'vitest';
import { join } from 'path';
import { existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { mkdtempSync, writeFileSync } from 'fs';
import * as yaml from 'js-yaml';
import { parseGoalPlan, loadGoalPlans, GOAL_PLANS_DIR, GoalPlanFileError } from './plan-file';

// ─── 合格方案的最小 fixture ───────────────────────────────────────────────────

const validZh = {
  id: 'plan-test-zh',
  language: 'zh',
  name: '测试方案',
  icon: { glyph: '测', color: '#123456' },
  intro: '这是简介，不超过三十字',
  description: '这是详细说明',
  fitFor: ['适合人群一'],
  notFitFor: ['不适合人群一'],
  questions: [],
  startRule: '从第一阶段开始',
  stages: [{
    name: '第一阶段',
    weeks: 4,
    outcome: '结束时能做到这件事',
    practices: [{ code: 'p1-do', title: '练习一', minutes: 20, timesPerWeek: 3, howTo: '怎么做这件事具体说明' }],
    links: [],
  }],
};

function withStage(override: Partial<typeof validZh.stages[0]>) {
  return { ...validZh, stages: [{ ...validZh.stages[0], ...override }] };
}
function withPractice(override: Partial<typeof validZh.stages[0]['practices'][0]>) {
  return withStage({ practices: [{ ...validZh.stages[0].practices[0], ...override }] });
}

// ─── 合格方案通过 ─────────────────────────────────────────────────────────────

describe('parseGoalPlan: 合格方案不报错', () => {
  it('zh 方案合格', () => {
    expect(() => parseGoalPlan(validZh, 'valid.yaml')).not.toThrow();
  });

  it('en 方案合格', () => {
    const en = {
      ...validZh,
      id: 'plan-test-en',
      language: 'en',
      icon: { glyph: 'AB', color: '#ABCDEF' },
      intro: 'A short intro under 80 chars',
    };
    expect(() => parseGoalPlan(en, 'valid-en.yaml')).not.toThrow();
  });
});

// ─── 编号规则 ─────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 编号', () => {
  it('不以 plan- 开头 → 编号格式不合格', () => {
    expect(() => parseGoalPlan({ ...validZh, id: 'bad-id-no-prefix' }, 'x.yaml'))
      .toThrow(/编号/);
  });

  it('超过 40 个字符 → 编号超过 40 个字符', () => {
    const id = 'plan-' + 'a'.repeat(36); // plan- + 36 = 41 chars
    expect(() => parseGoalPlan({ ...validZh, id }, 'x.yaml'))
      .toThrow(/编号/);
  });

  it('含大写字母 → 不合格', () => {
    expect(() => parseGoalPlan({ ...validZh, id: 'plan-BadId' }, 'x.yaml'))
      .toThrow(/编号/);
  });
});

// ─── 语言 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 语言', () => {
  it('language 不是 zh/en → 语言必须是 zh 或 en', () => {
    expect(() => parseGoalPlan({ ...validZh, language: 'fr' }, 'x.yaml'))
      .toThrow(/语言/);
  });
});

// ─── 图标 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 图标', () => {
  it('zh 方案图标不是单个汉字 → 中文图标必须是一个汉字', () => {
    expect(() => parseGoalPlan({ ...validZh, icon: { glyph: 'AB', color: '#123456' } }, 'x.yaml'))
      .toThrow(/中文图标必须是一个汉字/);
  });

  it('en 方案图标含小写 → 英文图标必须是一到两个大写拉丁字母', () => {
    const en = { ...validZh, id: 'plan-en2', language: 'en', icon: { glyph: 'ab', color: '#123456' },
      intro: 'Short intro' };
    expect(() => parseGoalPlan(en, 'x.yaml'))
      .toThrow(/英文图标必须是一到两个大写拉丁字母/);
  });

  it('en 方案图标超过两个字母 → 不合格', () => {
    const en = { ...validZh, id: 'plan-en3', language: 'en', icon: { glyph: 'ABC', color: '#123456' },
      intro: 'Short intro' };
    expect(() => parseGoalPlan(en, 'x.yaml'))
      .toThrow(/英文图标必须是一到两个大写拉丁字母/);
  });

  it('颜色格式不合格 → 颜色格式不合格', () => {
    expect(() => parseGoalPlan({ ...validZh, icon: { glyph: '测', color: 'red' } }, 'x.yaml'))
      .toThrow(/颜色格式不合格/);
  });
});

// ─── 简介长度 ──────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 简介长度', () => {
  it('zh 简介超过 30 字 → 中文简介超过 30 个字', () => {
    expect(() => parseGoalPlan({ ...validZh, intro: '这'.repeat(31) }, 'x.yaml'))
      .toThrow(/中文简介超过 30 个字/);
  });

  it('en 简介超过 80 字符 → 英文简介超过 80 个字符', () => {
    const en = { ...validZh, id: 'plan-en4', language: 'en', icon: { glyph: 'AB', color: '#123456' },
      intro: 'A'.repeat(81) };
    expect(() => parseGoalPlan(en, 'x.yaml'))
      .toThrow(/英文简介超过 80 个字符/);
  });
});

// ─── 问题 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 问题', () => {
  it('超过 2 个问题 → 问题最多 2 个', () => {
    const q = { text: '问', options: ['A', 'B'] };
    expect(() => parseGoalPlan({ ...validZh, questions: [q, q, q] }, 'x.yaml'))
      .toThrow(/问题最多 2 个/);
  });

  it('选项少于 2 个 → 每个问题的选项在 2 到 4 个之间', () => {
    expect(() => parseGoalPlan({ ...validZh, questions: [{ text: '问', options: ['A'] }] }, 'x.yaml'))
      .toThrow(/每个问题的选项在 2 到 4 个之间/);
  });

  it('选项超过 4 个 → 每个问题的选项在 2 到 4 个之间', () => {
    expect(() => parseGoalPlan({ ...validZh, questions: [{ text: '问', options: ['A','B','C','D','E'] }] }, 'x.yaml'))
      .toThrow(/每个问题的选项在 2 到 4 个之间/);
  });
});

// ─── 阶段 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 阶段', () => {
  it('0 个阶段 → 阶段数必须在 1 到 6 之间', () => {
    expect(() => parseGoalPlan({ ...validZh, stages: [] }, 'x.yaml'))
      .toThrow(/阶段数必须在 1 到 6 之间/);
  });

  it('7 个阶段 → 阶段数必须在 1 到 6 之间', () => {
    const s = validZh.stages[0];
    expect(() => parseGoalPlan({ ...validZh, stages: [s,s,s,s,s,s,s] }, 'x.yaml'))
      .toThrow(/阶段数必须在 1 到 6 之间/);
  });

  it('阶段 weeks=0 → 每个阶段的持续周数必须在 1 到 12 之间', () => {
    expect(() => parseGoalPlan(withStage({ weeks: 0 }), 'x.yaml'))
      .toThrow(/每个阶段的持续周数必须在 1 到 12 之间/);
  });

  it('阶段 weeks=13 → 每个阶段的持续周数必须在 1 到 12 之间', () => {
    expect(() => parseGoalPlan(withStage({ weeks: 13 }), 'x.yaml'))
      .toThrow(/每个阶段的持续周数必须在 1 到 12 之间/);
  });

  it('所有阶段周数之和 > 52 → 所有阶段周数之和不能超过 52 周', () => {
    const bigStage = { ...validZh.stages[0], weeks: 12 };
    const stages = [bigStage, bigStage, bigStage, bigStage, { ...bigStage, weeks: 5 }]; // 12*4+5=53
    expect(() => parseGoalPlan({ ...validZh, stages }, 'x.yaml'))
      .toThrow(/所有阶段周数之和不能超过 52 周/);
  });
});

// ─── 练习 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 练习', () => {
  it('0 项练习 → 每个阶段的练习数必须在 1 到 3 之间', () => {
    expect(() => parseGoalPlan(withStage({ practices: [] }), 'x.yaml'))
      .toThrow(/每个阶段的练习数必须在 1 到 3 之间/);
  });

  it('4 项练习 → 每个阶段的练习数必须在 1 到 3 之间', () => {
    const p = validZh.stages[0].practices[0];
    expect(() => parseGoalPlan(withStage({ practices: [
      { ...p, code: 'p-a' }, { ...p, code: 'p-b' }, { ...p, code: 'p-c' }, { ...p, code: 'p-d' },
    ] }), 'x.yaml'))
      .toThrow(/每个阶段的练习数必须在 1 到 3 之间/);
  });

  it('练习代号含大写 → 练习代号格式不合格', () => {
    expect(() => parseGoalPlan(withPractice({ code: 'P1-bad' }), 'x.yaml'))
      .toThrow(/练习代号格式不合格/);
  });

  it('练习代号为空 → 练习代号格式不合格', () => {
    expect(() => parseGoalPlan(withPractice({ code: '' }), 'x.yaml'))
      .toThrow(/练习代号格式不合格/);
  });

  it('练习代号跨阶段重复 → 练习代号重复', () => {
    const p = validZh.stages[0].practices[0];
    const stage2 = { ...validZh.stages[0], name: '第二阶段', practices: [{ ...p, code: 'p1-do' }] };
    expect(() => parseGoalPlan({ ...validZh, stages: [validZh.stages[0], stage2] }, 'x.yaml'))
      .toThrow(/练习代号重复/);
  });

  it('练习标题超过 20 个字 → 任务标题超过 20 个字', () => {
    expect(() => parseGoalPlan(withPractice({ title: '这个标题超过二十个字啊这里超过二十个字了吧' }), 'x.yaml'))
      .toThrow(/任务标题超过 20 个字/);
  });

  it('howTo 超过 150 个字 → 做法超过 150 个字', () => {
    expect(() => parseGoalPlan(withPractice({ howTo: '字'.repeat(151) }), 'x.yaml'))
      .toThrow(/做法超过 150 个字/);
  });

  it('minutes=4 → 每次时长必须在 5 到 120 分钟之间', () => {
    expect(() => parseGoalPlan(withPractice({ minutes: 4 }), 'x.yaml'))
      .toThrow(/每次时长必须在 5 到 120 分钟之间/);
  });

  it('minutes=121 → 每次时长必须在 5 到 120 分钟之间', () => {
    expect(() => parseGoalPlan(withPractice({ minutes: 121 }), 'x.yaml'))
      .toThrow(/每次时长必须在 5 到 120 分钟之间/);
  });

  it('timesPerWeek=0 → 每周次数必须在 1 到 7 之间', () => {
    expect(() => parseGoalPlan(withPractice({ timesPerWeek: 0 }), 'x.yaml'))
      .toThrow(/每周次数必须在 1 到 7 之间/);
  });

  it('timesPerWeek=8 → 每周次数必须在 1 到 7 之间', () => {
    expect(() => parseGoalPlan(withPractice({ timesPerWeek: 8 }), 'x.yaml'))
      .toThrow(/每周次数必须在 1 到 7 之间/);
  });
});

// ─── 链接 ─────────────────────────────────────────────────────────────────────

describe('parseGoalPlan: 链接', () => {
  it('超过 3 个链接 → 每个阶段最多 3 个参考链接', () => {
    const link = { label: '链接', url: 'https://example.com' };
    expect(() => parseGoalPlan(withStage({ links: [link, link, link, link] }), 'x.yaml'))
      .toThrow(/每个阶段最多 3 个参考链接/);
  });

  it('链接用 http:// → 链接必须以 https:// 开头', () => {
    expect(() => parseGoalPlan(withStage({ links: [{ label: '测试链接', url: 'http://example.com' }] }), 'x.yaml'))
      .toThrow(/链接必须以 https:\/\/ 开头/);
  });
});

// ─── 一份不合格不影响其他方案 ─────────────────────────────────────────────────

describe('loadGoalPlans', () => {
  it('一份不合格不影响其他方案', () => {
    const dir = mkdtempSync(join(tmpdir(), 'goal-plans-test-'));
    const good = { ...validZh, id: 'plan-good-one' };
    const bad = { ...validZh, id: 'plan-bad-one', stages: [{
      ...validZh.stages[0],
      practices: [{ ...validZh.stages[0].practices[0], title: '这个标题超过二十个字啊这里超过二十个字了吧' }],
    }] };
    writeFileSync(join(dir, 'plan-good-one.yaml'), yaml.dump(good));
    writeFileSync(join(dir, 'plan-bad-one.yaml'), yaml.dump(bad));
    const logger = { error: vi.fn() };
    const plans = loadGoalPlans(dir, logger);
    expect(plans).toHaveLength(1);
    expect(plans[0].id).toBe('plan-good-one');
    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error.mock.calls[0][0]).toContain('plan-bad-one.yaml');
    expect(logger.error.mock.calls[0][0]).toContain('任务标题超过 20 个字');
  });

  it('编号重复时后一个被跳过', () => {
    const dir = mkdtempSync(join(tmpdir(), 'goal-plans-dup-'));
    const p1 = { ...validZh, id: 'plan-dup-id' };
    writeFileSync(join(dir, 'a-plan-dup-id.yaml'), yaml.dump(p1));
    writeFileSync(join(dir, 'b-plan-dup-id.yaml'), yaml.dump(p1));
    const logger = { error: vi.fn() };
    const plans = loadGoalPlans(dir, logger);
    expect(plans).toHaveLength(1);
    expect(logger.error).toHaveBeenCalled();
  });

  it('加载 GOAL_PLANS_DIR 下全部方案文件，都合格', () => {
    const logger = { error: vi.fn() };
    const plans = loadGoalPlans(GOAL_PLANS_DIR, logger);
    expect(logger.error).not.toHaveBeenCalled();
    // 至少 0 份（Task 4.1 加入 expression-12w 后会是 1 份）
  });

  it('对照 practice-codes.lock，锁里的每个代号在对应方案里都还在', () => {
    const lockPath = join(GOAL_PLANS_DIR, 'practice-codes.lock');
    if (!existsSync(lockPath)) return; // Task 4.1 之前跳过
    const logger = { error: vi.fn() };
    const plans = loadGoalPlans(GOAL_PLANS_DIR, logger);
    const planMap = new Map(plans.map(p => [p.id, p]));
    const lines = readFileSync(lockPath, 'utf8').trim().split('\n').filter(Boolean);
    for (const line of lines) {
      const [planId, code] = line.split(' ');
      const plan = planMap.get(planId);
      expect(plan, `锁文件中方案 ${planId} 不存在`).toBeDefined();
      const allCodes = plan!.stages.flatMap(s => s.practices.map(p => p.code));
      expect(allCodes, `方案 ${planId} 中找不到练习代号 ${code}`).toContain(code);
    }
  });
});
```

- [ ] **Step 2: 运行看失败**

```bash
cd backend && npx vitest run src/plugins/goal-plans/plan-file.spec.ts
```

预期失败信息：`Cannot find module './plan-file'`（文件尚未创建）

- [ ] **Step 3: 最小实现**

创建 `backend/src/plugins/goal-plans/plan-file.ts`：

```typescript
import { join } from 'path';
import { readdirSync, readFileSync } from 'fs';
import * as yaml from 'js-yaml';  // 与 app.module.ts 的写法一致
import { z } from 'zod';
import type { Language } from '../../i18n/language';

export interface GoalPlanPractice {
  code: string; title: string; minutes: number; timesPerWeek: number; howTo: string;
}
export interface GoalPlanLink { label: string; url: string }
export interface GoalPlanStage {
  name: string; weeks: number; outcome: string;
  practices: GoalPlanPractice[]; links: GoalPlanLink[];
}
export interface GoalPlanQuestion { text: string; options: string[] }
export interface GoalPlan {
  id: string; language: Language; name: string;
  icon: { glyph: string; color: string };
  intro: string; description: string; fitFor: string[]; notFitFor: string[];
  questions: GoalPlanQuestion[]; startRule: string; stages: GoalPlanStage[];
}

export class GoalPlanFileError extends Error {
  constructor(readonly fileName: string, readonly reason: string) {
    super(`方案文件 ${fileName} 不合格：${reason}`);
    this.name = 'GoalPlanFileError';
  }
}

const PLAN_ID_RE = /^plan-[a-z0-9-]{1,35}$/;
const HAN_RE = /^[一-鿿]$/;
const EN_GLYPH_RE = /^[A-Z]{1,2}$/;
const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const CODE_RE = /^[a-z0-9-]{1,40}$/;

const practiceSchema = z.object({
  code: z.string().regex(CODE_RE, '练习代号格式不合格'),
  title: z.string(),
  minutes: z.number().int(),
  timesPerWeek: z.number().int(),
  howTo: z.string(),
});

const linkSchema = z.object({
  label: z.string(),
  url: z.string(),
});

const stageSchema = z.object({
  name: z.string(),
  weeks: z.number().int(),
  outcome: z.string(),
  practices: z.array(practiceSchema),
  links: z.array(linkSchema),
});

const baseSchema = z.object({
  id: z.string(),
  language: z.enum(['zh', 'en']),
  name: z.string(),
  icon: z.object({ glyph: z.string(), color: z.string() }),
  intro: z.string(),
  description: z.string(),
  fitFor: z.array(z.string()),
  notFitFor: z.array(z.string()),
  questions: z.array(z.object({ text: z.string(), options: z.array(z.string()) })),
  startRule: z.string(),
  stages: z.array(stageSchema),
});

export const goalPlanFileSchema: z.ZodType<GoalPlan> = baseSchema.superRefine((plan, ctx) => {
  const addIssue = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });

  // 编号
  if (!PLAN_ID_RE.test(plan.id) || plan.id.length > 40) {
    addIssue('编号格式不合格：必须以 plan- 开头，只含小写字母、数字和连字符，不超过 40 个字符');
    return;
  }

  // 图标
  if (plan.language === 'zh' && !HAN_RE.test(plan.icon.glyph)) {
    addIssue('中文图标必须是一个汉字');
  }
  if (plan.language === 'en' && !EN_GLYPH_RE.test(plan.icon.glyph)) {
    addIssue('英文图标必须是一到两个大写拉丁字母');
  }

  // 颜色
  if (!COLOR_RE.test(plan.icon.color)) {
    addIssue('颜色格式不合格：必须是 #RRGGBB 格式');
  }

  // 简介长度
  if (plan.language === 'zh' && plan.intro.length > 30) {
    addIssue(`中文简介超过 30 个字（当前 ${plan.intro.length} 个字）`);
  }
  if (plan.language === 'en' && plan.intro.length > 80) {
    addIssue(`英文简介超过 80 个字符（当前 ${plan.intro.length} 个字符）`);
  }

  // 语言（enum 已检查）

  // 问题数量
  if (plan.questions.length > 2) {
    addIssue('问题最多 2 个');
  }
  for (const q of plan.questions) {
    if (q.options.length < 2 || q.options.length > 4) {
      addIssue('每个问题的选项在 2 到 4 个之间');
    }
  }

  // 阶段数
  if (plan.stages.length < 1 || plan.stages.length > 6) {
    addIssue('阶段数必须在 1 到 6 之间');
    return;
  }

  // 总周数
  const totalWeeks = plan.stages.reduce((s, st) => s + st.weeks, 0);
  if (totalWeeks > 52) {
    addIssue(`所有阶段周数之和不能超过 52 周（当前 ${totalWeeks} 周）`);
  }

  const allCodes = new Set<string>();
  for (const stage of plan.stages) {
    // 每阶段周数
    if (stage.weeks < 1 || stage.weeks > 12) {
      addIssue('每个阶段的持续周数必须在 1 到 12 之间');
    }
    // 练习数
    if (stage.practices.length < 1 || stage.practices.length > 3) {
      addIssue('每个阶段的练习数必须在 1 到 3 之间');
    }
    for (const p of stage.practices) {
      // 代号格式（已在 practiceSchema 检查）
      // 代号唯一
      if (allCodes.has(p.code)) {
        addIssue(`练习代号重复：${p.code}`);
      }
      allCodes.add(p.code);
      // 标题长度
      if (p.title.length > 20) {
        addIssue('任务标题超过 20 个字');
      }
      // howTo 长度
      if (p.howTo.length > 150) {
        addIssue('做法超过 150 个字');
      }
      // 时长
      if (p.minutes < 5 || p.minutes > 120) {
        addIssue('每次时长必须在 5 到 120 分钟之间');
      }
      // 每周次数
      if (p.timesPerWeek < 1 || p.timesPerWeek > 7) {
        addIssue('每周次数必须在 1 到 7 之间');
      }
    }
    // 链接数
    if (stage.links.length > 3) {
      addIssue('每个阶段最多 3 个参考链接');
    }
    for (const l of stage.links) {
      if (!l.url.startsWith('https://')) {
        addIssue('链接必须以 https:// 开头');
      }
    }
  }
}) as z.ZodType<GoalPlan>;

export function parseGoalPlan(raw: unknown, fileName: string): GoalPlan {
  const result = goalPlanFileSchema.safeParse(raw);
  if (!result.success) {
    const reason = result.error.issues[0]?.message ?? '格式不合格';
    throw new GoalPlanFileError(fileName, reason);
  }
  return result.data as GoalPlan;
}

export const GOAL_PLANS_DIR: string = join(__dirname, 'plans');

export function loadGoalPlans(dir: string, logger: { error(msg: string): void }): GoalPlan[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter(f => f.endsWith('.yaml')).sort();
  } catch {
    return [];
  }
  const plans: GoalPlan[] = [];
  const seenIds = new Set<string>();
  for (const fileName of files) {
    try {
      const raw = yaml.load(readFileSync(join(dir, fileName), 'utf8'));
      const plan = parseGoalPlan(raw, fileName);
      if (seenIds.has(plan.id)) {
        logger.error(`方案文件 ${fileName} 不合格：编号 ${plan.id} 重复，跳过`);
        continue;
      }
      seenIds.add(plan.id);
      plans.push(plan);
    } catch (err) {
      if (err instanceof GoalPlanFileError) {
        logger.error(`方案文件 ${err.fileName} 不合格：${err.reason}`);
      } else {
        logger.error(`方案文件 ${fileName} 读取失败：${(err as Error).message}`);
      }
    }
  }
  return plans;
}
```

- [ ] **Step 4: 运行看通过**

```bash
cd backend && npx vitest run src/plugins/goal-plans/plan-file.spec.ts
```

预期：所有用例通过（"加载 GOAL_PLANS_DIR" 和 "practice-codes.lock" 两个用例在 Task 4.1 前也通过——前者 plans/ 为空时 plans=[] 合格，后者因 lockPath 不存在提前 return）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/plugins/goal-plans/plan-file.ts \
        backend/src/plugins/goal-plans/plan-file.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：方案文件 schema 和加载（plan-file.ts）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 3.2: GoalPlanProvider 登记表、GoalPlanCatalog、并入 PLUGIN_PROVIDERS、nest-cli assets

**Files:**
- Create: `backend/src/plugins/goal-plans/goal-plan.texts.ts`
- Create: `backend/src/plugins/goal-plans/goal-plan.catalog.ts`
- Create: `backend/src/plugins/goal-plans/goal-plan.provider.ts`（本任务只含 manifest、isAvailableTo、handleAction、onUninstall；getPage 在 3.3 补充，能力在 3.4 补充）
- Create: `backend/src/plugins/goal-plans/goal-plan.provider.spec.ts`
- Modify: `backend/src/plugins/plugins.module.ts`（GOAL_PLANS provider、GoalPlanCatalog provider、PLUGIN_PROVIDERS 工厂、exports）
- Modify: `backend/nest-cli.json`（compilerOptions.assets 加两项）

**Interfaces:**

Consumes:
- `GoalPlan`, `loadGoalPlans`, `GOAL_PLANS_DIR` ← `plan-file.ts`（Task 3.1）
- `PluginManifest`（新增 `kind?: 'plugin'|'plan'`，`singleLanguage?: Language`）、`PluginProvider`、`PluginAudience`、`PluginUserContext`、`PluginCapability`、`PluginActionRequest`、`CapabilityResult` ← `plugin.types.ts`（Task 2.1/2.2 完成后）
- `PluginInstallationsService.isInstalled(userId: string, pluginId: string): Promise<boolean>` ← `plugin-installations.service.ts`

Produces:
- `export const GOAL_PLANS: symbol`
- `export class GoalPlanCatalog { get(id), all(), usableFor(planId, audience) }`
- `export class GoalPlanProvider implements PluginProvider { readonly plan; readonly manifest; readonly capabilities; isAvailableTo; getPage; handleAction; onUninstall }`
- `plugins.module.ts` exports 追加 `GoalPlanCatalog`

---

- [ ] **Step 1: 写失败测试**

创建 `backend/src/plugins/goal-plans/goal-plan.provider.spec.ts`：

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PluginRegistry } from '../plugin-registry';
import { validatePage, validateChatCard } from '../plugin-output';
import { GoalPlanProvider } from './goal-plan.provider';
import { GoalPlanCatalog } from './goal-plan.catalog';
import type { GoalPlan } from './plan-file';
import type { PluginInstallationsService } from '../plugin-installations.service';
import type { PluginUserContext } from '../plugin.types';

// ─── fixtures ─────────────────────────────────────────────────────────────────

const plan: GoalPlan = {
  id: 'plan-expression-12w',
  language: 'zh',
  name: '表达力 12 周',
  icon: { glyph: '讲', color: '#7C3AED' },
  intro: '12 周每天十几二十分钟，说得清楚、有条理',
  description: '用 12 周、每周约 1–1.5 小时，帮普通上班族从"敢开口"练到"说得清楚、有逻辑、留得住人"。每次练习都对着手机录音或录像，回放时按清单自己检查。例子：在聊天里说"今年想锻炼一下表达能力"。',
  fitFor: ['想在工作汇报、会议发言、日常沟通中说得更清楚的上班族', '每天能拿出 15–30 分钟做练习', '能接受对着手机录音或录像'],
  notFitFor: ['有口吃需要矫正的人：请咨询言语治疗师', '有严重社交焦虑、影响日常生活的人：请先寻求心理健康专业帮助', '以英语表达为主要目标的人：本方案全程用中文练'],
  questions: [
    { text: '你现在表达最头疼的是哪一步？', options: ['A. 一开口就紧张', 'B. 能说但听不懂', 'C. 平淡留不住人'] },
    { text: '有没有系统练过表达？', options: ['A. 没有', 'B. 有过'] },
  ],
  startRule: '问题 1 选 A 从第一阶段开始，选 B 从第二阶段，选 C 从第三阶段。',
  stages: [
    {
      name: '开口与声音', weeks: 3,
      outcome: '连续朗读 3 分钟不卡顿；口头禅次数比第一次少一半以上。',
      practices: [{ code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 3, howTo: '先做腹式呼吸，朗读3分钟并录音，复述大意，回放数口头禅。' }],
      links: [{ label: 'Julian Treasure演讲', url: 'https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen' }],
    },
    {
      name: '结构与逻辑', weeks: 3,
      outcome: '5秒内想好 PREP 结构，1分钟内讲完。',
      practices: [{ code: 's2-prep', title: 'PREP一分钟即兴演讲', minutes: 25, timesPerWeek: 3, howTo: '用PREP写稿录音讲，第2遍不看稿，回放检查结构。' }],
      links: [],
    },
    {
      name: '场景实战', weeks: 3,
      outcome: '不看稿录下5分钟工作汇报，能找到结论、支撑和行动点。',
      practices: [
        { code: 's3-mock', title: '模拟工作汇报并录像', minutes: 25, timesPerWeek: 2, howTo: '选一件事写PREP稿，录像讲2遍，回放记1个改进点。' },
        { code: 's3-real', title: '真实发言后写回顾', minutes: 25, timesPerWeek: 1, howTo: '向真实的人讲2-3分钟，当天写150字回顾。' },
      ],
      links: [],
    },
    {
      name: '感染力与迁移', weeks: 3,
      outcome: '录下3分钟个人故事，结构完整，第一句能引出故事。',
      practices: [
        { code: 's4-dub', title: '配音跟练TED片段', minutes: 30, timesPerWeek: 1, howTo: '找TED片段跟读，模仿节奏停顿语气，录音找最有力量的一句。' },
        { code: 's4-story', title: '讲一个2分钟个人故事', minutes: 25, timesPerWeek: 1, howTo: '选个人经历，讲2遍，回放检查第一句和结尾落点。' },
        { code: 's4-share', title: '进行一次真实分享', minutes: 20, timesPerWeek: 1, howTo: '做一次3-5分钟真实分享，记下对方反应。' },
      ],
      links: [{ label: 'TED合集演讲前必看', url: 'https://www.ted.com/playlists/226/before_public_speaking' }],
    },
  ],
};

function makeCtx(overrides: Partial<PluginUserContext> = {}): PluginUserContext {
  return { userId: 'u1', timezone: 'Asia/Shanghai', language: 'zh', now: new Date('2026-12-22T10:00:00Z'), ...overrides };
}

function makeInstallations(installed = true): PluginInstallationsService {
  return { isInstalled: vi.fn().mockResolvedValue(installed) } as unknown as PluginInstallationsService;
}

// ─── PluginRegistry 接受 GoalPlanProvider ────────────────────────────────────

describe('GoalPlanProvider: PluginRegistry 接受', () => {
  it('new PluginRegistry([provider]) 不报错', () => {
    expect(() => new PluginRegistry([new GoalPlanProvider(plan)])).not.toThrow();
  });
});

// ─── manifest ────────────────────────────────────────────────────────────────

describe('GoalPlanProvider: manifest', () => {
  let provider: GoalPlanProvider;
  beforeEach(() => { provider = new GoalPlanProvider(plan); });

  it('id = plan.id', () => { expect(provider.manifest.id).toBe('plan-expression-12w'); });
  it('kind = "plan"', () => { expect((provider.manifest as any).kind).toBe('plan'); });
  it('singleLanguage = "zh"', () => { expect((provider.manifest as any).singleLanguage).toBe('zh'); });
  it('needsAccount = false', () => { expect(provider.manifest.needsAccount).toBe(false); });
  it('hasDailyCard = false', () => { expect(provider.manifest.hasDailyCard).toBe(false); });

  it('name 两种语言都是方案名', () => {
    expect(provider.manifest.name.zh).toBe('表达力 12 周');
    expect(provider.manifest.name.en).toBe('表达力 12 周');
  });

  it('icon.glyph 两种语言都是方案字', () => {
    expect(provider.manifest.icon.glyph.zh).toBe('讲');
    expect(provider.manifest.icon.glyph.en).toBe('讲');
  });

  it('intro 两种语言都是方案简介', () => {
    expect(provider.manifest.intro.zh).toBe('12 周每天十几二十分钟，说得清楚、有条理');
    expect(provider.manifest.intro.en).toBe('12 周每天十几二十分钟，说得清楚、有条理');
  });

  it('description 含四个阶段名', () => {
    const d = provider.manifest.description.zh;
    expect(d).toContain('开口与声音');
    expect(d).toContain('结构与逻辑');
    expect(d).toContain('场景实战');
    expect(d).toContain('感染力与迁移');
  });

  it('description 含适合谁和不适合谁', () => {
    const d = provider.manifest.description.zh;
    expect(d).toContain('适合谁：');
    expect(d).toContain('不适合谁：');
  });

  it('description 含阶段周数范围', () => {
    const d = provider.manifest.description.zh;
    expect(d).toContain('第 1–3 周 · 开口与声音');
    expect(d).toContain('第 4–6 周 · 结构与逻辑');
    expect(d).toContain('第 7–9 周 · 场景实战');
    expect(d).toContain('第 10–12 周 · 感染力与迁移');
  });

  it('description.zh === description.en（单语言）', () => {
    expect(provider.manifest.description.zh).toBe(provider.manifest.description.en);
  });

  it('dataLocation 固定文字逐字一致（zh）', () => {
    expect(provider.manifest.dataLocation.zh).toBe(
      '方案内容由我们提供并保存；按方案排出来的任务就是你自己的任务，和其他任务一样保存。',
    );
  });

  it('dataLocation.zh === dataLocation.en（单语言）', () => {
    expect(provider.manifest.dataLocation.zh).toBe(provider.manifest.dataLocation.en);
  });

  it('willDo 有 3 条固定文字（zh）', () => {
    expect(provider.manifest.willDo).toHaveLength(3);
    expect(provider.manifest.willDo[0].zh).toBe(
      '你说出对得上的目标时，先问几个问题、给你看按方案排的预览，你同意后再排进日程',
    );
    expect(provider.manifest.willDo[1].zh).toBe(
      '每条任务附上做法和参考链接，并注明来自这份方案',
    );
    expect(provider.manifest.willDo[2].zh).toBe(
      '之后每晚接着按方案排后面几周',
    );
  });

  it('cannotDo 有 2 条固定文字（zh）', () => {
    expect(provider.manifest.cannotDo).toHaveLength(2);
    expect(provider.manifest.cannotDo[0].zh).toBe('你的聊天记录');
    expect(provider.manifest.cannotDo[1].zh).toBe('不经你同意不会建任何任务');
  });
});

// ─── isAvailableTo ───────────────────────────────────────────────────────────

describe('GoalPlanProvider: isAvailableTo', () => {
  it('audience.language === plan.language → true', () => {
    const p = new GoalPlanProvider(plan);
    expect(p.isAvailableTo({ userId: 'u1', language: 'zh' })).toBe(true);
  });

  it('audience.language !== plan.language → false', () => {
    const p = new GoalPlanProvider(plan);
    expect(p.isAvailableTo({ userId: 'u1', language: 'en' })).toBe(false);
  });
});

// ─── onUninstall ─────────────────────────────────────────────────────────────

describe('GoalPlanProvider: onUninstall', () => {
  it('调用后不报错且不调用任何数据库操作', async () => {
    const p = new GoalPlanProvider(plan);
    await expect(p.onUninstall('u1', {} as any)).resolves.toBeUndefined();
  });
});

// ─── handleAction ────────────────────────────────────────────────────────────

describe('GoalPlanProvider: handleAction', () => {
  it('任何动作都返回 {}', async () => {
    const p = new GoalPlanProvider(plan);
    const result = await p.handleAction(makeCtx(), { action: 'unknown' });
    expect(result).toEqual({});
  });
});

// ─── GoalPlanCatalog ─────────────────────────────────────────────────────────

describe('GoalPlanCatalog', () => {
  it('get(id) 返回方案', () => {
    const c = new GoalPlanCatalog([plan], makeInstallations());
    expect(c.get('plan-expression-12w')).toBe(plan);
  });

  it('get(nonexistent) → undefined', () => {
    const c = new GoalPlanCatalog([plan], makeInstallations());
    expect(c.get('no-such-plan')).toBeUndefined();
  });

  it('all() 返回所有方案', () => {
    const c = new GoalPlanCatalog([plan], makeInstallations());
    expect(c.all()).toEqual([plan]);
  });

  it('usableFor: 方案不存在 → null', async () => {
    const c = new GoalPlanCatalog([plan], makeInstallations());
    expect(await c.usableFor('no-such', { userId: 'u1', language: 'zh' })).toBeNull();
  });

  it('usableFor: 语言不符 → null', async () => {
    const c = new GoalPlanCatalog([plan], makeInstallations(true));
    expect(await c.usableFor('plan-expression-12w', { userId: 'u1', language: 'en' })).toBeNull();
  });

  it('usableFor: 未安装 → null', async () => {
    const c = new GoalPlanCatalog([plan], makeInstallations(false));
    expect(await c.usableFor('plan-expression-12w', { userId: 'u1', language: 'zh' })).toBeNull();
  });

  it('usableFor: 已安装且语言符合 → 返回方案', async () => {
    const c = new GoalPlanCatalog([plan], makeInstallations(true));
    expect(await c.usableFor('plan-expression-12w', { userId: 'u1', language: 'zh' })).toBe(plan);
  });
});
```

- [ ] **Step 2: 运行看失败**

```bash
cd backend && npx vitest run src/plugins/goal-plans/goal-plan.provider.spec.ts
```

预期：`Cannot find module './goal-plan.provider'`

- [ ] **Step 3: 最小实现**

**3a.** 创建 `backend/src/plugins/goal-plans/goal-plan.texts.ts`：

```typescript
import type { Language } from '../../i18n/language';
import type { Localized } from '../plugin.types';

export const GOAL_PLAN_TEXTS: Record<Language, {
  dataLocation: string;
  willDo: string[];
  cannotDo: string[];
  viewPlanDescription: string;
}> = {
  zh: {
    dataLocation: '方案内容由我们提供并保存；按方案排出来的任务就是你自己的任务，和其他任务一样保存。',
    willDo: [
      '你说出对得上的目标时，先问几个问题、给你看按方案排的预览，你同意后再排进日程',
      '每条任务附上做法和参考链接，并注明来自这份方案',
      '之后每晚接着按方案排后面几周',
    ],
    cannotDo: [
      '你的聊天记录',
      '不经你同意不会建任何任务',
    ],
    viewPlanDescription:
      '用户说出和这份方案对得上的宽泛目标、要拆解时先调用。有开始前的问题就一个一个问，再按方案给预览：起步阶段、共几周到哪天结束、每周几次每次多久、打算排在哪几天几点、前30天建几条；预览里不用「· 名称 · 时间」的行，也不说排好了。用户同意后才用create_task建带方案的目标、用decompose_task按练习代号建前30天。用户说不用方案就照常拆。',
  },
  en: {
    dataLocation: 'The plan content is provided and stored by us. Tasks scheduled from the plan are your own tasks and are stored like any other task.',
    willDo: [
      'When you name a goal it fits, it asks a few questions and shows a preview first, and only schedules after you agree',
      'Each task comes with how-to steps and reference links, and notes which plan it came from',
      'Every night it keeps scheduling the following weeks from the plan',
    ],
    cannotDo: [
      'Your chat history',
      'It never creates a task without your agreement',
    ],
    viewPlanDescription:
      'Use when the user names a broad goal this plan fits. Ask its start questions, then preview stages, end date, days and times (no "· name · time" lines). Create goal and tasks only after user agrees.',
  },
};

export function formatStageTitle(weekFrom: number, weekTo: number, name: string, language: Language): string {
  if (language === 'zh') {
    return weekFrom === weekTo ? `第 ${weekFrom} 周 · ${name}` : `第 ${weekFrom}–${weekTo} 周 · ${name}`;
  }
  return weekFrom === weekTo ? `Week ${weekFrom} · ${name}` : `Weeks ${weekFrom}–${weekTo} · ${name}`;
}

export function same(text: string): Localized { return { zh: text, en: text }; }
```

**3b.** 创建 `backend/src/plugins/goal-plans/goal-plan.catalog.ts`：

```typescript
import { Injectable, Inject } from '@nestjs/common';
import type { GoalPlan } from './plan-file';
import { PluginInstallationsService } from '../plugin-installations.service';
import type { PluginAudience } from '../plugin.types';

export const GOAL_PLANS = Symbol('GOAL_PLANS');

@Injectable()
export class GoalPlanCatalog {
  private readonly planMap: Map<string, GoalPlan>;

  constructor(
    @Inject(GOAL_PLANS) plans: GoalPlan[],
    private readonly installations: PluginInstallationsService,
  ) {
    this.planMap = new Map(plans.map(p => [p.id, p]));
  }

  get(id: string): GoalPlan | undefined { return this.planMap.get(id); }
  all(): GoalPlan[] { return [...this.planMap.values()]; }

  async usableFor(planId: string, audience: PluginAudience): Promise<GoalPlan | null> {
    const plan = this.get(planId);
    if (!plan || plan.language !== audience.language) return null;
    const installed = await this.installations.isInstalled(audience.userId, planId);
    return installed ? plan : null;
  }
}
```

**3c.** 创建 `backend/src/plugins/goal-plans/goal-plan.provider.ts`（本任务只含 manifest、isAvailableTo、handleAction、onUninstall；getPage 和 view_plan 能力在 3.3、3.4 补充）：

```typescript
import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import type {
  PluginProvider, PluginManifest, PluginCapability, PluginUserContext,
  PluginActionRequest, PluginAudience,
} from '../plugin.types';
import type { GoalPlan, GoalPlanStage } from './plan-file';
import { GOAL_PLAN_TEXTS, formatStageTitle, same } from './goal-plan.texts';

function buildDescription(plan: GoalPlan): string {
  let cumulativeWeeks = 0;
  const stageLines = plan.stages.map(s => {
    const from = cumulativeWeeks + 1;
    const to = cumulativeWeeks + s.weeks;
    cumulativeWeeks = to;
    return `- ${formatStageTitle(from, to, s.name, plan.language)}`;
  }).join('\n');

  if (plan.language === 'zh') {
    return [
      plan.description,
      '',
      '适合谁：',
      plan.fitFor.map(f => `- ${f}`).join('\n'),
      '',
      '不适合谁：',
      plan.notFitFor.map(f => `- ${f}`).join('\n'),
      '',
      '阶段：',
      stageLines,
    ].join('\n');
  }
  return [
    plan.description,
    '',
    'Good for:',
    plan.fitFor.map(f => `- ${f}`).join('\n'),
    '',
    'Not for:',
    plan.notFitFor.map(f => `- ${f}`).join('\n'),
    '',
    'Stages:',
    stageLines,
  ].join('\n');
}

export class GoalPlanProvider implements PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];

  constructor(readonly plan: GoalPlan) {
    const texts = GOAL_PLAN_TEXTS[plan.language];
    const descText = buildDescription(plan);

    this.manifest = {
      id: plan.id,
      kind: 'plan',
      singleLanguage: plan.language,
      needsAccount: false,
      hasDailyCard: false,
      name: same(plan.name),
      icon: { glyph: same(plan.icon.glyph), color: plan.icon.color },
      intro: same(plan.intro),
      description: same(descText),
      dataLocation: same(texts.dataLocation),
      willDo: texts.willDo.map(same),
      cannotDo: texts.cannotDo.map(same),
    };

    this.capabilities = [
      {
        name: 'view_plan',
        description: same(texts.viewPlanDescription),
        changesData: false,
        schema: z.object({}),
        invoke: async (ctx: PluginUserContext): Promise<{ result: Record<string, unknown>; card?: unknown }> => {
          return this._invokeViewPlan(ctx);
        },
      },
    ];
  }

  private _invokeViewPlan(_ctx: PluginUserContext): { result: Record<string, unknown>; card?: unknown } {
    // 在 Task 3.4 实现；此处先返回空占位，让测试在 3.4 步骤前失败
    throw new Error('view_plan not yet implemented');
  }

  isAvailableTo(audience: PluginAudience): boolean {
    return audience.language === this.plan.language;
  }

  async getPage(ctx: PluginUserContext, name: string): Promise<unknown> {
    // 在 Task 3.3 实现；此处先返回 empty 页
    return {
      title: this.plan.name,
      blocks: [{ type: 'empty', title: name === 'home' ? '' : '页面不存在' }],
    };
  }

  async handleAction(_ctx: PluginUserContext, _req: PluginActionRequest): Promise<unknown> {
    return {};
  }

  async onUninstall(_userId: string, _manager: EntityManager): Promise<void> {
    // 什么都不做
  }
}
```

**3d.** 修改 `backend/nest-cli.json`，在 `assets` 数组追加两项：

```json
{
  "$schema": "https://json.schemastore.org/nest-cli",
  "collection": "@nestjs/schematics",
  "sourceRoot": "src",
  "compilerOptions": {
    "deleteOutDir": true,
    "assets": [
      { "include": "legal/seeds/*.html", "watchAssets": true },
      { "include": "plugins/goal-plans/plans/*.yaml", "watchAssets": true },
      { "include": "plugins/goal-plans/plans/practice-codes.lock" }
    ]
  }
}
```

**3e.** 修改 `backend/src/plugins/plugins.module.ts`，在现有内容基础上追加：

在 `import` 区加：
```typescript
import { Logger } from '@nestjs/common';
import { GoalPlanCatalog, GOAL_PLANS } from './goal-plans/goal-plan.catalog';
import { GoalPlanProvider } from './goal-plans/goal-plan.provider';
import { loadGoalPlans, GOAL_PLANS_DIR } from './goal-plans/plan-file';
import type { GoalPlan } from './goal-plans/plan-file';
```

在 `providers` 数组的 `// --- 登记处 ---` 块之前加：
```typescript
// --- 拆解方案 ---
{
  provide: GOAL_PLANS,
  useFactory: (): GoalPlan[] => loadGoalPlans(GOAL_PLANS_DIR, new Logger('GoalPlans')),
},
GoalPlanCatalog,
```

修改 `PLUGIN_PROVIDERS` 工厂：
```typescript
{
  provide: PLUGIN_PROVIDERS,
  useFactory: (
    aiNews: AiNewsProvider,
    feishu: FeishuNotesProvider | null,
    plans: GoalPlan[],
  ): PluginProvider[] => [
    aiNews,
    ...(feishu ? [feishu] : []),
    ...plans.map(p => new GoalPlanProvider(p)),
  ],
  inject: [AiNewsProvider, FeishuNotesProvider, GOAL_PLANS],
},
```

在 `exports` 数组末尾追加 `GoalPlanCatalog`：
```typescript
exports: [PluginRuntime, PluginRegistry, PluginInstallationsService, PluginChatBridge, GoalPlanCatalog],
```

- [ ] **Step 4: 运行看通过**

```bash
cd backend && npx vitest run src/plugins/goal-plans/goal-plan.provider.spec.ts
```

预期：manifest、isAvailableTo、onUninstall、handleAction、GoalPlanCatalog 相关用例全部通过；getPage 和 view_plan 相关用例（Task 3.3 / 3.4 写的）此时还未写，不存在。

- [ ] **Step 5: 提交**

```bash
git add backend/src/plugins/goal-plans/goal-plan.texts.ts \
        backend/src/plugins/goal-plans/goal-plan.catalog.ts \
        backend/src/plugins/goal-plans/goal-plan.provider.ts \
        backend/src/plugins/goal-plans/goal-plan.provider.spec.ts \
        backend/src/plugins/plugins.module.ts \
        backend/nest-cli.json
git commit -m "$(cat <<'EOF'
拆解方案：GoalPlanProvider 登记表、GoalPlanCatalog、并入 PLUGIN_PROVIDERS

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 3.3: 方案的插件页

**Files:**
- Modify: `backend/src/plugins/goal-plans/goal-plan.provider.ts`（实现 `getPage`）
- Modify: `backend/src/plugins/goal-plans/goal-plan.provider.spec.ts`（新增用例）

**Interfaces:**

Consumes:
- `validatePage` ← `plugin-output.ts`
- `formatStageTitle` ← `goal-plan.texts.ts`
- `GoalPlanProvider.getPage` 已声明（Task 3.2）

Produces:
- 实现 `GoalPlanProvider.getPage('home', ctx)` → 合格 `PluginPage`

---

- [ ] **Step 1: 写失败测试**

在 `goal-plan.provider.spec.ts` 末尾追加：

```typescript
// ─── Task 3.3: 插件页 ────────────────────────────────────────────────────────

describe('GoalPlanProvider: getPage', () => {
  let provider: GoalPlanProvider;
  beforeEach(() => { provider = new GoalPlanProvider(plan); });

  it('home 页面通过 validatePage', async () => {
    const page = await provider.getPage(makeCtx(), 'home');
    expect(() => validatePage(page)).not.toThrow();
  });

  it('非 home 页面返回 empty 积木且通过 validatePage', async () => {
    const page = await provider.getPage(makeCtx(), 'other');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('empty');
  });

  it('home 页面第一个 block 是 text（简介）', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    expect(page.blocks[0].type).toBe('text');
    expect(page.blocks[0].text).toBe('12 周每天十几二十分钟，说得清楚、有条理');
  });

  it('home 页面有"怎么开始"section', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const sections: string[] = page.blocks.filter((b: any) => b.type === 'section').map((b: any) => b.title);
    expect(sections).toContain('怎么开始');
  });

  it('home 页面阶段组标题正确（第 1–3 周 · 开口与声音 等）', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const sections: string[] = page.blocks.filter((b: any) => b.type === 'section').map((b: any) => b.title);
    expect(sections).toContain('第 1–3 周 · 开口与声音');
    expect(sections).toContain('第 4–6 周 · 结构与逻辑');
    expect(sections).toContain('第 7–9 周 · 场景实战');
    expect(sections).toContain('第 10–12 周 · 感染力与迁移');
  });

  it('home 页面有"适合谁"和"不适合谁"section', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const sections: string[] = page.blocks.filter((b: any) => b.type === 'section').map((b: any) => b.title);
    expect(sections).toContain('适合谁');
    expect(sections).toContain('不适合谁');
  });

  it('home 页面顺序：简介 → 怎么开始 → 四阶段 → 适合谁 → 不适合谁', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const sectionIndices = page.blocks
      .map((b: any, i: number) => b.type === 'section' ? { title: b.title, i } : null)
      .filter(Boolean) as { title: string; i: number }[];
    const idx = (title: string) => sectionIndices.find(s => s.title === title)?.i ?? -1;
    expect(idx('怎么开始')).toBeLessThan(idx('第 1–3 周 · 开口与声音'));
    expect(idx('第 1–3 周 · 开口与声音')).toBeLessThan(idx('第 4–6 周 · 结构与逻辑'));
    expect(idx('第 4–6 周 · 结构与逻辑')).toBeLessThan(idx('第 7–9 周 · 场景实战'));
    expect(idx('第 7–9 周 · 场景实战')).toBeLessThan(idx('第 10–12 周 · 感染力与迁移'));
    expect(idx('第 10–12 周 · 感染力与迁移')).toBeLessThan(idx('适合谁'));
    expect(idx('适合谁')).toBeLessThan(idx('不适合谁'));
  });

  it('home 页面链接地址都是 https', async () => {
    const page = await provider.getPage(makeCtx(), 'home') as any;
    const json = JSON.stringify(page);
    // 找出所有 url 字段
    const urls = [...json.matchAll(/"url":"([^"]+)"/g)].map(m => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).toMatch(/^https:\/\//);
    }
  });
});
```

- [ ] **Step 2: 运行看失败**

```bash
cd backend && npx vitest run src/plugins/goal-plans/goal-plan.provider.spec.ts
```

预期：getPage 相关用例失败（`home 页面通过 validatePage` 中 `empty` 积木没有 body 而 title 为空字符串可能报错，以及所有检查 section 的断言失败）。

- [ ] **Step 3: 实现 getPage**

在 `goal-plan.provider.ts` 中替换 `getPage` 方法：

```typescript
async getPage(ctx: PluginUserContext, name: string): Promise<unknown> {
  if (name !== 'home') {
    return {
      title: this.plan.name,
      blocks: [{ type: 'empty', title: '页面不存在' }],
    };
  }
  const { plan } = this;
  const lang = plan.language;
  const blocks: unknown[] = [];

  // 1. 简介
  blocks.push({ type: 'text', text: plan.intro });

  // 2. 怎么开始
  blocks.push({ type: 'section', title: lang === 'zh' ? '怎么开始' : 'How to start' });
  blocks.push({ type: 'text', text: plan.description });

  // 3. 各阶段
  let cumulativeWeeks = 0;
  for (const stage of plan.stages) {
    const weekFrom = cumulativeWeeks + 1;
    const weekTo = cumulativeWeeks + stage.weeks;
    cumulativeWeeks = weekTo;

    // 阶段标题 section
    blocks.push({ type: 'section', title: formatStageTitle(weekFrom, weekTo, stage.name, lang) });

    // 练习 card_list
    const practiceBody = (p: GoalPlanStage['practices'][0]) =>
      lang === 'zh'
        ? `每周 ${p.timesPerWeek} 次，每次 ${p.minutes} 分钟\n${p.howTo}`
        : `${p.timesPerWeek}× a week, ${p.minutes} min\n${p.howTo}`;
    blocks.push({
      type: 'card_list',
      items: stage.practices.map(p => ({ title: p.title, body: practiceBody(p) })),
    });

    // 结束标准
    blocks.push({ type: 'text', text: stage.outcome });

    // 参考链接（如果有）
    if (stage.links.length > 0) {
      blocks.push({
        type: 'card_list',
        items: stage.links.map(l => ({ title: l.label, link: { url: l.url } })),
      });
    }
  }

  // 4. 适合谁 / 不适合谁
  blocks.push({ type: 'section', title: lang === 'zh' ? '适合谁' : 'Good for' });
  blocks.push({ type: 'text', text: plan.fitFor.map(f => `• ${f}`).join('\n') });
  blocks.push({ type: 'section', title: lang === 'zh' ? '不适合谁' : 'Not for' });
  blocks.push({ type: 'text', text: plan.notFitFor.map(f => `• ${f}`).join('\n') });

  return { title: plan.name, blocks };
}
```

同时在文件顶部 import 中确认引入 `GoalPlanStage`（已在 Task 3.2 引入）。

- [ ] **Step 4: 运行看通过**

```bash
cd backend && npx vitest run src/plugins/goal-plans/goal-plan.provider.spec.ts
```

预期：所有已有用例 + Task 3.3 新增用例全部通过。

- [ ] **Step 5: 提交**

```bash
git add backend/src/plugins/goal-plans/goal-plan.provider.ts \
        backend/src/plugins/goal-plans/goal-plan.provider.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：方案插件页（getPage）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 3.4: view_plan 能力和阶段卡片

**Files:**
- Modify: `backend/src/plugins/goal-plans/goal-plan.provider.ts`（实现 `_invokeViewPlan`）
- Modify: `backend/src/plugins/goal-plans/goal-plan.provider.spec.ts`（新增用例）

**Interfaces:**

Consumes:
- `validateChatCard` ← `plugin-output.ts`
- `GOAL_PLAN_TEXTS[lang].viewPlanDescription` ← `goal-plan.texts.ts`

Produces:
- `view_plan` 能力调用结果：`{ result: { planId, name, startRule, questions, stages }, card: PluginChatCard }`

---

- [ ] **Step 1: 写失败测试**

在 `goal-plan.provider.spec.ts` 末尾追加：

```typescript
// ─── Task 3.4: view_plan 能力 ─────────────────────────────────────────────────

describe('GoalPlanProvider: view_plan 能力', () => {
  let provider: GoalPlanProvider;
  beforeEach(() => { provider = new GoalPlanProvider(plan); });

  it('能力名为 view_plan，changesData = false，schema = z.object({})', () => {
    const cap = provider.capabilities[0];
    expect(cap.name).toBe('view_plan');
    expect(cap.changesData).toBe(false);
  });

  it('能力说明（zh）含关键短语且不超过 200 字', () => {
    const desc = provider.capabilities[0].description.zh;
    expect(desc).toContain('有开始前的问题就一个一个问');
    expect(desc).toContain('按方案给预览');
    expect(desc).toContain('用户同意后才用');
    expect(desc).toContain('不用「· 名称 · 时间」');
    expect(desc).toContain('照常拆');
    expect(desc.length).toBeLessThanOrEqual(200);
  });

  it('能力说明（en）含关键短语且不超过 200 字', () => {
    const desc = provider.capabilities[0].description.en;
    expect(desc).toContain('Ask its start questions');
    expect(desc).toContain('preview');
    expect(desc).toContain('only after user agrees');
    expect(desc).toContain('· name · time');
    expect(desc.length).toBeLessThanOrEqual(200);
  });

  it('invoke 结果含全部练习代号', async () => {
    const { result } = await provider.capabilities[0].invoke(makeCtx(), {});
    const json = JSON.stringify(result);
    expect(json).toContain('s1-read');
    expect(json).toContain('s2-prep');
    expect(json).toContain('s3-mock');
    expect(json).toContain('s3-real');
    expect(json).toContain('s4-dub');
    expect(json).toContain('s4-story');
    expect(json).toContain('s4-share');
  });

  it('invoke 结果含 planId、name、startRule、questions', async () => {
    const { result } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    expect(result.planId).toBe('plan-expression-12w');
    expect(result.name).toBe('表达力 12 周');
    expect(result.startRule).toBeTruthy();
    expect(result.questions).toHaveLength(2);
    expect(result.questions[0].text).toBeTruthy();
    expect(result.questions[0].options).toHaveLength(3);
  });

  it('invoke 结果 stages 包含 weekFrom/weekTo（从第1阶段数起）', async () => {
    const { result } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    expect(result.stages[0].weekFrom).toBe(1);
    expect(result.stages[0].weekTo).toBe(3);
    expect(result.stages[1].weekFrom).toBe(4);
    expect(result.stages[1].weekTo).toBe(6);
    expect(result.stages[2].weekFrom).toBe(7);
    expect(result.stages[2].weekTo).toBe(9);
    expect(result.stages[3].weekFrom).toBe(10);
    expect(result.stages[3].weekTo).toBe(12);
  });

  it('invoke 结果 stages[0].index = 1', async () => {
    const { result } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    expect(result.stages[0].index).toBe(1);
  });

  it('invoke 附阶段卡片且通过 validateChatCard', async () => {
    const { card } = await provider.capabilities[0].invoke(makeCtx(), {});
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('阶段卡片有 card_list block，每项 title 是阶段标题', async () => {
    const { card } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    const cardList = card.blocks.find((b: any) => b.type === 'card_list');
    expect(cardList).toBeDefined();
    const titles = cardList.items.map((i: any) => i.title);
    expect(titles).toContain('第 1–3 周 · 开口与声音');
    expect(titles).toContain('第 4–6 周 · 结构与逻辑');
    expect(titles).toContain('第 7–9 周 · 场景实战');
    expect(titles).toContain('第 10–12 周 · 感染力与迁移');
  });

  it('阶段卡片每项 body 包含练习标题、次数和时长（zh 格式）', async () => {
    const { card } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    const cardList = card.blocks.find((b: any) => b.type === 'card_list');
    const stage1Item = cardList.items[0];
    expect(stage1Item.body).toContain('朗读3分钟并录音');
    expect(stage1Item.body).toContain('每周 3 次');
    expect(stage1Item.body).toContain('每次 20 分钟');
  });

  it('阶段卡片第 3 阶段（2 项练习）body 含两项练习', async () => {
    const { card } = await provider.capabilities[0].invoke(makeCtx(), {}) as any;
    const cardList = card.blocks.find((b: any) => b.type === 'card_list');
    const stage3Item = cardList.items[2];
    expect(stage3Item.body).toContain('模拟工作汇报并录像');
    expect(stage3Item.body).toContain('真实发言后写回顾');
  });
});
```

- [ ] **Step 2: 运行看失败**

```bash
cd backend && npx vitest run src/plugins/goal-plans/goal-plan.provider.spec.ts
```

预期：view_plan 相关用例失败（`_invokeViewPlan` 仍抛 `Error: view_plan not yet implemented`）。

- [ ] **Step 3: 实现 _invokeViewPlan**

在 `goal-plan.provider.ts` 中替换 `_invokeViewPlan` 方法：

```typescript
private _invokeViewPlan(_ctx: PluginUserContext): { result: Record<string, unknown>; card?: unknown } {
  const { plan } = this;
  const lang = plan.language;

  let cumulativeWeeks = 0;
  const stages = plan.stages.map((s, i) => {
    const weekFrom = cumulativeWeeks + 1;
    const weekTo = cumulativeWeeks + s.weeks;
    cumulativeWeeks = weekTo;
    return {
      index: i + 1,
      name: s.name,
      weeks: s.weeks,
      weekFrom,
      weekTo,
      outcome: s.outcome,
      practices: s.practices.map(p => ({
        code: p.code, title: p.title, minutes: p.minutes,
        timesPerWeek: p.timesPerWeek, howTo: p.howTo,
      })),
      links: s.links.map(l => ({ label: l.label, url: l.url })),
    };
  });

  const result: Record<string, unknown> = {
    planId: plan.id,
    name: plan.name,
    startRule: plan.startRule,
    questions: plan.questions.map(q => ({ text: q.text, options: q.options })),
    stages,
  };

  // 阶段卡片
  const cardItems = stages.map(s => {
    const practiceLines = s.practices.map(p =>
      lang === 'zh'
        ? `${p.title}：每周 ${p.timesPerWeek} 次，每次 ${p.minutes} 分钟`
        : `${p.title}: ${p.timesPerWeek}× a week, ${p.minutes} min`,
    ).join('\n');
    return {
      title: formatStageTitle(s.weekFrom, s.weekTo, s.name, lang),
      body: practiceLines,
    };
  });
  const card = {
    title: plan.name,
    blocks: [{ type: 'card_list', items: cardItems }],
  };

  return { result, card };
}
```

- [ ] **Step 4: 运行看通过**

```bash
cd backend && npx vitest run src/plugins/goal-plans/goal-plan.provider.spec.ts
```

预期：所有用例通过。

- [ ] **Step 5: 提交**

```bash
git add backend/src/plugins/goal-plans/goal-plan.provider.ts \
        backend/src/plugins/goal-plans/goal-plan.provider.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：view_plan 能力和阶段卡片

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 3.5: plan-tasks.ts 纯函数

**Files:**
- Create: `backend/src/plugins/goal-plans/plan-tasks.ts`
- Create: `backend/src/plugins/goal-plans/plan-tasks.spec.ts`

**Interfaces:**

Consumes:
- `GoalPlan`, `GoalPlanStage`, `GoalPlanPractice` ← `plan-file.ts`

Produces:
```ts
export interface PracticeRef { stageIndex: number; stage: GoalPlanStage; practice: GoalPlanPractice }
export function findPractice(plan: GoalPlan, code: string): PracticeRef | null
export interface PracticeTaskFields { title: string; estimatedDurationMin: number; description: string; planPractice: string }
export function practiceTaskFields(plan: GoalPlan, code: string): PracticeTaskFields | null
export type PlanDayPosition = { kind: 'before' } | { kind: 'ended' } | { kind: 'active'; planWeek: number; stageIndex: number; weekStart: string; weekEnd: string }
export function planDayPosition(plan: GoalPlan, startStage: number, startedOn: string, date: string): PlanDayPosition
export function planEndDate(plan: GoalPlan, startStage: number, startedOn: string): string
export function totalPlanWeeks(plan: GoalPlan, startStage: number): number
```

注：`startStage` 从 1 开始（1 = 第一阶段）；`stageIndex` 在 `PracticeRef` 和 `PlanDayPosition` 中均为 0 起始。日期运算只用 `Date.UTC`，与时区无关。

---

- [ ] **Step 1: 写失败测试**

创建 `backend/src/plugins/goal-plans/plan-tasks.spec.ts`：

```typescript
import { describe, it, expect } from 'vitest';
import {
  findPractice, practiceTaskFields, planDayPosition, planEndDate, totalPlanWeeks,
} from './plan-tasks';
import type { GoalPlan } from './plan-file';

// ─── 方案 fixture（与 goal-plan.provider.spec.ts 中一致，直接复制核心字段）────

const plan: GoalPlan = {
  id: 'plan-expression-12w',
  language: 'zh',
  name: '表达力 12 周',
  icon: { glyph: '讲', color: '#7C3AED' },
  intro: '12 周每天十几二十分钟，说得清楚、有条理',
  description: '详细说明',
  fitFor: [],
  notFitFor: [],
  questions: [],
  startRule: '从第一阶段开始',
  stages: [
    {
      name: '开口与声音', weeks: 3, outcome: '朗读不卡顿',
      practices: [{ code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 3,
        howTo: '先做腹式呼吸，朗读3分钟并录音，复述大意，回放数口头禅。' }],
      links: [
        { label: 'Julian Treasure演讲', url: 'https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen' },
        { label: 'Toastmasters演讲恐惧', url: 'https://www.toastmasters.org/resources/public-speaking-tips/how-to-overcome-your-fear-of-public-speaking' },
      ],
    },
    {
      name: '结构与逻辑', weeks: 3, outcome: 'PREP 1分钟内讲完',
      practices: [{ code: 's2-prep', title: 'PREP一分钟即兴演讲', minutes: 25, timesPerWeek: 3,
        howTo: '用PREP写稿录音讲，第2遍不看稿。' }],
      links: [],
    },
    {
      name: '场景实战', weeks: 3, outcome: '不看稿录5分钟汇报',
      practices: [
        { code: 's3-mock', title: '模拟工作汇报并录像', minutes: 25, timesPerWeek: 2, howTo: '选一件事写PREP稿录像。' },
        { code: 's3-real', title: '真实发言后写回顾', minutes: 25, timesPerWeek: 1, howTo: '向真实的人讲，写150字回顾。' },
      ],
      links: [],
    },
    {
      name: '感染力与迁移', weeks: 3, outcome: '录3分钟个人故事',
      practices: [
        { code: 's4-dub', title: '配音跟练TED片段', minutes: 30, timesPerWeek: 1, howTo: 'TED跟读录音。' },
        { code: 's4-story', title: '讲一个2分钟个人故事', minutes: 25, timesPerWeek: 1, howTo: '选经历，录音讲2遍。' },
        { code: 's4-share', title: '进行一次真实分享', minutes: 20, timesPerWeek: 1, howTo: '真实分享后记下反应。' },
      ],
      links: [{ label: 'TED合集', url: 'https://www.ted.com/playlists/226/before_public_speaking' }],
    },
  ],
};

// ─── findPractice ─────────────────────────────────────────────────────────────

describe('findPractice', () => {
  it('找到 s1-read → stageIndex=0, practice.title 正确', () => {
    const ref = findPractice(plan, 's1-read');
    expect(ref).not.toBeNull();
    expect(ref!.stageIndex).toBe(0);
    expect(ref!.practice.title).toBe('朗读3分钟并录音');
  });

  it('找到 s3-mock → stageIndex=2', () => {
    const ref = findPractice(plan, 's3-mock');
    expect(ref!.stageIndex).toBe(2);
  });

  it('找到 s4-share → stageIndex=3', () => {
    expect(findPractice(plan, 's4-share')!.stageIndex).toBe(3);
  });

  it('不存在的代号 → null', () => {
    expect(findPractice(plan, 'nonexistent')).toBeNull();
  });
});

// ─── practiceTaskFields ───────────────────────────────────────────────────────

describe('practiceTaskFields: s1-read', () => {
  const f = () => practiceTaskFields(plan, 's1-read')!;

  it('title = "朗读3分钟并录音"', () => {
    expect(f().title).toBe('朗读3分钟并录音');
  });

  it('estimatedDurationMin = 20', () => {
    expect(f().estimatedDurationMin).toBe(20);
  });

  it('planPractice = "s1-read"', () => {
    expect(f().planPractice).toBe('s1-read');
  });

  it('description 以 howTo 开头', () => {
    expect(f().description).toMatch(/^先做腹式呼吸/);
  });

  it('description 含两条参考链接（label url 格式）', () => {
    const d = f().description;
    expect(d).toContain('Julian Treasure演讲 https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen');
    expect(d).toContain('Toastmasters演讲恐惧 https://www.toastmasters.org/resources/public-speaking-tips/how-to-overcome-your-fear-of-public-speaking');
  });

  it('description 最后一行逐字是"来源：《表达力 12 周》· 开口与声音"', () => {
    const lines = f().description.split('\n');
    expect(lines[lines.length - 1]).toBe('来源：《表达力 12 周》· 开口与声音');
  });
});

describe('practiceTaskFields: s2-prep（无链接）', () => {
  it('description 仅含 howTo 和来源行，中间无链接行', () => {
    const fields = practiceTaskFields(plan, 's2-prep')!;
    const lines = fields.description.split('\n');
    expect(lines).toHaveLength(2); // howTo + 来源行
    expect(lines[0]).toBe('用PREP写稿录音讲，第2遍不看稿。');
    expect(lines[1]).toBe('来源：《表达力 12 周》· 结构与逻辑');
  });
});

describe('practiceTaskFields: 不存在的代号', () => {
  it('返回 null', () => {
    expect(practiceTaskFields(plan, 'nonexistent')).toBeNull();
  });
});

// ─── totalPlanWeeks ───────────────────────────────────────────────────────────

describe('totalPlanWeeks', () => {
  it('startStage=1 → 12 周', () => {
    expect(totalPlanWeeks(plan, 1)).toBe(12);
  });

  it('startStage=2 → 9 周', () => {
    expect(totalPlanWeeks(plan, 2)).toBe(9);
  });

  it('startStage=4 → 3 周', () => {
    expect(totalPlanWeeks(plan, 4)).toBe(3);
  });
});

// ─── planEndDate ─────────────────────────────────────────────────────────────

describe('planEndDate', () => {
  it('startStage=1, startedOn=2026-12-01, 12周 → 2027-02-22', () => {
    expect(planEndDate(plan, 1, '2026-12-01')).toBe('2027-02-22');
  });

  it('startStage=2, startedOn=2026-12-01, 9周 → 2027-02-01', () => {
    expect(planEndDate(plan, 2, '2026-12-01')).toBe('2027-02-01');
  });
});

// ─── planDayPosition ─────────────────────────────────────────────────────────

describe('planDayPosition: startStage=1', () => {
  const start = '2026-12-01';

  it('date < startedOn → before', () => {
    expect(planDayPosition(plan, 1, start, '2026-11-30')).toEqual({ kind: 'before' });
  });

  it('date = startedOn → active, planWeek=1, stageIndex=0', () => {
    const pos = planDayPosition(plan, 1, start, start);
    expect(pos).toMatchObject({ kind: 'active', planWeek: 1, stageIndex: 0 });
  });

  it('第 7 天（week 2 开始）→ planWeek=2, stageIndex=0', () => {
    const pos = planDayPosition(plan, 1, start, '2026-12-08');
    expect(pos).toMatchObject({ kind: 'active', planWeek: 2, stageIndex: 0 });
  });

  it('第 21 天（week 4 第 1 天，第 2 阶段）→ planWeek=4, stageIndex=1', () => {
    // startedOn + 21 days = 2026-12-22（day index 21，planWeek=floor(21/7)+1=4，stage1 is weeks 1-3，stage2 is weeks 4-6）
    const pos = planDayPosition(plan, 1, start, '2026-12-22');
    expect(pos).toMatchObject({ kind: 'active', planWeek: 4, stageIndex: 1 });
  });

  it('排完后第一天（startedOn + 84 days）→ ended', () => {
    // 2026-12-01 + 84 days = 2027-02-23
    expect(planDayPosition(plan, 1, start, '2027-02-23')).toEqual({ kind: 'ended' });
  });

  it('最后一天（startedOn + 83 days）→ active, planWeek=12, stageIndex=3', () => {
    // 2026-12-01 + 83 days = 2027-02-22
    const pos = planDayPosition(plan, 1, start, '2027-02-22');
    expect(pos).toMatchObject({ kind: 'active', planWeek: 12, stageIndex: 3 });
  });

  it('weekStart 和 weekEnd 正确（week 1）', () => {
    const pos = planDayPosition(plan, 1, start, start) as Extract<ReturnType<typeof planDayPosition>, { kind: 'active' }>;
    expect(pos.weekStart).toBe('2026-12-01');
    expect(pos.weekEnd).toBe('2026-12-07');
  });

  it('weekStart 和 weekEnd 正确（week 2）', () => {
    const pos = planDayPosition(plan, 1, start, '2026-12-08') as any;
    expect(pos.weekStart).toBe('2026-12-08');
    expect(pos.weekEnd).toBe('2026-12-14');
  });
});

describe('planDayPosition: startStage=2（起步阶段 2 时第一周是第二阶段）', () => {
  const start = '2026-12-01';

  it('date = startedOn → active, planWeek=1, stageIndex=1', () => {
    const pos = planDayPosition(plan, 2, start, start);
    expect(pos).toMatchObject({ kind: 'active', planWeek: 1, stageIndex: 1 });
  });

  it('排完后（startedOn + 63 days，共 9 周）→ ended', () => {
    // 2026-12-01 + 63 days = 2027-02-02
    expect(planDayPosition(plan, 2, start, '2027-02-02')).toEqual({ kind: 'ended' });
  });

  it('最后一天（startedOn + 62 days）→ active, planWeek=9, stageIndex=3', () => {
    const pos = planDayPosition(plan, 2, start, '2027-02-01');
    expect(pos).toMatchObject({ kind: 'active', planWeek: 9, stageIndex: 3 });
  });
});
```

- [ ] **Step 2: 运行看失败**

```bash
cd backend && npx vitest run src/plugins/goal-plans/plan-tasks.spec.ts
```

预期：`Cannot find module './plan-tasks'`

- [ ] **Step 3: 实现 plan-tasks.ts**

创建 `backend/src/plugins/goal-plans/plan-tasks.ts`：

```typescript
import type { GoalPlan, GoalPlanStage, GoalPlanPractice } from './plan-file';

export interface PracticeRef {
  stageIndex: number; // 0-based
  stage: GoalPlanStage;
  practice: GoalPlanPractice;
}

export function findPractice(plan: GoalPlan, code: string): PracticeRef | null {
  for (let i = 0; i < plan.stages.length; i++) {
    const stage = plan.stages[i];
    for (const practice of stage.practices) {
      if (practice.code === code) return { stageIndex: i, stage, practice };
    }
  }
  return null;
}

export interface PracticeTaskFields {
  title: string;
  estimatedDurationMin: number;
  description: string;
  planPractice: string;
}

export function practiceTaskFields(plan: GoalPlan, code: string): PracticeTaskFields | null {
  const ref = findPractice(plan, code);
  if (!ref) return null;
  const { stage, practice } = ref;

  const sourceRow =
    plan.language === 'zh'
      ? `来源：《${plan.name}》· ${stage.name}`
      : `Source: ${plan.name} · ${stage.name}`;

  let description: string;
  if (stage.links.length > 0) {
    const linkLines = stage.links.map(l => `${l.label} ${l.url}`).join('\n');
    description = `${practice.howTo}\n${linkLines}\n${sourceRow}`;
  } else {
    description = `${practice.howTo}\n${sourceRow}`;
  }

  return {
    title: practice.title,
    estimatedDurationMin: practice.minutes,
    description,
    planPractice: practice.code,
  };
}

export type PlanDayPosition =
  | { kind: 'before' }
  | { kind: 'ended' }
  | { kind: 'active'; planWeek: number; stageIndex: number; weekStart: string; weekEnd: string };

/** YYYY-MM-DD → UTC 午夜的毫秒数 */
function toMs(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** UTC 毫秒 → YYYY-MM-DD */
function toDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function totalPlanWeeks(plan: GoalPlan, startStage: number): number {
  return plan.stages.slice(startStage - 1).reduce((s, st) => s + st.weeks, 0);
}

export function planEndDate(plan: GoalPlan, startStage: number, startedOn: string): string {
  const totalWeeks = totalPlanWeeks(plan, startStage);
  const startMs = toMs(startedOn);
  const endMs = startMs + totalWeeks * 7 * 24 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000;
  return toDate(endMs);
}

export function planDayPosition(
  plan: GoalPlan, startStage: number, startedOn: string, date: string,
): PlanDayPosition {
  const startMs = toMs(startedOn);
  const dateMs = toMs(date);

  if (dateMs < startMs) return { kind: 'before' };

  const diffDays = Math.round((dateMs - startMs) / (24 * 60 * 60 * 1000));
  const planWeek = Math.floor(diffDays / 7) + 1;
  const totalWeeks = totalPlanWeeks(plan, startStage);

  if (planWeek > totalWeeks) return { kind: 'ended' };

  // 找出当前方案周属于哪个阶段（只计算从 startStage 起的阶段）
  let cumulativeWeeks = 0;
  for (let i = startStage - 1; i < plan.stages.length; i++) {
    cumulativeWeeks += plan.stages[i].weeks;
    if (planWeek <= cumulativeWeeks) {
      const weekStartMs = startMs + (planWeek - 1) * 7 * 24 * 60 * 60 * 1000;
      const weekEndMs = startMs + planWeek * 7 * 24 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000;
      return {
        kind: 'active',
        planWeek,
        stageIndex: i,
        weekStart: toDate(weekStartMs),
        weekEnd: toDate(weekEndMs),
      };
    }
  }

  return { kind: 'ended' };
}
```

- [ ] **Step 4: 运行看通过**

```bash
cd backend && npx vitest run src/plugins/goal-plans/plan-tasks.spec.ts
```

预期：所有用例通过。

- [ ] **Step 5: 提交**

```bash
git add backend/src/plugins/goal-plans/plan-tasks.ts \
        backend/src/plugins/goal-plans/plan-tasks.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：纯函数 plan-tasks.ts（findPractice、practiceTaskFields、planDayPosition、planEndDate、totalPlanWeeks）

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 4.1: 把 plans/expression-12w.md 转成 YAML 数据文件，加 practice-codes.lock

**Files:**
- Create: `backend/src/plugins/goal-plans/plans/plan-expression-12w.yaml`
- Create: `backend/src/plugins/goal-plans/plans/practice-codes.lock`

**Interfaces:**

Consumes:
- `goalPlanFileSchema` ← `plan-file.ts`（用于 3.1 中"加载全部方案文件"用例验证）

Produces:
- 合格 YAML，`loadGoalPlans(GOAL_PLANS_DIR)` 加载后返回 1 个方案
- lock 文件，每行 `plan-expression-12w <code>`，共 7 行

---

- [ ] **Step 1: 验证用例（已在 Task 3.1 写好）**

无需新写测试；运行后会失败：

```bash
cd backend && npx vitest run src/plugins/goal-plans/plan-file.spec.ts
```

预期："加载 GOAL_PLANS_DIR 下全部方案文件，都合格" 通过（0 个方案也合格）；"practice-codes.lock" 用例因文件不存在提前 return，也通过。待本任务文件创建完毕后，重新运行测试会验证内容正确性。

- [ ] **Step 2: 创建 YAML 文件**

创建 `backend/src/plugins/goal-plans/plans/plan-expression-12w.yaml`，内容与 `plans/expression-12w.md` 逐字对应：

```yaml
id: plan-expression-12w
language: zh
name: 表达力 12 周
icon:
  glyph: 讲
  color: "#7C3AED"
intro: 12 周每天十几二十分钟，说得清楚、有条理
description: >-
  用 12 周、每周约 1–1.5 小时，帮普通上班族从"敢开口"练到"说得清楚、有逻辑、留得住人"。每次练习都对着手机录音或录像，回放时按清单自己检查。例子：在聊天里说"今年想锻炼一下表达能力"。
fitFor:
  - 想在工作汇报、会议发言、日常沟通中说得更清楚的上班族
  - 每天能拿出 15–30 分钟做练习
  - 能接受对着手机录音或录像
notFitFor:
  - 有口吃需要矫正的人：请咨询言语治疗师
  - 有严重社交焦虑、影响日常生活的人：请先寻求心理健康专业帮助
  - 以英语表达为主要目标的人：本方案全程用中文练
questions:
  - text: 你现在表达最头疼的是哪一步？
    options:
      - A. 一开口就紧张、脑子空白，或者怕说错不敢开口
      - B. 能说，但别人常听不懂，或说我讲得乱
      - C. 能说清楚，但平淡，留不住人
  - text: 你有没有系统练过表达？（演讲培训、辩论队、主持等）
    options:
      - A. 没有
      - B. 有过
startRule: >-
  问题 1 选 A 从第一阶段开始，选 B 从第二阶段，选 C 从第三阶段。问题 2 选"有过"时再往后推一个阶段，最多推到第四阶段；但问题 1 选 A 的人不推，仍从第一阶段开始——有过经验不代表紧张已经解决。
stages:
  - name: 开口与声音
    weeks: 3
    outcome: 连续朗读 3 分钟不卡顿；录音里的口头禅次数比第一次少一半以上。
    practices:
      - code: s1-read
        title: 朗读3分钟并录音
        minutes: 20
        timesPerWeek: 3
        howTo: >-
          先做 3 分钟腹式呼吸（吸气 4 秒、停 2 秒、呼气 6 秒）。随便找一篇文章朗读 3 分钟并录音，不看原文用 1 分钟复述大意。回放时数"这个、那个、就是"等口头禅出现几次，记进备忘录，和上次比。
    links:
      - label: Julian Treasure《如何让人愿意听你说话》（TED，英文，可开中文字幕）
        url: https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen
      - label: Toastmasters《如何克服演讲恐惧》（英文）
        url: https://www.toastmasters.org/resources/public-speaking-tips/how-to-overcome-your-fear-of-public-speaking
  - name: 结构与逻辑
    weeks: 3
    outcome: 拿到任意话题，5 秒内想好 PREP 结构，1 分钟内讲完；回放能听出完整的"观点—原因—例子—重申"，没有绕回去重复。
    practices:
      - code: s2-prep
        title: PREP一分钟即兴演讲
        minutes: 25
        timesPerWeek: 3
        howTo: >-
          选一个话题，用 PREP（观点、原因、例子、重申）写 100 字左右的稿，录音讲 1 分钟，第 2 遍不看稿。再随便想一个题目，不准备直接用 PREP 讲 1 分钟。回放检查：观点清不清楚，有没有绕回去重复。
    links:
      - label: Toastmasters《如何写一篇演讲稿》（英文）
        url: https://www.toastmasters.org/resources/public-speaking-tips/how-to-write-and-deliver-a-speech
      - label: Chris Anderson《TED 演讲的秘诀》（TED，英文，可开中文字幕）
        url: https://www.ted.com/talks/chris_anderson_ted_s_secret_to_great_public_speaking
  - name: 场景实战
    weeks: 3
    outcome: 不看稿录下 5 分钟的工作汇报，回放能找到开头的结论、中间的支撑细节和结尾的行动点。（有人帮忙时，对方能转述你的结论，可作为额外检查。）
    practices:
      - code: s3-mock
        title: 模拟工作汇报并录像
        minutes: 25
        timesPerWeek: 2
        howTo: >-
          选本周一件要向人讲清楚的事（进度、方案、建议），写 150 字以内的 PREP 稿，要有具体数字或细节。对镜子或手机录像讲 2 分钟，再不看稿讲一遍。回放看眼神、手势、小动作和节奏，记下 1 个改进点。
      - code: s3-real
        title: 真实发言后写回顾
        minutes: 25
        timesPerWeek: 1
        howTo: >-
          本周找一次机会，向真实的人（家人、朋友、同事）讲 2–3 分钟。当天写 150 字回顾：讲了什么、对方什么反应、下次改哪里。
    links:
      - label: Nancy Duarte《好演讲的秘密结构》（TEDxEast 2011，英文，可开中文字幕；讲怎么围绕一个行动号召组织内容，适合汇报和说服）
        url: https://www.ted.com/talks/nancy_duarte_the_secret_structure_of_great_talks
  - name: 感染力与迁移
    weeks: 3
    outcome: 录下 3 分钟个人故事，结构完整（场景、转折、感悟）；回放时第一句能引出故事，结尾有落点。（有听众时，对方追问或说印象深刻，可作为额外检查。）
    practices:
      - code: s4-dub
        title: 配音跟练TED片段
        minutes: 30
        timesPerWeek: 1
        howTo: >-
          在 TED 找一段 3–5 分钟的演讲，先看一遍，再关掉声音自己跟读，可以用中文逐句替换原文，目标是模仿节奏、停顿和语气。录音回放，找出最有力量的那一句。再把最近一件小事写成 150 字的小故事朗读录音。
      - code: s4-story
        title: 讲一个2分钟个人故事
        minutes: 25
        timesPerWeek: 1
        howTo: >-
          选一段个人经历（第一次独立做成的事、搞砸过的项目），准备 2 分钟：开头交代场景，中间有转折，结尾有感悟。录音讲 2 遍，回放检查第一句能不能让人想听下去，结尾有没有落点。
      - code: s4-share
        title: 进行一次真实分享
        minutes: 20
        timesPerWeek: 1
        howTo: >-
          本周在团队、家里或社群里做一次 3–5 分钟的真实分享（一件事、一个观点或一段经历）。结束后记下：对方有没有追问，有没有说印象深刻。
    links:
      - label: TED 合集《演讲前必看》（英文）
        url: https://www.ted.com/playlists/226/before_public_speaking
      - label: Andrew Stanton《好故事的线索》（TED2012，英文，可开中文字幕；皮克斯编剧讲故事怎么抓人。页面标注含粗俗用语，开头有一段粗俗笑话）
        url: https://www.ted.com/talks/andrew_stanton_the_clues_to_a_great_story
```

- [ ] **Step 3: 创建 practice-codes.lock**

创建 `backend/src/plugins/goal-plans/plans/practice-codes.lock`，每行一个代号：

```
plan-expression-12w s1-read
plan-expression-12w s2-prep
plan-expression-12w s3-mock
plan-expression-12w s3-real
plan-expression-12w s4-dub
plan-expression-12w s4-story
plan-expression-12w s4-share
```

- [ ] **Step 4: 运行验证**

```bash
cd backend && npx vitest run src/plugins/goal-plans/plan-file.spec.ts
```

预期：
- "加载 GOAL_PLANS_DIR 下全部方案文件，都合格"：加载到 1 个方案，`logger.error` 未被调用 ✓
- "对照 practice-codes.lock，锁里的每个代号在对应方案里都还在"：7 条全部找到 ✓

- [ ] **Step 5: 提交**

```bash
git add backend/src/plugins/goal-plans/plans/plan-expression-12w.yaml \
        backend/src/plugins/goal-plans/plans/practice-codes.lock
git commit -m "$(cat <<'EOF'
拆解方案：《表达力 12 周》数据文件和练习代号锁

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 5.1: `create_task` 带方案参数（校验安装、起步阶段、唯一性）

**Files:**
- Create: `backend/src/chat/llm.service.goal-plan.spec.ts` — 新建测试文件（本任务和 5.2 共用）
- Modify: `backend/src/i18n/messages.ts` 行 152（`satisfies` 前）— 新增 7 个 `plan.error.*` 消息键
- Modify: `backend/src/tasks/tasks.service.ts` 行 254（`getMonthTasks` 末尾之后）— 新增 `findActiveGoalWithPlan`
- Modify: `backend/src/chat/llm.service.ts` 行 101–113（构造函数）— 注入 `GoalPlanCatalog`
- Modify: `backend/src/chat/llm.service.ts` 行 163–196（`createTaskTool`）— 加入方案校验逻辑

**Interfaces:**
- Consumes（前序任务产出）：
  - `GoalPlanCatalog`（`backend/src/plugins/goal-plans/goal-plan.catalog.ts`，Task 3.2），`usableFor(planId: string, audience: PluginAudience): Promise<GoalPlan | null>`
  - `audienceOf(user: { id: string; language: Language }): PluginAudience`（`backend/src/plugins/plugin.types.ts`，Task 2.1）
  - `planEndDate(plan: GoalPlan, startStage: number, startedOn: string): string`（`backend/src/plugins/goal-plans/plan-tasks.ts`，Task 3.5）
  - `GoalPlan`（`backend/src/plugins/goal-plans/plan-file.ts`，Task 3.1）
  - `todayCN(tz?: string): string`（`backend/src/common/date.util.ts`，已存在）
  - `Task` entity 新增字段 `planId`、`planStartStage`、`planStartedOn`（Task 1.1）
- Produces：
  - `TasksService.findActiveGoalWithPlan(userId: string, planId: string): Promise<Task | null>`
  - `create_task` schema 新字段：`plan_id?: string`、`plan_start_stage?: number`
  - 消息键：`plan.error.dayTask`、`plan.error.notInstalled`、`plan.error.badStage`、`plan.error.alreadyInUse`（`plan.error.tooManySubTasks`、`plan.error.practiceMissing`、`plan.error.practiceUnknown` 一并加入，供 Task 5.2 用）

---

- [ ] **Step 1：写失败测试（新建 `backend/src/chat/llm.service.goal-plan.spec.ts`）**

```ts
// backend/src/chat/llm.service.goal-plan.spec.ts
import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { GoalPlanCatalog } from '../plugins/goal-plans/goal-plan.catalog';
import { planEndDate, practiceTaskFields } from '../plugins/goal-plans/plan-tasks';
import { fakeCredit, fakeSearch } from './testing/search-stubs';

// ── 测试用方案（4 阶段各 3 周 = 12 周，从起步阶段数） ─────────────────────────
const mockPlan = {
  id: 'plan-expression-12w',
  language: 'zh' as const,
  name: '表达力 12 周',
  icon: { glyph: '表', color: '#FF6B35' },
  intro: '12 周练出清晰表达',
  description: '全面提升表达能力',
  fitFor: ['想提升演讲'],
  notFitFor: ['完全不会说话'],
  questions: [],
  startRule: '从第一阶段开始',
  stages: [
    {
      name: '开口与声音',
      weeks: 3,
      outcome: '能大声朗读',
      practices: [
        { code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 5, howTo: '找段文章大声朗读并录音回听。' },
      ],
      links: [{ label: '参考', url: 'https://example.com' }],
    },
    {
      name: '结构与逻辑',
      weeks: 3,
      outcome: '能结构化表达',
      practices: [{ code: 's2-struct', title: '结构化练习', minutes: 30, timesPerWeek: 3, howTo: '用三点式表达。' }],
      links: [],
    },
    {
      name: '即兴发挥',
      weeks: 3,
      outcome: '能即兴表达',
      practices: [{ code: 's3-improv', title: '即兴练习', minutes: 25, timesPerWeek: 3, howTo: '随机话题即兴表达。' }],
      links: [],
    },
    {
      name: '综合强化',
      weeks: 3,
      outcome: '综合能力提升',
      practices: [{ code: 's4-combo', title: '综合练习', minutes: 40, timesPerWeek: 2, howTo: '综合运用各技巧。' }],
      links: [],
    },
  ],
};

const baseUser = {
  id: 'u1',
  timezone: 'Asia/Shanghai',
  language: 'zh' as const,
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
  userPromptHabit: null,
} as never;

// ── Task 5.1：create_task 带方案校验 ─────────────────────────────────────────

describe('create_task with plan_id: 方案校验', () => {
  let service: LlmService;
  let tasks: {
    createTask: ReturnType<typeof vi.fn>;
    findActiveGoalWithPlan: ReturnType<typeof vi.fn>;
    getMonthTasks: ReturnType<typeof vi.fn>;
    getTaskById: ReturnType<typeof vi.fn>;
  };
  let catalog: { usableFor: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    catalog = { usableFor: vi.fn() };
    tasks = {
      createTask: vi.fn(async (d: Record<string, unknown>) => ({ id: 'new-1', ...d })),
      findActiveGoalWithPlan: vi.fn(async () => null),
      getMonthTasks: vi.fn(async () => []),
      getTaskById: vi.fn(async () => null),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string, d?: unknown) =>
              ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'k' } as Record<string, unknown>)[k] ?? d,
          },
        },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
        { provide: GoalPlanCatalog, useValue: catalog },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  async function callCreate(args: Record<string, unknown>): Promise<{ error?: string; done?: boolean; id?: string }> {
    const tools = service.buildTools(baseUser, undefined, 'zh');
    const tool = tools.find((t) => t.name === 'create_task')!;
    return JSON.parse(await (tool as any).invoke(args));
  }

  it('日级任务带 plan_id 被拒，不建任务', async () => {
    const result = await callCreate({
      level: 4,
      title: '练表达',
      period_start: '2026-12-23',
      period_end: '2026-12-23',
      plan_id: 'plan-expression-12w',
    });
    expect(result.error).toBeDefined();
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('方案未安装被拒，不建任务', async () => {
    catalog.usableFor.mockResolvedValue(null);
    const result = await callCreate({
      level: 1,
      title: '练表达',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      plan_id: 'plan-expression-12w',
    });
    expect(result.error).toBeDefined();
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('起步阶段超出范围（stage=5，方案共 4 阶段）被拒，不建任务', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    const result = await callCreate({
      level: 1,
      title: '练表达',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      plan_id: 'plan-expression-12w',
      plan_start_stage: 5,
    });
    expect(result.error).toBeDefined();
    expect(result.error).toContain('4');
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('同一方案已有未完成目标被拒，报错含方案名', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.findActiveGoalWithPlan.mockResolvedValue({ id: 'existing-1', title: '去年的表达目标' });
    const result = await callCreate({
      level: 1,
      title: '今年练表达',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      plan_id: 'plan-expression-12w',
    });
    expect(result.error).toContain('表达力 12 周');
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('成功建目标：planId/planStartStage/planStartedOn 正确，periodEnd 由 planEndDate 计算', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    // 固定系统时钟，确保 todayCN 返回确定值
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T10:00:00+08:00'));

    const result = await callCreate({
      level: 1,
      title: '练表达',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      plan_id: 'plan-expression-12w',
      plan_start_stage: 1,
    });

    vi.useRealTimers();

    expect(result.done).toBe(true);
    expect(tasks.createTask).toHaveBeenCalledOnce();

    const arg = tasks.createTask.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.planId).toBe('plan-expression-12w');
    expect(arg.planStartStage).toBe(1);
    expect(arg.planStartedOn).toBe('2026-12-23');
    expect(arg.periodStart).toBe('2026-12-23');   // 覆盖为 planStartedOn
    expect(arg.periodEnd).toBe(planEndDate(mockPlan as never, 1, '2026-12-23'));
  });
});
```

- [ ] **Step 2：运行看失败**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/chat/llm.service.goal-plan.spec.ts
```

预期失败（实现 `plan_id` 校验前）：
```
AssertionError: expected undefined to be defined
 - Expected: defined
 - Received: undefined
```

每个校验用例均报此错，原因是 `createTaskTool` 没有 `plan_id` 判断分支，工具直接建任务并返回 `{ done: true }`，`result.error` 为 `undefined`。

- [ ] **Step 3：最小实现**

**Step 3a — 在 `messages.ts` 中追加 7 个消息键（行 152 `satisfies` 前的最后一条 `'plugin.feishuNotes.moreInPlugin'` 之后）：**

```ts
// backend/src/i18n/messages.ts — 在 'plugin.feishuNotes.moreInPlugin' 条目之后、`} as const satisfies` 之前插入
  'plan.error.dayTask': {
    zh: '日级任务不能记方案，只有年、月、周目标才可以带方案参数',
    en: 'Day-level tasks cannot carry a plan. Only year, month or week goals can include a plan.',
  },
  'plan.error.notInstalled': {
    zh: '方案"{name}"还没有安装，或对你不可用',
    en: 'The plan "{name}" is not installed or not available to you.',
  },
  'plan.error.badStage': {
    zh: '起步阶段超出范围，这份方案共 {max} 个阶段',
    en: 'Start stage is out of range; this plan has {max} stage(s).',
  },
  'plan.error.alreadyInUse': {
    zh: '已经有一个未完成的目标在用《{name}》，同一份方案同时只能用在一个目标上',
    en: 'There is already an active goal using "{name}". A plan can only be on one active goal at a time.',
  },
  'plan.error.tooManySubTasks': {
    zh: '子任务不能超过 30 条',
    en: 'Sub-tasks cannot exceed 30.',
  },
  'plan.error.practiceMissing': {
    zh: '这个目标记着方案，每条子任务都必须指明练习代号（plan_practice）',
    en: 'This goal has a plan. Every sub-task must include a practice code (plan_practice).',
  },
  'plan.error.practiceUnknown': {
    zh: '练习代号"{code}"在方案里不存在',
    en: 'Practice code "{code}" does not exist in the plan.',
  },
```

**Step 3b — 在 `tasks.service.ts` 中追加 `findActiveGoalWithPlan`（行 253 `getMonthTasks` 之后、末尾 `}` 之前）：**

```ts
// backend/src/tasks/tasks.service.ts — 在 getMonthTasks 之后追加
  async findActiveGoalWithPlan(userId: string, planId: string): Promise<Task | null> {
    return this.taskRepo.findOne({
      where: { userId, planId, status: 1 },
    });
  }
```

**Step 3c — 在 `llm.service.ts` 中注入 `GoalPlanCatalog` 并更新 `create_task` 工具（以下两处改动）：**

在文件头部现有 import 块末尾（行 31 `import { t }` 之后）追加：

```ts
// backend/src/chat/llm.service.ts — 新增 import
import { GoalPlanCatalog } from '../plugins/goal-plans/goal-plan.catalog';
import { audienceOf } from '../plugins/plugin.types';
import { planEndDate } from '../plugins/goal-plans/plan-tasks';
import { todayCN } from '../common/date.util';
```

构造函数（行 101–113）改为：

```ts
  constructor(
    private readonly configService: ConfigService,
    private readonly tasksService: TasksService,
    private readonly usersService: UsersService,
    private readonly searchService: SearchService,
    private readonly creditService: CreditService,
    @Optional() private readonly pluginBridge?: PluginChatBridge,
    @Optional() private readonly goalPlanCatalog?: GoalPlanCatalog,
  ) {
    this.llm = createChatModel(this.configService);
  }
```

`createTaskTool` handler（行 164–179）整段替换为：

```ts
      async ({ level, title, period_start, period_end, parent_id, start_time, end_time, estimated_duration_min, description, plan_id, plan_start_stage }) => {
        // 方案相关校验
        if (plan_id !== undefined) {
          if (level === 4) {
            return JSON.stringify({ error: t('plan.error.dayTask', {}, language) });
          }
          if (!this.goalPlanCatalog) {
            return JSON.stringify({ error: t('plan.error.notInstalled', { name: plan_id }, language) });
          }
          const plan = await this.goalPlanCatalog.usableFor(plan_id, audienceOf(user));
          if (!plan) {
            return JSON.stringify({ error: t('plan.error.notInstalled', { name: plan_id }, language) });
          }
          const stage = plan_start_stage ?? 1;
          if (stage < 1 || stage > plan.stages.length) {
            return JSON.stringify({ error: t('plan.error.badStage', { max: String(plan.stages.length) }, language) });
          }
          const existing = await this.tasksService.findActiveGoalWithPlan(userId, plan_id);
          if (existing) {
            return JSON.stringify({ error: t('plan.error.alreadyInUse', { name: plan.name }, language) });
          }
          const planStartedOn = todayCN(user.timezone);
          const periodEnd = planEndDate(plan, stage, planStartedOn);
          const task = await this.tasksService.createTask({
            userId,
            level,
            title,
            periodStart: planStartedOn,
            periodEnd,
            parentId: parent_id || null,
            startTime: start_time || null,
            endTime: end_time || null,
            estimatedDurationMin: estimated_duration_min || null,
            description: description || null,
            source: 1,
            status: 1,
            planId: plan_id,
            planStartStage: stage,
            planStartedOn,
          }, change);
          return JSON.stringify({ done: true, id: task.id, title: task.title });
        }
        // 普通建任务（无方案）
        const task = await this.tasksService.createTask({
          userId,
          level,
          title,
          periodStart: period_start,
          periodEnd: period_end,
          parentId: parent_id || null,
          startTime: start_time || null,
          endTime: end_time || null,
          estimatedDurationMin: estimated_duration_min || null,
          description: description || null,
          source: 1,
          status: 1,
        }, change);
        return JSON.stringify({ done: true, id: task.id, title: task.title });
      },
```

`createTaskTool` schema（行 184–196）追加两个可选字段（在现有字段之后、`}),` 之前）：

```ts
          plan_id: z.string().optional().describe('方案编号，年/月/周目标可带；日级任务禁止传'),
          plan_start_stage: z.number().int().optional().describe('起步阶段，从 1 开始，默认 1'),
```

- [ ] **Step 4：运行看通过**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/chat/llm.service.goal-plan.spec.ts --reporter=verbose
```

预期：`create_task with plan_id` 下 5 个用例全部 ✓。

- [ ] **Step 5：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/i18n/messages.ts \
        backend/src/tasks/tasks.service.ts \
        backend/src/chat/llm.service.ts \
        backend/src/chat/llm.service.goal-plan.spec.ts
git commit -m "$(cat <<'COMMITMSG'
拆解方案：create_task 带方案参数（校验安装、起步阶段、唯一性）

- messages.ts：7 个 plan.error.* 中英文消息键
- TasksService.findActiveGoalWithPlan：查同用户同方案未完成目标
- LlmService 注入 GoalPlanCatalog（@Optional）
- create_task schema 新增 plan_id/plan_start_stage
- 日级任务带方案 → 报错；未安装/不可用 → 报错；起步阶段越界 → 报错
- 同一方案已有未完成目标 → 报错；成功时 planId/planStartStage/planStartedOn/periodEnd 写入

Co-Authored-By: Claude <noreply@anthropic.com>
COMMITMSG
)"
```

---

### Task 5.2: `decompose_task` 按练习代号填子任务

**Files:**
- Modify: `backend/src/chat/llm.service.goal-plan.spec.ts` — 追加 Task 5.2 测试用例
- Modify: `backend/src/chat/llm.service.ts` 行 246–285（`decomposeTaskTool`）— 加入方案子任务逻辑

**Interfaces:**
- Consumes（前序任务产出）：
  - `GoalPlanCatalog.usableFor`（同 Task 5.1）
  - `practiceTaskFields(plan: GoalPlan, code: string): PracticeTaskFields | null`（`plan-tasks.ts`，Task 3.5）
  - `PracticeTaskFields { title: string; estimatedDurationMin: number; description: string; planPractice: string }`
  - `audienceOf`（同 Task 5.1）
  - `Task` entity 新增字段 `planPractice`（Task 1.1）
- Produces：
  - `decompose_task` sub_tasks schema 新字段 `plan_practice?: string`
  - 30 条硬上限立即生效（schema describe 文字已有，现在是硬校验）
  - 消息键 `plan.error.tooManySubTasks`、`plan.error.practiceMissing`、`plan.error.practiceUnknown`（Task 5.1 已加入 messages.ts，本任务引用）

---

- [ ] **Step 1：写失败测试（追加到 `llm.service.goal-plan.spec.ts`）**

在 Task 5.1 的 `describe` 块之后追加：

```ts
// ── Task 5.2：decompose_task 按练习代号填子任务 ───────────────────────────────

describe('decompose_task with plan: 练习代号校验与字段覆盖', () => {
  let service: LlmService;
  let tasks: {
    createTask: ReturnType<typeof vi.fn>;
    findActiveGoalWithPlan: ReturnType<typeof vi.fn>;
    getMonthTasks: ReturnType<typeof vi.fn>;
    getTaskById: ReturnType<typeof vi.fn>;
  };
  let catalog: { usableFor: ReturnType<typeof vi.fn> };

  const parentWithPlan = {
    id: 'goal-1',
    userId: 'u1',
    level: 1,
    title: '练表达',
    planId: 'plan-expression-12w',
    planStartStage: 1,
    planStartedOn: '2026-12-23',
    status: 1,
  } as never;

  const parentNoPlan = {
    id: 'goal-2',
    userId: 'u1',
    level: 1,
    title: '普通目标',
    planId: null,
    status: 1,
  } as never;

  beforeEach(async () => {
    catalog = { usableFor: vi.fn() };
    tasks = {
      createTask: vi.fn(async (d: Record<string, unknown>) => ({ id: 'sub-1', ...d })),
      findActiveGoalWithPlan: vi.fn(async () => null),
      getMonthTasks: vi.fn(async () => []),
      getTaskById: vi.fn(async () => null),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string, d?: unknown) =>
              ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'k' } as Record<string, unknown>)[k] ?? d,
          },
        },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
        { provide: GoalPlanCatalog, useValue: catalog },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  async function callDecompose(
    args: Record<string, unknown>,
  ): Promise<{ error?: string; done?: boolean; createdCount?: number }> {
    const tools = service.buildTools(baseUser, undefined, 'zh');
    const tool = tools.find((t) => t.name === 'decompose_task')!;
    return JSON.parse(await (tool as any).invoke(args));
  }

  it('按代号填写标题、时长、备注（含做法、链接、来源行），模型给的标题和时长被忽略', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.getTaskById.mockResolvedValue(parentWithPlan);

    const result = await callDecompose({
      parent_task_id: 'goal-1',
      sub_tasks: [
        {
          title: '模型写的标题（要被忽略）',
          date: '2026-12-23',
          estimated_duration_min: 999,
          plan_practice: 's1-read',
        },
      ],
    });

    expect(result.done).toBe(true);
    expect(tasks.createTask).toHaveBeenCalledOnce();
    const arg = tasks.createTask.mock.calls[0][0] as Record<string, unknown>;
    // practiceTaskFields 的值覆盖模型给的 title 和 estimatedDurationMin
    expect(arg.title).toBe('朗读3分钟并录音');
    expect(arg.estimatedDurationMin).toBe(20);
    expect(arg.planPractice).toBe('s1-read');
    // description = howTo + '\n' + '参考 https://example.com' + '\n' + 来源行
    expect(arg.description as string).toContain('找段文章大声朗读并录音回听。');
    expect(arg.description as string).toContain('参考 https://example.com');
    expect(arg.description as string).toContain('来源：《表达力 12 周》· 开口与声音');
    // description 最后一行是来源
    const lines = (arg.description as string).trimEnd().split('\n');
    expect(lines[lines.length - 1]).toBe('来源：《表达力 12 周》· 开口与声音');
  });

  it('有一条子任务缺 plan_practice：整次失败，一条也不建', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.getTaskById.mockResolvedValue(parentWithPlan);

    const result = await callDecompose({
      parent_task_id: 'goal-1',
      sub_tasks: [
        { title: '朗读', date: '2026-12-23', plan_practice: 's1-read' },
        { title: '没有代号', date: '2026-12-24' }, // 缺 plan_practice
      ],
    });

    expect(result.error).toBeDefined();
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('练习代号不存在：整次失败，报错含那个代号，一条也不建', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.getTaskById.mockResolvedValue(parentWithPlan);

    const result = await callDecompose({
      parent_task_id: 'goal-1',
      sub_tasks: [{ title: '练习', date: '2026-12-23', plan_practice: 'nonexistent-code' }],
    });

    expect(result.error).toBeDefined();
    expect(result.error).toContain('nonexistent-code');
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('方案已卸载（usableFor 返回 null）：按普通目标拆，不要求 plan_practice', async () => {
    catalog.usableFor.mockResolvedValue(null); // 方案已卸载
    tasks.getTaskById.mockResolvedValue(parentWithPlan); // 父任务仍记着 planId

    const result = await callDecompose({
      parent_task_id: 'goal-1',
      sub_tasks: [
        { title: '朗读练习', date: '2026-12-23' }, // 无 plan_practice，普通路径
      ],
    });

    expect(result.done).toBe(true);
    expect(tasks.createTask).toHaveBeenCalledOnce();
    const arg = tasks.createTask.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.title).toBe('朗读练习');       // 保留模型给的标题
    expect(arg.planPractice).toBeUndefined(); // 普通子任务不写 planPractice
  });

  it('31 条子任务：整次失败，一条也不建', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.getTaskById.mockResolvedValue(parentWithPlan);

    const subTasks = Array.from({ length: 31 }, (_, i) => ({
      title: `task-${i}`,
      date: '2026-12-23',
      plan_practice: 's1-read',
    }));

    const result = await callDecompose({ parent_task_id: 'goal-1', sub_tasks: subTasks });

    expect(result.error).toBeDefined();
    expect(tasks.createTask).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2：运行看失败**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/chat/llm.service.goal-plan.spec.ts --reporter=verbose
```

预期失败（decompose_task 实现前）：
```
AssertionError: expected 'task-N' to equal '朗读3分钟并录音'
// 模型给的标题未被覆盖
AssertionError: expected undefined to be defined
// 缺 plan_practice 时没有报错
```

- [ ] **Step 3：最小实现（修改 `llm.service.ts` 的 `decomposeTaskTool`）**

在文件头部现有 import 中追加（若 Task 5.1 已加 `planEndDate`，紧接其后追加 `practiceTaskFields`；若在同一次 import 语句里则合并）：

```ts
// backend/src/chat/llm.service.ts — 在已有的 goal-plans 导入行追加
import { planEndDate, practiceTaskFields } from '../plugins/goal-plans/plan-tasks';
```

`decomposeTaskTool` handler（行 247–268）整段替换为：

```ts
      async ({ parent_task_id, sub_tasks }) => {
        // 硬上限：30 条
        if (sub_tasks.length > 30) {
          return JSON.stringify({ error: t('plan.error.tooManySubTasks', {}, language) });
        }
        const parent = await this.tasksService.getTaskById(userId, parent_task_id);
        if (!parent) return JSON.stringify({ error: '父任务不存在' });

        // 判断父任务是否记着可用的方案
        let plan: import('../plugins/goal-plans/plan-file').GoalPlan | null = null;
        if (parent.planId && this.goalPlanCatalog) {
          plan = await this.goalPlanCatalog.usableFor(parent.planId, audienceOf(user));
        }

        if (plan) {
          // 方案路径：先全量校验代号，再开始写
          for (const sub of sub_tasks) {
            if (!sub.plan_practice) {
              return JSON.stringify({ error: t('plan.error.practiceMissing', {}, language) });
            }
            if (!practiceTaskFields(plan, sub.plan_practice)) {
              return JSON.stringify({ error: t('plan.error.practiceUnknown', { code: sub.plan_practice }, language) });
            }
          }
          const created: { id: string; title: string; date: string; startTime: string | null }[] = [];
          for (const sub of sub_tasks) {
            const fields = practiceTaskFields(plan, sub.plan_practice!)!;
            const task = await this.tasksService.createTask({
              userId,
              level: 4,
              title: fields.title,
              periodStart: sub.date,
              periodEnd: sub.date,
              parentId: parent_task_id,
              startTime: sub.start_time || null,
              endTime: sub.end_time || null,
              estimatedDurationMin: fields.estimatedDurationMin,
              description: fields.description,
              planPractice: fields.planPractice,
              source: 1,
              status: 1,
            }, change);
            created.push({ id: task.id, title: task.title, date: sub.date, startTime: sub.start_time || null });
          }
          return JSON.stringify({ done: true, parentTitle: parent.title, createdCount: created.length, dates: created.map((c) => c.date) });
        }

        // 普通路径（无方案，或方案已卸载）
        const created: { id: string; title: string; date: string; startTime: string | null }[] = [];
        for (const sub of sub_tasks) {
          const task = await this.tasksService.createTask({
            userId,
            level: 4,
            title: sub.title,
            periodStart: sub.date,
            periodEnd: sub.date,
            parentId: parent_task_id,
            startTime: sub.start_time || null,
            endTime: sub.end_time || null,
            estimatedDurationMin: sub.estimated_duration_min || null,
            description: sub.description || null,
            source: 1,
            status: 1,
          }, change);
          created.push({ id: task.id, title: task.title, date: sub.date, startTime: sub.start_time || null });
        }
        return JSON.stringify({ done: true, parentTitle: parent.title, createdCount: created.length, dates: created.map((c) => c.date) });
      },
```

`decomposeTaskTool` schema（行 273–284）sub_tasks 元素里追加 `plan_practice`：

```ts
          sub_tasks: z.array(z.object({
            title: z.string().describe(TITLE_DESCRIPTIONS[language].sub),
            date: z.string().describe('日期 YYYY-MM-DD'),
            start_time: z.string().optional().describe('开始时间 HH:MM'),
            end_time: z.string().optional().describe('结束时间 HH:MM'),
            estimated_duration_min: z.number().optional().describe('预计耗时分钟'),
            description: z.string().optional(),
            plan_practice: z.string().optional().describe('方案练习代号；父目标记着方案且方案可用时必填'),
          })).describe('要创建的日级别子任务列表，最多30条'),
```

- [ ] **Step 4：运行看通过**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/chat/llm.service.goal-plan.spec.ts --reporter=verbose
```

预期：两个 describe 下全部 10 个用例 ✓。

- [ ] **Step 5：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/chat/llm.service.ts \
        backend/src/chat/llm.service.goal-plan.spec.ts
git commit -m "$(cat <<'COMMITMSG'
拆解方案：decompose_task 按练习代号填子任务

- sub_tasks schema 新增 plan_practice（optional）
- 30 条硬上限：超出立即返回错误，不建任何子任务
- 父目标记着方案且方案可用时：全量校验代号后再写，用 practiceTaskFields 覆盖标题/时长/备注/planPractice
- 缺代号或代号不存在：整次失败，不建任何子任务
- 方案已卸载或不可用：按普通目标处理，不要求 plan_practice

Co-Authored-By: Claude <noreply@anthropic.com>
COMMITMSG
)"
```

---

### Task 5.3: 系统提示词规则 3 加方案例外（中英文）

**Files:**
- Modify: `backend/src/chat/prompts/system-prompt.zh.ts` 行 37（规则 3 末尾）
- Modify: `backend/src/chat/prompts/system-prompt.en.ts` 行 38（规则 3 末尾）
- Modify: `backend/src/chat/llm.service.prompt.spec.ts` — 追加两个新用例

**Interfaces:**
- Consumes：`buildSystemPrompt`（`LlmService`，不改签名）
- Produces：中英文系统提示词规则 3 末尾各追加一句方案例外

---

- [ ] **Step 1：写失败测试（追加到 `llm.service.prompt.spec.ts`）**

在文件末尾追加一个新 `describe`：

```ts
// backend/src/chat/llm.service.prompt.spec.ts — 追加到文件末尾

describe('系统提示词规则 3：方案例外', () => {
  const baseUser = {
    id: 'u1',
    timezone: 'Asia/Shanghai',
    sleepStartTime: '23:00',
    sleepEndTime: '07:00',
    workStartTime: '09:00',
    workEndTime: '18:00',
    userPromptHabit: null,
  } as never;

  async function buildService() {
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string, d?: unknown) =>
              ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'k' } as Record<string, unknown>)[k] ?? d,
          },
        },
        { provide: TasksService, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
      ],
    }).compile();
    return module.get(LlmService);
  }

  it('中文提示词规则 3 末尾含方案例外句', async () => {
    const svc = await buildService();
    const prompt = svc.buildSystemPrompt(baseUser, 'zh');
    expect(prompt).toContain(
      '如果用户装了和这个目标对得上的拆解方案，按方案能力的说明先问、先预览，用户同意后再建。',
    );
  });

  it('英文提示词规则 3 末尾含方案例外句', async () => {
    const svc = await buildService();
    const prompt = svc.buildSystemPrompt(baseUser, 'en');
    expect(prompt).toContain(
      'If the user has installed a goal plan that fits this goal, follow that plan\'s capability description: ask first, preview first, and create only after the user agrees.',
    );
  });

  it('规则编号在加入例外句后仍然是 1 到 N 连续不重复（中文）', async () => {
    const svc = await buildService();
    const prompt = svc.buildSystemPrompt(baseUser, 'zh');
    const rules = prompt.slice(0, prompt.indexOf('═══ 汇报格式'));
    const numbers = [...rules.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
    expect(numbers.length).toBeGreaterThanOrEqual(9);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });
});
```

- [ ] **Step 2：运行看失败**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/chat/llm.service.prompt.spec.ts --reporter=verbose
```

预期失败：
```
AssertionError: expected string to include '如果用户装了和这个目标对得上的拆解方案...'
```

（实际是 `toContain` 失败，prompt 里没有该句）

- [ ] **Step 3：最小实现**

**`system-prompt.zh.ts` 行 37**，把规则 3 整行替换：

原文（行 37）：
```ts
3. 年/月/周目标立刻拆成日级别任务，最近30天的全部创建好再汇报
```

改为：
```ts
3. 年/月/周目标立刻拆成日级别任务，最近30天的全部创建好再汇报；如果用户装了和这个目标对得上的拆解方案，按方案能力的说明先问、先预览，用户同意后再建。
```

**`system-prompt.en.ts` 行 38**，把规则 3 整行替换：

原文（行 38）：
```ts
3. Break year/month/week goals into day-level tasks right away, and create all of the next 30 days before you report back
```

改为：
```ts
3. Break year/month/week goals into day-level tasks right away, and create all of the next 30 days before you report back. If the user has installed a goal plan that fits this goal, follow that plan's capability description: ask first, preview first, and create only after the user agrees.
```

- [ ] **Step 4：运行看通过**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/chat/llm.service.prompt.spec.ts --reporter=verbose
```

预期：包括新追加的 3 个用例在内，该文件所有用例全部 ✓。

- [ ] **Step 5：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/chat/prompts/system-prompt.zh.ts \
        backend/src/chat/prompts/system-prompt.en.ts \
        backend/src/chat/llm.service.prompt.spec.ts
git commit -m "$(cat <<'COMMITMSG'
拆解方案：系统提示词规则 3 加方案例外（中英文）

规则 3 末尾追加：有对得上的方案时按能力说明先问先预览、用户同意后再建

Co-Authored-By: Claude <noreply@anthropic.com>
COMMITMSG
)"
```

---

### Task 5.4: 纠正提示加方案预览提示（中英文）

**Files:**
- Modify: `backend/src/chat/claim-guard.ts` 行 125–153（`CORRECTION_PROMPTS` 和 `LOOKUP_CORRECTION_PROMPTS`）
- Modify: `backend/src/chat/claim-guard.notes.spec.ts` — 追加纠正提示含预览句的断言

**Interfaces:**
- Consumes：`correctionPrompt(language)`、`lookupCorrectionPrompt(language)`（纯函数，`claim-guard.ts` 已导出）
- Produces：两个提示词中英文各多一句：给预览等待确认时重新给预览、不要说排好了、不要建任务

---

- [ ] **Step 1：写失败测试（追加到 `claim-guard.notes.spec.ts`）**

先把文件第 2 行的导入改成（加上 `lookupCorrectionPrompt`）：

```ts
import { claimsChangeAfterLookup, claimsOtherChange, claimsTaskChange, correctionPrompt, lookupCorrectionPrompt } from './claim-guard';
```

再在文件末尾追加：

```ts
// backend/src/chat/claim-guard.notes.spec.ts — 追加到文件末尾

describe('纠正提示：方案预览等待确认时重新给预览', () => {
  it('zh correctionPrompt 含方案预览句', () => {
    expect(correctionPrompt('zh')).toContain(
      '如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。',
    );
  });

  it('en correctionPrompt 含方案预览句', () => {
    expect(correctionPrompt('en')).toContain(
      "If you were giving a preview and waiting for the user to confirm, give the preview again — don't say it's scheduled and don't create any tasks.",
    );
  });

  it('zh lookupCorrectionPrompt 含方案预览句', () => {
    expect(lookupCorrectionPrompt('zh')).toContain(
      '如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。',
    );
  });

  it('en lookupCorrectionPrompt 含方案预览句', () => {
    expect(lookupCorrectionPrompt('en')).toContain(
      "If you were giving a preview and waiting for the user to confirm, give the preview again — don't say it's scheduled and don't create any tasks.",
    );
  });

  it('新句子紧在"不要重复你上一条的内容"之前（zh correctionPrompt）', () => {
    const prompt = correctionPrompt('zh');
    const previewIdx = prompt.indexOf('如果你是在给预览、等用户确认');
    const repeatIdx = prompt.indexOf('不要重复你上一条的内容');
    expect(previewIdx).toBeGreaterThan(0);
    expect(previewIdx).toBeLessThan(repeatIdx);
  });

  it('新句子紧在"Do not repeat your previous message"之前（en correctionPrompt）', () => {
    const prompt = correctionPrompt('en');
    const previewIdx = prompt.indexOf('If you were giving a preview');
    const repeatIdx = prompt.indexOf('Do not repeat your previous message');
    expect(previewIdx).toBeGreaterThan(0);
    expect(previewIdx).toBeLessThan(repeatIdx);
  });
});
```

**同时**改 `llm.service.guard.spec.ts`（该文件验证命令也包含在 tasks.md 里）。`correctionPrompt` 没有从 `./llm.service` 重新导出（那里只导出了 `claimsTaskChange`、`claimsUndoChange`），所以先在文件第 5 行 `import { LlmService, claimsTaskChange } from './llm.service';` 之后加一行：

```ts
import { correctionPrompt } from './claim-guard';
```

再在文件末尾追加：

```ts
// backend/src/chat/llm.service.guard.spec.ts — 追加到文件末尾

describe('纠正提示：方案预览句出现在正确位置', () => {
  it('zh CORRECTION_PROMPTS 含预览例外句', () => {
    expect(correctionPrompt('zh')).toContain(
      '如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。',
    );
  });

  it('en CORRECTION_PROMPTS 含预览例外句', () => {
    expect(correctionPrompt('en')).toContain(
      "If you were giving a preview and waiting for the user to confirm, give the preview again — don't say it's scheduled and don't create any tasks.",
    );
  });
});
```

- [ ] **Step 2：运行看失败**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/chat/claim-guard.notes.spec.ts src/chat/llm.service.guard.spec.ts --reporter=verbose
```

预期失败：
```
AssertionError: expected '（系统提醒）你刚才没有调用任何工具...' to include '如果你是在给预览...'
```

- [ ] **Step 3：最小实现（修改 `claim-guard.ts`）**

**`CORRECTION_PROMPTS.zh`**（行 127–132）：在 `'如果用户只是在询问情况，先调用 query_tasks 查一下，再如实回答。'` 之后、`'不要重复你上一条的内容。'` 之前插入新句子。

原文（行 127–132 完整字符串，拆行标注位置）：

```ts
  zh:
    '（系统提醒）你刚才没有调用任何工具就说事情已经办好了，但这样任务并没有真的创建、修改、删除或撤销。' +
    '请现在这样做：如果用户是要安排、修改、删除任务，立刻调用 create_task / decompose_task / update_task / delete_task 真正完成，成功之后再回复；' +
    '如果用户是要撤销上一次修改，调用 undo_last_change 回退，成功之后再回复；' +
    '如果用户是要记笔记（比如记到飞书），调用对应插件的能力，成功之后再回复；' +
    '如果用户只是在询问情况，先调用 query_tasks 查一下，再如实回答。不要重复你上一条的内容。' +
    '如果是插件的能力没有办成，如实告诉用户没有办成，不要改用任务工具代替。',
```

改为：

```ts
  zh:
    '（系统提醒）你刚才没有调用任何工具就说事情已经办好了，但这样任务并没有真的创建、修改、删除或撤销。' +
    '请现在这样做：如果用户是要安排、修改、删除任务，立刻调用 create_task / decompose_task / update_task / delete_task 真正完成，成功之后再回复；' +
    '如果用户是要撤销上一次修改，调用 undo_last_change 回退，成功之后再回复；' +
    '如果用户是要记笔记（比如记到飞书），调用对应插件的能力，成功之后再回复；' +
    '如果用户只是在询问情况，先调用 query_tasks 查一下，再如实回答。' +
    '如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。' +
    '不要重复你上一条的内容。' +
    '如果是插件的能力没有办成，如实告诉用户没有办成，不要改用任务工具代替。',
```

**`CORRECTION_PROMPTS.en`**（行 134–140）：在 `'if the user is only asking, call query_tasks first and then answer truthfully. Do not repeat your previous message. '` 中，把 `Do not repeat` 拆出，新句插入其前。

原文：

```ts
  en:
    '(System notice) You said the task was done without calling any tool, but nothing was actually created, changed, deleted or undone. ' +
    'Do this now: if the user wants to schedule, change or delete tasks, call create_task / decompose_task / update_task / delete_task right away and reply only after it succeeds; ' +
    'if the user wants to undo the last change, call undo_last_change and reply after it succeeds; ' +
    "if the user wants to save a note (e.g. to Feishu), call that plugin's capability and reply only after it succeeds; " +
    'if the user is only asking, call query_tasks first and then answer truthfully. Do not repeat your previous message. ' +
    "If a plugin's capability didn't succeed, tell the user truthfully that it wasn't done — don't use task tools instead. Reply in English.",
```

改为：

```ts
  en:
    '(System notice) You said the task was done without calling any tool, but nothing was actually created, changed, deleted or undone. ' +
    'Do this now: if the user wants to schedule, change or delete tasks, call create_task / decompose_task / update_task / delete_task right away and reply only after it succeeds; ' +
    'if the user wants to undo the last change, call undo_last_change and reply after it succeeds; ' +
    "if the user wants to save a note (e.g. to Feishu), call that plugin's capability and reply only after it succeeds; " +
    'if the user is only asking, call query_tasks first and then answer truthfully. ' +
    "If you were giving a preview and waiting for the user to confirm, give the preview again — don't say it's scheduled and don't create any tasks. " +
    'Do not repeat your previous message. ' +
    "If a plugin's capability didn't succeed, tell the user truthfully that it wasn't done — don't use task tools instead. Reply in English.",
```

**`LOOKUP_CORRECTION_PROMPTS.zh`**（行 143–148）：在 `'如果其实没有可以操作的任务，就如实说明。不要重复你上一条的内容。'` 中拆出 `不要重复`，新句插入其前。

原文：

```ts
  zh:
    '（系统提醒）你这一轮只查询了任务，没有成功调用创建、修改、删除或撤销任务的工具，就说事情已经办好了，但任务并没有变化。' +
    '请现在这样做：如果用户是要删除、修改或安排任务，用查到的任务编号立刻调用 delete_task / update_task / create_task / decompose_task 真正完成，成功之后再回复；' +
    '如果用户是要撤销上一次修改，调用 undo_last_change，成功之后再回复；' +
    '如果其实没有可以操作的任务，就如实说明。不要重复你上一条的内容。',
```

改为：

```ts
  zh:
    '（系统提醒）你这一轮只查询了任务，没有成功调用创建、修改、删除或撤销任务的工具，就说事情已经办好了，但任务并没有变化。' +
    '请现在这样做：如果用户是要删除、修改或安排任务，用查到的任务编号立刻调用 delete_task / update_task / create_task / decompose_task 真正完成，成功之后再回复；' +
    '如果用户是要撤销上一次修改，调用 undo_last_change，成功之后再回复；' +
    '如果其实没有可以操作的任务，就如实说明。' +
    '如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。' +
    '不要重复你上一条的内容。',
```

**`LOOKUP_CORRECTION_PROMPTS.en`**（行 149–152）：同样在 `Do not repeat` 之前插入新句。

原文：

```ts
  en:
    '(System notice) This turn you only looked tasks up — no create_task / update_task / delete_task / decompose_task / undo_last_change call succeeded — yet you said the change was done, so nothing actually changed. ' +
    'Do this now: if the user wants to delete, change or schedule tasks, call delete_task / update_task / create_task / decompose_task right away with the task id you found, and reply only after it succeeds; ' +
    'if the user wants to undo the last change, call undo_last_change and reply after it succeeds; ' +
    'if there is genuinely nothing to act on, say so plainly. Do not repeat your previous message. Reply in English.',
```

改为：

```ts
  en:
    '(System notice) This turn you only looked tasks up — no create_task / update_task / delete_task / decompose_task / undo_last_change call succeeded — yet you said the change was done, so nothing actually changed. ' +
    'Do this now: if the user wants to delete, change or schedule tasks, call delete_task / update_task / create_task / decompose_task right away with the task id you found, and reply only after it succeeds; ' +
    'if the user wants to undo the last change, call undo_last_change and reply after it succeeds; ' +
    'if there is genuinely nothing to act on, say so plainly. ' +
    "If you were giving a preview and waiting for the user to confirm, give the preview again — don't say it's scheduled and don't create any tasks. " +
    'Do not repeat your previous message. Reply in English.',
```

- [ ] **Step 4：运行看通过**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/chat/claim-guard.notes.spec.ts src/chat/llm.service.guard.spec.ts --reporter=verbose
```

预期：两个文件全部用例 ✓，包括新追加的 6 个用例，以及原有的所有已有用例（`'纠正提示告诉模型记笔记要调用插件的能力'` 等仍然通过，因为相关文字未改变）。

- [ ] **Step 5：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
git add backend/src/chat/claim-guard.ts \
        backend/src/chat/claim-guard.notes.spec.ts \
        backend/src/chat/llm.service.guard.spec.ts
git commit -m "$(cat <<'COMMITMSG'
拆解方案：纠正提示加方案预览提示（中英文）

CORRECTION_PROMPTS 和 LOOKUP_CORRECTION_PROMPTS 中英文各在
「不要重复你上一条的内容」之前加一句：给预览等待确认时重新给预览、
不要说排好了、不要建任务

Co-Authored-By: Claude <noreply@anthropic.com>
COMMITMSG
)"
```

---

### Task 6.1: 窗口起点按上海日期

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.ts` — 第 1–13 行（imports）加 `todayCN`；第 59–62 行替换 windowStart/windowEnd 计算
- Test: `backend/src/batch-compute/batch-compute.service.spec.ts`

**Interfaces:**
- Consumes: `todayCN(tz: string): string` — `backend/src/common/date.util.ts`（已存在）
- 无新 state 字段，无新接口

---

- [ ] **Step 1: 写失败测试**

在 `backend/src/batch-compute/batch-compute.service.spec.ts` 现有 `describe.skipIf(!ds)('夜间批量排期：写入规则（writeTasks）')` 块**之后**（文件末尾之前）追加：

```typescript
describe.skipIf(!ds)('夜间排期：窗口起点按上海日期（Task 6.1）', () => {
  let u6userId: string;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    u6userId = String(
      (await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('tz@example.com', 'h') RETURNING id`))[0].id,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('北京时间 2026-11-01 02:00（UTC 10-31 18:00）运行，window_start = 2026-11-01，window_end = 2026-12-01', async () => {
    // UTC 2026-10-31T18:00:00Z = 北京时间 2026-11-01 02:00:00
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-31T18:00:00.000Z'));

    const fakeLlm = { llm: { invoke: async () => ({ content: '[]' }) } };
    const svc = new BatchComputeService(
      ds!.getRepository(User),
      ds!.getRepository(Task),
      ds!.getRepository(BatchComputeLog),
      fakeLlm as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: u6userId });
    await svc.runForUser(user);

    const log = (
      await ds!.query(
        'SELECT window_start::text, window_end::text FROM batch_compute_logs WHERE user_id = $1',
        [u6userId],
      )
    )[0];
    expect(log.window_start).toBe('2026-11-01');
    expect(log.window_end).toBe('2026-12-01');
  });
});
```

- [ ] **Step 2: 运行 — 预期 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/batch-compute/batch-compute.service.spec.ts
```

预期失败：`window_start` 断言失败，实际值为 `'2026-10-31'`（UTC 日期），期望 `'2026-11-01'`。

- [ ] **Step 3: 最小实现**

**文件：`backend/src/batch-compute/batch-compute.service.ts`**

第 13 行（`import { buildScheduleSystemPrompt } from './schedule-prompt';` 之后）追加：

```typescript
import { todayCN } from '../common/date.util';
```

第 59–62 行（`runForUser` 内计算窗口的三行）替换：

```typescript
    // 旧代码（删除）：
    // const runDate = new Date().toISOString().split('T')[0];
    // const windowStart = runDate;
    // const windowEnd = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

    // 新代码：
    const windowStart = todayCN('Asia/Shanghai');
    const runDate = windowStart;
    const windowEnd = (() => {
      const [y, m, d] = windowStart.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, d + 30)).toISOString().slice(0, 10);
    })();
```

- [ ] **Step 4: 运行 — 预期 GREEN**

```bash
npx vitest run src/batch-compute/batch-compute.service.spec.ts
```

预期：所有用例通过，包括新增的 Task 6.1 用例。

- [ ] **Step 5: 提交**

```bash
git add backend/src/batch-compute/batch-compute.service.ts \
        backend/src/batch-compute/batch-compute.service.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：夜间排期窗口起点改为上海时区当天

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 6.2: 读取阶段——方案目标的方案内容和每天所属方案周

**依赖：** Tasks 3.2（`GoalPlanCatalog`）、3.5（`planDayPosition`）需先完成。

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.module.ts` — 第 1–14 行
- Modify: `backend/src/batch-compute/batch-compute.service.ts` — imports、`BatchState`、`StateAnnotation`、`runForUser` 初始 state、`fetchData` 节点、构造函数
- Test: `backend/src/batch-compute/batch-compute.service.spec.ts`

**Interfaces:**
- Consumes（Task 3.2 产出）:
  - `GoalPlanCatalog` — `backend/src/plugins/goal-plans/goal-plan.catalog.ts`
    - `usableFor(planId: string, audience: { userId: string; language: 'zh' | 'en' }): Promise<GoalPlan | null>`
- Consumes（Task 3.5 产出）:
  - `planDayPosition(plan: GoalPlan, startStage: number, startedOn: string, date: string): PlanDayPosition` — `backend/src/plugins/goal-plans/plan-tasks.ts`
  - `PlanDayPosition = { kind: 'before' } | { kind: 'ended' } | { kind: 'active'; planWeek: number; stageIndex: number; weekStart: string; weekEnd: string }` （stageIndex 0-based）
  - `GoalPlan` — `backend/src/plugins/goal-plans/plan-file.ts`
- Consumes（Task 1.1 产出）: `Task.planId`, `Task.planStartStage`, `Task.planStartedOn`, `Task.planPractice`
- Produces（本任务新增）:
  - `PlanGoalContext` interface — 定义在 `batch-compute.service.ts` 顶部，`BatchState` 外
    ```ts
    interface PlanGoalContext {
      goalId: string;
      plan: GoalPlan;
      startStage: number;
      startedOn: string;
      /** 窗口里 kind==='active' 的每一天 */
      days: Array<{ date: string; planWeek: number; stageIndex: number; weekStart: string; weekEnd: string }>;
      /** 窗口起点已在方案结束之后 */
      ended: boolean;
    }
    ```
  - `BatchState` 新增字段: `planGoals: PlanGoalContext[]`
  - `StateAnnotation` 新增: `planGoals: Annotation<PlanGoalContext[]>()`

---

- [ ] **Step 1: 写失败测试**

在 `batch-compute.service.spec.ts` 的 Task 6.1 `describe` 块**之后**追加：

```typescript
// ── 辅助：伪造方案（Task 6.2、6.3、6.4 共用）────────────────────────────────
const FAKE_PLAN = {
  id: 'plan-test',
  language: 'zh' as const,
  name: '测试方案',
  icon: { glyph: '测', color: '#123456' },
  intro: '测试用',
  description: '详细说明',
  fitFor: ['适合人群'],
  notFitFor: ['不适合人群'],
  questions: [],
  startRule: '从第一阶段',
  stages: [
    {
      name: '第一阶段',
      weeks: 2,
      outcome: '成果1',
      practices: [{ code: 's1-read', title: '朗读练习', minutes: 20, timesPerWeek: 3, howTo: '怎么做1' }],
      links: [],
    },
    {
      name: '第二阶段',
      weeks: 2,
      outcome: '成果2',
      practices: [{ code: 's2-speak', title: '演讲练习', minutes: 30, timesPerWeek: 2, howTo: '怎么做2' }],
      links: [],
    },
  ],
};

describe.skipIf(!ds)('夜间排期：读取阶段方案上下文（Task 6.2）', () => {
  let g2UserId: string;
  let fakeCatalog: { usableFor: ReturnType<typeof vi.fn> };
  let capturedLlmArgs: Array<unknown>;

  beforeEach(async () => {
    vi.restoreAllMocks();
    capturedLlmArgs = [];
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    g2UserId = String(
      (await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('plan@example.com', 'h') RETURNING id`))[0].id,
    );
    fakeCatalog = { usableFor: vi.fn().mockResolvedValue(null) };
  });

  const makeSvc = () => {
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockImplementation(async (args: unknown) => {
          capturedLlmArgs.push(args);
          return { content: '[]' };
        }),
      },
    };
    return new BatchComputeService(
      ds!.getRepository(User),
      ds!.getRepository(Task),
      ds!.getRepository(BatchComputeLog),
      fakeLlm as never,
      fakeCatalog as never,
    );
  };

  const insertPlanGoal = async (planId: string, startStage: number, startedOn: string) =>
    String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, plan_id, plan_start_stage, plan_started_on)
           VALUES ($1, 2, '表达力目标', $5, $5, 1, 1, $2, $3, $4) RETURNING id`,
          [g2UserId, planId, startStage, startedOn, DAY],
        )
      )[0].id,
    );

  it('有 planId 的目标调用 catalog.usableFor；返回 null 时当作普通目标（不加入 planGoals）', async () => {
    await insertPlanGoal('plan-test', 1, DAY);
    const svc = makeSvc();
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g2UserId });

    await svc.runForUser(user);

    expect(fakeCatalog.usableFor).toHaveBeenCalledWith('plan-test', expect.objectContaining({ userId: g2UserId }));
    // catalog 返回 null → 目标在普通高层目标列表里传给 LLM；LLM 返回空 → tasks_created = 0
    const log = (await ds!.query('SELECT tasks_created FROM batch_compute_logs WHERE user_id = $1', [g2UserId]))[0];
    expect(log.tasks_created).toBe(0);
  });

  it('卸载方案后按普通目标排：catalog 返回 null，LLM 收到目标但无方案上下文', async () => {
    await insertPlanGoal('plan-test', 1, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(null);
    const svc = makeSvc();
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g2UserId });

    await svc.runForUser(user);

    // catalog 被调用过
    expect(fakeCatalog.usableFor).toHaveBeenCalled();
    // LLM 被调用（目标被当作普通目标发出）
    expect(capturedLlmArgs.length).toBeGreaterThan(0);
    // 用户消息里没有方案指导段
    const userMsg = JSON.stringify(capturedLlmArgs[0]);
    expect(userMsg).not.toContain('方案目标排期指导');
    expect(userMsg).not.toContain('plan goal scheduling');
  });

  it('方案排完后不再补：方案 ended 时 planGoals 里有该目标但生成任务全被丢弃', async () => {
    // 2 阶段 × 2 周 = 28 天，30 天前开始已结束
    const endedStart = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const goalId = await insertPlanGoal('plan-test', 1, endedStart);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    // LLM 为这个目标生成一条任务
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读练习', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g2UserId });

    await svc.runForUser(user);

    // ended 目标的任务全部丢弃
    const created = (await ds!.query(
      'SELECT count(*)::int AS n FROM tasks WHERE user_id = $1 AND level = 4 AND source = 3',
      [g2UserId],
    ))[0].n;
    expect(created).toBe(0);
  });

  it('从第二阶段起步：startStage=2，窗口内第一个方案周属于第二阶段', async () => {
    // 窗口起点（DAY）开始，stage2 应该是第一周
    const goalId = await insertPlanGoal('plan-test', 2, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    // LLM 为第一阶段练习（s1-read）生成任务 → 应被丢弃（不属于第二阶段）
    // LLM 为第二阶段练习（s2-speak）生成任务 → 应写入
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读练习', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
            { title: '演讲练习', period_start: tomorrow, start_time: '07:00', end_time: '07:30',
              estimated_duration_min: 30, parent_id: goalId, practice: 's2-speak', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g2UserId });

    await svc.runForUser(user);

    const writtenPractices = (await ds!.query(
      `SELECT plan_practice FROM tasks WHERE user_id = $1 AND level = 4 AND source = 3`,
      [g2UserId],
    )).map((r: { plan_practice: string }) => r.plan_practice);

    expect(writtenPractices).not.toContain('s1-read');
    expect(writtenPractices).toContain('s2-speak');
  });
});
```

> **注**：`方案排完后不再补` 和 `从第二阶段起步` 两个用例要在 Task 6.4 实现写入检查后才能全部变绿；当前步骤仅验证 `catalog.usableFor` 被调用（`卸载方案后按普通目标排` 用例 RED→GREEN 由本任务即可驱动）。

- [ ] **Step 2: 运行 — 预期 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/batch-compute/batch-compute.service.spec.ts
```

预期失败：`catalog.usableFor` 断言失败（`Expected to be called, but not called`）。

- [ ] **Step 3: 最小实现**

**（a）`backend/src/batch-compute/batch-compute.module.ts` — 完整替换**

```typescript
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BatchComputeService } from './batch-compute.service';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { ChatModule } from '../chat/chat.module';
import { PluginsModule } from '../plugins/plugins.module';

@Module({
  imports: [TypeOrmModule.forFeature([User, Task, BatchComputeLog]), ChatModule, PluginsModule],
  providers: [BatchComputeService],
  exports: [BatchComputeService],
})
export class BatchComputeModule {}
```

**（b）`backend/src/batch-compute/batch-compute.service.ts` — imports 段（第 1–14 行）完整替换**

```typescript
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { StateGraph, Annotation, END } from '@langchain/langgraph';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { LlmService } from '../chat/llm.service';
import { buildManualSlots, overlapsManual } from './manual-task-conflict';
import { buildPlannedDays } from './planned-days';
import { buildScheduleSystemPrompt } from './schedule-prompt';
import { todayCN } from '../common/date.util';
import { GoalPlanCatalog } from '../plugins/goal-plans/goal-plan.catalog';
import { GoalPlan } from '../plugins/goal-plans/plan-file';
import { planDayPosition } from '../plugins/goal-plans/plan-tasks';
```

**（c）`batch-compute.service.ts` の `BatchState` interface（第 15–27 行）完整替換**

```typescript
interface PlanGoalContext {
  goalId: string;
  plan: GoalPlan;
  startStage: number;
  startedOn: string;
  /** 窗口里 kind==='active' 的每一天，日期按 UTC 午夜算 */
  days: Array<{ date: string; planWeek: number; stageIndex: number; weekStart: string; weekEnd: string }>;
  /** 窗口起点已在方案结束之后 */
  ended: boolean;
}

interface BatchState {
  userId: string;
  user: User;
  runDate: string;
  windowStart: string;
  windowEnd: string;
  highLevelTasks: Task[];
  existingDayTasks: Task[];
  planGoals: PlanGoalContext[];
  generatedTasks: Partial<Task>[];
  tasksCreated: number;
  tasksUpdated: number;
  error: string | null;
}
```

**（d）`batch-compute.service.ts` — 构造函数（第 34–41 行）完整替换**

```typescript
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Task)
    private readonly taskRepo: Repository<Task>,
    @InjectRepository(BatchComputeLog)
    private readonly logRepo: Repository<BatchComputeLog>,
    private readonly llmService: LlmService,
    @Optional() private readonly catalog?: GoalPlanCatalog,
  ) {}
```

**（e）`batch-compute.service.ts` — `runForUser` 中 `initialState`（第 65–77 行）加 `planGoals: []`**

```typescript
    const initialState: BatchState = {
      userId: user.id,
      user,
      runDate,
      windowStart,
      windowEnd,
      highLevelTasks: [],
      existingDayTasks: [],
      planGoals: [],
      generatedTasks: [],
      tasksCreated: 0,
      tasksUpdated: 0,
      error: null,
    };
```

**（f）`batch-compute.service.ts` — `buildGraph()` 内 `StateAnnotation.Root`（第 113–125 行）加一行**

```typescript
    const StateAnnotation = Annotation.Root({
      userId: Annotation<string>(),
      user: Annotation<User>(),
      runDate: Annotation<string>(),
      windowStart: Annotation<string>(),
      windowEnd: Annotation<string>(),
      highLevelTasks: Annotation<Task[]>(),
      existingDayTasks: Annotation<Task[]>(),
      planGoals: Annotation<PlanGoalContext[]>(),
      generatedTasks: Annotation<Partial<Task>[]>(),
      tasksCreated: Annotation<number>(),
      tasksUpdated: Annotation<number>(),
      error: Annotation<string | null>(),
    });
```

**（g）`batch-compute.service.ts` — `fetchData` 函数（第 127–145 行）完整替换**

```typescript
    // 生成 [start, end] 内的全部日期字符串（UTC 午夜计算，与时区无关）
    const datesInRange = (start: string, end: string): string[] => {
      const startMs = Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8, 10));
      const endMs = Date.UTC(+end.slice(0, 4), +end.slice(5, 7) - 1, +end.slice(8, 10));
      const result: string[] = [];
      for (let ms = startMs; ms <= endMs; ms += 86400000) {
        result.push(new Date(ms).toISOString().slice(0, 10));
      }
      return result;
    };

    const fetchData = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      const highLevelTasks = await this.taskRepo
        .createQueryBuilder('t')
        .where('t.user_id = :userId', { userId: state.userId })
        .andWhere('t.level IN (1, 2, 3)')
        .andWhere('t.status = 1')
        .getMany();

      const existingDayTasks = await this.taskRepo
        .createQueryBuilder('t')
        .where('t.user_id = :userId', { userId: state.userId })
        .andWhere('t.level = 4')
        .andWhere('t.period_start BETWEEN :start AND :end', {
          start: state.windowStart,
          end: state.windowEnd,
        })
        .getMany();

      const planGoals: PlanGoalContext[] = [];
      if (this.catalog) {
        const windowDates = datesInRange(state.windowStart, state.windowEnd);
        for (const task of highLevelTasks) {
          if (!task.planId || !task.planStartStage || !task.planStartedOn) continue;
          const plan = await this.catalog.usableFor(task.planId, {
            userId: state.userId,
            language: state.user.language,
          });
          if (!plan) continue;

          const activeDays = windowDates.flatMap((date) => {
            const pos = planDayPosition(plan, task.planStartStage!, task.planStartedOn!, date);
            if (pos.kind !== 'active') return [];
            return [{ date, planWeek: pos.planWeek, stageIndex: pos.stageIndex, weekStart: pos.weekStart, weekEnd: pos.weekEnd }];
          });

          const startPos = planDayPosition(plan, task.planStartStage!, task.planStartedOn!, state.windowStart);
          const ended = startPos.kind === 'ended';

          planGoals.push({
            goalId: task.id,
            plan,
            startStage: task.planStartStage!,
            startedOn: task.planStartedOn!,
            days: activeDays,
            ended,
          });
        }
      }

      return { highLevelTasks, existingDayTasks, planGoals };
    };
```

- [ ] **Step 4: 运行 — 预期 GREEN（`卸载方案后按普通目标排`用例通过；另两个仍 RED 等 6.4）**

```bash
npx vitest run src/batch-compute/batch-compute.service.spec.ts
```

预期：`catalog.usableFor` 被调用断言通过，`卸载方案后按普通目标排` 通过；`方案排完后不再补` 和 `从第二阶段起步` 在 6.4 完成前仍 RED（已预期）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/batch-compute/batch-compute.module.ts \
        backend/src/batch-compute/batch-compute.service.ts \
        backend/src/batch-compute/batch-compute.service.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：夜间排期读取阶段加载方案上下文和每天方案周

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 6.3: 发给模型的内容——方案目标附练习；没有方案目标时逐字不变

**Files:**
- Modify: `backend/src/batch-compute/schedule-prompt.ts` — 新增 `PlanWeekNote`、`PlanGoalNote` 接口和 `buildPlanGoalsNote` 函数
- Modify: `backend/src/batch-compute/batch-compute.service.ts` — `generateSchedule` 节点：用 `buildPlanGoalsNote` 追加方案段、解析 LLM 响应时提取 `practice` 字段
- Test: `backend/src/batch-compute/schedule-prompt.spec.ts`（新增 `describe('buildPlanGoalsNote')` 块）

**Interfaces:**
- Produces（本任务新增，定义在 `schedule-prompt.ts`）:
  ```ts
  export interface PlanWeekNote {
    planWeek: number;
    stageIndex: number;    // 0-based，对应 plan.stages[stageIndex]
    weekStart: string;
    weekEnd: string;
    practices: Array<{ code: string; title: string; minutes: number; timesPerWeek: number; existing: number }>;
  }
  export interface PlanGoalNote {
    goalId: string;
    goalTitle: string;
    planName: string;
    weeks: PlanWeekNote[];
  }
  export function buildPlanGoalsNote(notes: PlanGoalNote[], language: 'zh' | 'en'): string;
  ```

---

- [ ] **Step 1: 写失败测试**

在 `backend/src/batch-compute/schedule-prompt.spec.ts` 末尾追加（`describe('buildScheduleSystemPrompt')` 块之后）：

```typescript
import { buildPlanGoalsNote, PlanGoalNote } from './schedule-prompt';

const NOTE: PlanGoalNote = {
  goalId: 'g1',
  goalTitle: '表达力目标',
  planName: '表达力 12 周',
  weeks: [
    {
      planWeek: 1,
      stageIndex: 0,
      weekStart: '2026-12-01',
      weekEnd: '2026-12-07',
      practices: [
        { code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 3, existing: 0 },
      ],
    },
    {
      planWeek: 2,
      stageIndex: 0,
      weekStart: '2026-12-08',
      weekEnd: '2026-12-14',
      practices: [
        { code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 3, existing: 2 },
      ],
    },
  ],
};

describe('buildPlanGoalsNote', () => {
  it('空数组返回空字符串（发给模型的用户消息逐字不变）', () => {
    expect(buildPlanGoalsNote([], 'zh')).toBe('');
    expect(buildPlanGoalsNote([], 'en')).toBe('');
  });

  it('有方案目标时含练习代号和每周次数', () => {
    const result = buildPlanGoalsNote([NOTE], 'zh');
    expect(result).toContain('s1-read');
    expect(result).toContain('3');  // timesPerWeek
    expect(result).toContain('2026-12-01');  // weekStart
  });

  it('本周已建数量也在内容里', () => {
    const result = buildPlanGoalsNote([NOTE], 'zh');
    // 第 2 周 existing = 2
    expect(result).toContain('2');
  });

  it('英文用户收到英文格式，不含中文专属字样', () => {
    const result = buildPlanGoalsNote([NOTE], 'en');
    expect(result).toContain('s1-read');
    expect(result).not.toContain('每周');
    expect(result).not.toContain('方案目标排期指导');
  });

  it('要求每条返回任务带 practice 字段（中文提示）', () => {
    const result = buildPlanGoalsNote([NOTE], 'zh');
    expect(result).toContain('practice');
  });
});
```

- [ ] **Step 2: 运行 — 预期 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/batch-compute/schedule-prompt.spec.ts
```

预期失败：`SyntaxError: The requested module './schedule-prompt' does not provide an export named 'buildPlanGoalsNote'`。

- [ ] **Step 3: 最小实现**

**（a）`backend/src/batch-compute/schedule-prompt.ts` — 完整文件替换**

```typescript
import { User } from '../users/entities/user.entity';

type ScheduleUser = Pick<User, 'sleepStartTime' | 'sleepEndTime' | 'workStartTime' | 'workEndTime' | 'language'>;

// 给模型的 JSON 排期指令，保持中文；英文用户只多一条标题语言规则
export function buildScheduleSystemPrompt(user: ScheduleUser): string {
  const base = `你是一个日程排期引擎。根据用户的高层级目标，为未来一个月生成具体的日级别任务安排。

排期规则：
1. 不得覆盖或修改用户手动添加的日级别任务（source=1）
2. 默认不在睡眠时段（${user.sleepStartTime}-${user.sleepEndTime}）安排任务
3. 默认不在工作时段（${user.workStartTime}-${user.workEndTime}）安排自动任务
4. 合理分配时间，不要在同一天安排过多任务
5. 输出 JSON 数组，每个元素包含: title, period_start(YYYY-MM-DD), start_time(HH:MM), end_time(HH:MM), estimated_duration_min, parent_id(可选), level(固定为4)`;
  return user.language === 'en' ? `${base}\n6. title 字段必须用英文书写（Write every title in English）` : base;
}

// ── 方案目标排期指导（追加到用户消息，非系统提示）──────────────────────────────

export interface PlanWeekNote {
  planWeek: number;
  /** 0-based，对应 plan.stages[stageIndex] */
  stageIndex: number;
  weekStart: string;
  weekEnd: string;
  practices: Array<{
    code: string;
    title: string;
    minutes: number;
    timesPerWeek: number;
    /** 本方案周内该目标已有的子任务数 */
    existing: number;
  }>;
}

export interface PlanGoalNote {
  goalId: string;
  goalTitle: string;
  planName: string;
  weeks: PlanWeekNote[];
}

/**
 * 把方案目标的周练习信息序列化为追加到用户消息末尾的文字段。
 * 空数组返回 ''，使发给模型的用户消息逐字不变。
 */
export function buildPlanGoalsNote(notes: PlanGoalNote[], language: 'zh' | 'en'): string {
  if (notes.length === 0) return '';

  const lines: string[] = [];
  if (language === 'zh') {
    lines.push('\n\n---');
    lines.push('方案目标排期指导（以下目标须在每条任务上带 practice 字段）：');
    for (const note of notes) {
      lines.push(`\n目标「${note.goalTitle}」（方案：${note.planName}）：`);
      for (const week of note.weeks) {
        lines.push(`  方案第 ${week.planWeek} 周（${week.weekStart} ~ ${week.weekEnd}）：`);
        for (const p of week.practices) {
          lines.push(
            `    ${p.code}  ${p.title}  每次 ${p.minutes} 分钟  每周 ${p.timesPerWeek} 次  本周已建 ${p.existing} 条`,
          );
        }
      }
    }
    lines.push('---');
  } else {
    lines.push('\n\n---');
    lines.push('Plan goal scheduling (each task must include a "practice" field):');
    for (const note of notes) {
      lines.push(`\nGoal "${note.goalTitle}" (plan: ${note.planName}):`);
      for (const week of note.weeks) {
        lines.push(`  Plan week ${week.planWeek} (${week.weekStart} ~ ${week.weekEnd}):`);
        for (const p of week.practices) {
          lines.push(
            `    ${p.code}  ${p.title}  ${p.minutes} min each  ${p.timesPerWeek}×/week  ${p.existing} existing`,
          );
        }
      }
    }
    lines.push('---');
  }
  return lines.join('\n');
}
```

**（b）`backend/src/batch-compute/batch-compute.service.ts` — `generateSchedule` 函数（第 148–192 行）完整替换**

> 位置：`buildGraph()` 内，`fetchData` 函数定义结束后、`writeTasks` 定义之前。

```typescript
    const generateSchedule = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      if (!state.highLevelTasks.length) {
        return { generatedTasks: [] };
      }

      const user = state.user;
      const systemPrompt = buildScheduleSystemPrompt(user);

      // 计算每个方案目标在窗口内各方案周的练习现有数量，构造追加段
      const planGoalNotes: import('./schedule-prompt').PlanGoalNote[] = state.planGoals
        .filter((ctx) => !ctx.ended)
        .map((ctx) => {
          // 按 planWeek 聚合
          const weekMap = new Map<
            number,
            { weekStart: string; weekEnd: string; stageIndex: number }
          >();
          for (const day of ctx.days) {
            if (!weekMap.has(day.planWeek)) {
              weekMap.set(day.planWeek, {
                weekStart: day.weekStart,
                weekEnd: day.weekEnd,
                stageIndex: day.stageIndex,
              });
            }
          }
          const weeks: import('./schedule-prompt').PlanWeekNote[] = [];
          for (const [planWeek, wi] of weekMap) {
            const stage = ctx.plan.stages[wi.stageIndex];
            if (!stage) continue;
            weeks.push({
              planWeek,
              stageIndex: wi.stageIndex,
              weekStart: wi.weekStart,
              weekEnd: wi.weekEnd,
              practices: stage.practices.map((p) => ({
                code: p.code,
                title: p.title,
                minutes: p.minutes,
                timesPerWeek: p.timesPerWeek,
                existing: state.existingDayTasks.filter(
                  (t) =>
                    t.parentId === ctx.goalId &&
                    t.planPractice === p.code &&
                    t.periodStart >= wi.weekStart &&
                    t.periodStart <= wi.weekEnd,
                ).length,
              })),
            });
          }
          return {
            goalId: ctx.goalId,
            goalTitle: state.highLevelTasks.find((t) => t.id === ctx.goalId)?.title ?? '',
            planName: ctx.plan.name,
            weeks: weeks.sort((a, b) => a.planWeek - b.planWeek),
          };
        });

      const planNote = buildPlanGoalsNote(planGoalNotes, user.language);

      const userMsg = `高层级目标：
${JSON.stringify(state.highLevelTasks.map((t) => ({ id: t.id, level: t.level, title: t.title, periodStart: t.periodStart, periodEnd: t.periodEnd })), null, 2)}

已有日程安排（不得修改）：
${JSON.stringify(state.existingDayTasks.filter((t) => t.source === 1).map((t) => ({ date: t.periodStart, startTime: t.startTime, endTime: t.endTime, title: t.title })), null, 2)}${planNote}

请为 ${state.windowStart} 到 ${state.windowEnd} 这段时间生成合理的日级别任务安排。仅输出 JSON 数组，不要有其他文字。`;

      try {
        const response = await this.llmService.llm.invoke([
          new SystemMessage(systemPrompt),
          new HumanMessage(userMsg),
        ]);
        const content = typeof response.content === 'string' ? response.content : '';
        const jsonMatch = content.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          const tasks: Partial<Task>[] = JSON.parse(jsonMatch[0]).map((t: Record<string, unknown>) => ({
            userId: state.userId,
            level: 4,
            title: String(t.title || ''),
            periodStart: String(t.period_start || ''),
            periodEnd: String(t.period_start || ''),
            startTime: (t.start_time as string) || null,
            endTime: (t.end_time as string) || null,
            estimatedDurationMin: typeof t.estimated_duration_min === 'number' ? t.estimated_duration_min : null,
            parentId: (t.parent_id as string) || null,
            planPractice: (t.practice as string) || null,
            source: 3,
            status: 1,
          }));
          return { generatedTasks: tasks };
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return { error: `LLM 调用失败: ${message}`, generatedTasks: [] };
      }
      return { generatedTasks: [] };
    };
```

同时在 `batch-compute.service.ts` imports 段加（在 `import { buildScheduleSystemPrompt } from './schedule-prompt';` 行改为）：

```typescript
import { buildScheduleSystemPrompt, buildPlanGoalsNote } from './schedule-prompt';
```

- [ ] **Step 4: 运行 — 预期 GREEN**

```bash
npx vitest run src/batch-compute/schedule-prompt.spec.ts
npx vitest run src/batch-compute/batch-compute.service.spec.ts
```

预期：schedule-prompt.spec.ts 全部通过（含原有用例逐字不变断言）；service.spec.ts 原有用例全部通过，6.2 中 `卸载方案后按普通目标排` 仍通过（`planNote` 为空，消息无变化）。

- [ ] **Step 5: 提交**

```bash
git add backend/src/batch-compute/schedule-prompt.ts \
        backend/src/batch-compute/schedule-prompt.spec.ts \
        backend/src/batch-compute/batch-compute.service.ts
git commit -m "$(cat <<'EOF'
拆解方案：夜间排期向模型附方案周练习信息，提取 practice 字段

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 6.4: 写入阶段——同一目标同一天不重复（所有目标）、按方案的检查和每周次数上限、按方案填标题/时长/备注、两类丢弃记日志

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.ts` — imports 段加 `findPractice`、`practiceTaskFields`；`writeTasks` 节点完整替换
- Test: `backend/src/batch-compute/batch-compute.service.spec.ts`（新增 `describe` 块）

**Interfaces:**
- Consumes（Task 3.5 产出）:
  - `findPractice(plan: GoalPlan, code: string): PracticeRef | null`
    - `PracticeRef = { stageIndex: number; stage: GoalPlanStage; practice: GoalPlanPractice }`（stageIndex 0-based）
  - `practiceTaskFields(plan: GoalPlan, code: string): PracticeTaskFields | null`
    - `PracticeTaskFields = { title: string; estimatedDurationMin: number; description: string; planPractice: string }`
  - 两者均来自 `backend/src/plugins/goal-plans/plan-tasks.ts`
- Consumes: `PlanGoalContext.days[*].stageIndex`（来自 Task 6.2）、`Task.planPractice`（来自 Task 1.1）

---

- [ ] **Step 1: 写失败测试**

在 `batch-compute.service.spec.ts` 末尾（Task 6.2 `describe` 块之后）追加：

```typescript
describe.skipIf(!ds)('夜间排期：写入阶段方案检查（Task 6.4）', () => {
  let g4UserId: string;
  let fakeCatalog: { usableFor: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    g4UserId = String(
      (await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('g4@example.com', 'h') RETURNING id`))[0].id,
    );
    fakeCatalog = { usableFor: vi.fn().mockResolvedValue(null) };
  });

  // ── 辅助 ────────────────────────────────────────────────────────────────────

  const insertGoalForPlan = async (planId: string, startStage: number, startedOn: string) =>
    String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, plan_id, plan_start_stage, plan_started_on)
           VALUES ($1, 2, '方案目标', $5, $5, 1, 1, $2, $3, $4) RETURNING id`,
          [g4UserId, planId, startStage, startedOn, DAY],
        )
      )[0].id,
    );

  const insertPlanSubtask = async (parentId: string, date: string, practice: string) =>
    String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, parent_id, plan_practice)
           VALUES ($1, 4, '练习子任务', $3, $3, 1, 1, $2, $4) RETURNING id`,
          [g4UserId, parentId, date, practice],
        )
      )[0].id,
    );

  const insertManualChild = async (parentId: string, date: string) =>
    ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, parent_id)
       VALUES ($1, 4, '手动子任务', $3, $3, 1, 1, $2)`,
      [g4UserId, parentId, date],
    );

  const insertNormalGoal = async () =>
    String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status)
           VALUES ($1, 2, '普通目标', $2, $2, 1, 1) RETURNING id`,
          [g4UserId, DAY],
        )
      )[0].id,
    );

  const makeSvcWithPlan = (goalId: string, planOutput: Partial<Task>[]) => {
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify(
            planOutput.map((t) => ({
              title: t.title,
              period_start: t.periodStart,
              start_time: t.startTime,
              end_time: t.endTime,
              estimated_duration_min: t.estimatedDurationMin,
              parent_id: t.parentId ?? goalId,
              practice: (t as never as { practice?: string }).practice ?? null,
              level: 4,
            })),
          ),
        }),
      },
    };
    return new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
  };

  const writtenRows = async () =>
    ds!.query(
      `SELECT plan_practice, title, estimated_duration_min, description FROM tasks
       WHERE user_id = $1 AND level = 4 AND source = 3`,
      [g4UserId],
    );

  // ── 同一目标同一天不重复 ───────────────────────────────────────────────────

  it('同一目标同一天已有子任务被丢弃，另一目标不受影响', async () => {
    const goalA = await insertGoalForPlan('plan-test', 1, DAY);
    const goalB = await insertNormalGoal();
    // goalA 在 DAY 已有手动子任务
    await insertManualChild(goalA, DAY);

    // LLM 为 goalA 和 goalB 各在 DAY 生成一条
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: 'A练习', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalA, practice: 's1-read', level: 4 },
            { title: 'B任务', period_start: DAY, start_time: '08:00', end_time: '09:00',
              estimated_duration_min: 60, parent_id: goalB, practice: null, level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    const rows = await writtenRows();
    // goalA 被丢弃（同一目标同一天已有），goalB 写入
    expect(rows.some((r: { title: string }) => r.title === 'A练习')).toBe(false);
    expect(rows.some((r: { title: string }) => r.title === 'B任务')).toBe(true);
  });

  it('丢弃同一目标同一天任务时记日志 "同一目标同一天已有任务，丢弃 N 个"', async () => {
    const goalA = await insertGoalForPlan('plan-test', 1, DAY);
    await insertManualChild(goalA, DAY);

    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((msg: unknown) => void lines.push(String(msg)));

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalA, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    expect(lines.some((l) => l.includes('同一目标同一天已有任务') && l.includes('1 个'))).toBe(true);
  });

  // ── 按方案检查：阶段不符被丢弃 ──────────────────────────────────────────────

  it('练习不属于当天阶段被丢弃（s1-read 属于阶段 0，startStage=2 时窗口内为阶段 1）', async () => {
    // startStage=2：窗口内全是第二阶段（stageIndex=1），s1-read 属于 stageIndex=0 → 丢弃
    const goalId = await insertGoalForPlan('plan-test', 2, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    expect((await writtenRows()).length).toBe(0);
  });

  // ── 按方案检查：每周次数上限 ────────────────────────────────────────────────

  it('每周次数超了被丢弃（s1-read 每周 3 次，本周已有 3 条）', async () => {
    // startStage=1，startedOn=DAY：DAY 属于 stageIndex=0，planWeek=1
    const goalId = await insertGoalForPlan('plan-test', 1, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    // 预先插入 3 条本周的 s1-read（满额）
    await insertPlanSubtask(goalId, DAY, 's1-read');
    await insertPlanSubtask(goalId, DAY, 's1-read');
    await insertPlanSubtask(goalId, DAY, 's1-read');

    // LLM 再生成 1 条 s1-read
    // 生成任务放在已有子任务的后一天：避开"同一目标同一天已有子任务"那道检查，才测得到每周次数
    const afterDAY = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10); // DAY + 1，仍在方案第 1 周
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读', period_start: afterDAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    // 本周已有 3 条（source=1），新生成 0 条（source=3）
    const newRows = await writtenRows();
    expect(newRows.length).toBe(0);
  });

  it('删掉一条后同一方案周能补上（本周已有 2 条，次数上限 3，模型生成 1 条 → 写入）', async () => {
    const goalId = await insertGoalForPlan('plan-test', 1, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    // 本周已有 2 条 s1-read（比 timesPerWeek=3 少 1）
    await insertPlanSubtask(goalId, DAY, 's1-read');
    await insertPlanSubtask(goalId, DAY, 's1-read');

    // 生成任务放在已有子任务的后一天：避开"同一目标同一天已有子任务"那道检查，才测得到每周次数
    const afterDAY = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10); // DAY + 1，仍在方案第 1 周
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读', period_start: afterDAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    expect((await writtenRows()).length).toBe(1);
  });

  // ── 按方案填写 ───────────────────────────────────────────────────────────────

  it('通过检查的方案任务：title/estimatedDurationMin/description/planPractice 来自方案原文', async () => {
    // s2-speak: title='演讲练习', minutes=30，来自 FAKE_PLAN.stages[1]
    const goalId = await insertGoalForPlan('plan-test', 2, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            // 模型给的 title 和时长会被方案覆盖
            { title: '随便标题', period_start: DAY, start_time: '07:00', end_time: '08:00',
              estimated_duration_min: 999, parent_id: goalId, practice: 's2-speak', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    const rows = await writtenRows();
    expect(rows).toHaveLength(1);
    const row = rows[0] as { plan_practice: string; title: string; estimated_duration_min: number; description: string };
    expect(row.plan_practice).toBe('s2-speak');
    expect(row.title).toBe('演讲练习');              // 来自方案，不是模型给的
    expect(row.estimated_duration_min).toBe(30);    // 来自方案 minutes，不是 999
    expect(row.description).toContain('怎么做2');   // 来自方案 howTo
    expect(row.description).toContain('来源：《测试方案》· 第二阶段');
  });

  // ── 丢弃日志（两类） ─────────────────────────────────────────────────────────

  it('两类丢弃各写一条日志', async () => {
    const goalA = await insertGoalForPlan('plan-test', 1, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);
    // goalA 在 DAY 已有手动子任务 → droppedSameGoalDay
    await insertManualChild(goalA, DAY);
    // goalA 本周 s1-read 已满 → droppedPlan（需要 another day 的任务在同一周）
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await insertPlanSubtask(goalA, tomorrow, 's1-read');
    await insertPlanSubtask(goalA, tomorrow, 's1-read');
    await insertPlanSubtask(goalA, tomorrow, 's1-read');

    const afterTomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            // 被 droppedSameGoalDay：goalA 在 DAY 已有子任务
            { title: '朗读A', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalA, practice: 's1-read', level: 4 },
            // 被 droppedPlan：本周次数超了
            { title: '朗读B', period_start: afterTomorrow, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalA, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((msg: unknown) => void lines.push(String(msg)));

    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    expect(lines.some((l) => l.includes('同一目标同一天已有任务') && l.includes('1 个'))).toBe(true);
    expect(lines.some((l) => l.includes('不符合方案') && l.includes('1 个'))).toBe(true);
  });
});
```

- [ ] **Step 2: 运行 — 预期 RED**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend
npx vitest run src/batch-compute/batch-compute.service.spec.ts
```

预期失败：多个新增用例失败——任务没被丢弃、日志没有对应文字、方案字段未被填写。

- [ ] **Step 3: 最小实现**

**（a）`backend/src/batch-compute/batch-compute.service.ts` — imports 段加 `findPractice`、`practiceTaskFields`**

在 `import { planDayPosition } from '../plugins/goal-plans/plan-tasks';` 行改为：

```typescript
import { planDayPosition, findPractice, practiceTaskFields } from '../plugins/goal-plans/plan-tasks';
```

**（b）`backend/src/batch-compute/batch-compute.service.ts` — `writeTasks` 节点（第 194–221 行）完整替换**

```typescript
    const writeTasks = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      let created = 0;

      // 检查 1：已有系统/手动任务的日子整天不动
      const manualSlots = buildManualSlots(state.existingDayTasks);
      const plannedDays = buildPlannedDays(state.existingDayTasks);
      let skipped = 0;
      let droppedPlanned = 0;

      // 检查 2 准备：同一目标同一天已有子任务 → 丢弃（对所有目标）
      // 以运行开始时的 existingDayTasks 为准；本次循环内不更新
      const existingChildDays = new Set<string>();
      for (const t of state.existingDayTasks) {
        if (t.parentId) existingChildDays.add(`${t.parentId}|${t.periodStart}`);
      }
      let droppedSameGoalDay = 0;

      // 检查 3 准备：方案目标检查
      const planGoalMap = new Map(state.planGoals.map((ctx) => [ctx.goalId, ctx]));
      // 本次运行写入计数 key: `${goalId}|${planWeek}|${practiceCode}`
      const writtenThisRun = new Map<string, number>();
      let droppedPlan = 0;

      for (const taskData of state.generatedTasks) {
        if (!taskData.periodStart || !taskData.title) continue;

        // ── 检查 1a：已排好的日子 ─────────────────────────────────────────────
        if (plannedDays.has(taskData.periodStart)) {
          droppedPlanned++;
          continue;
        }

        // ── 检查 1b：与手动任务时间重叠 ──────────────────────────────────────
        if (overlapsManual(manualSlots, taskData.periodStart, taskData.startTime, taskData.endTime)) {
          skipped++;
          continue;
        }

        // ── 检查 2：同一目标同一天已有子任务 ──────────────────────────────────
        if (taskData.parentId && existingChildDays.has(`${taskData.parentId}|${taskData.periodStart}`)) {
          droppedSameGoalDay++;
          continue;
        }

        // ── 检查 3：方案目标专属检查 ─────────────────────────────────────────
        if (taskData.parentId) {
          const ctx = planGoalMap.get(taskData.parentId);
          if (ctx) {
            // 3a：方案已结束
            if (ctx.ended) {
              droppedPlan++;
              continue;
            }

            // 3b：这一天不在方案的 active 范围内
            const dayPos = ctx.days.find((d) => d.date === taskData.periodStart);
            if (!dayPos) {
              droppedPlan++;
              continue;
            }

            // 3c：practice 字段必须存在且属于当天阶段
            const practice = taskData.planPractice;
            if (!practice) {
              droppedPlan++;
              continue;
            }
            const ref = findPractice(ctx.plan, practice);
            if (!ref || ref.stageIndex !== dayPos.stageIndex) {
              droppedPlan++;
              continue;
            }

            // 3d：每项练习每方案周不超过 timesPerWeek（已有数 + 本次已写数）
            const weekKey = `${ctx.goalId}|${dayPos.planWeek}|${practice}`;
            const existingCount = state.existingDayTasks.filter(
              (t) =>
                t.parentId === ctx.goalId &&
                t.planPractice === practice &&
                t.periodStart >= dayPos.weekStart &&
                t.periodStart <= dayPos.weekEnd,
            ).length;
            const writtenCount = writtenThisRun.get(weekKey) ?? 0;
            if (existingCount + writtenCount >= ref.practice.timesPerWeek) {
              droppedPlan++;
              continue;
            }

            // 通过：按方案填写 title/estimatedDurationMin/description/planPractice
            const fields = practiceTaskFields(ctx.plan, practice)!;
            taskData.title = fields.title;
            taskData.estimatedDurationMin = fields.estimatedDurationMin;
            taskData.description = fields.description;
            taskData.planPractice = fields.planPractice;

            writtenThisRun.set(weekKey, writtenCount + 1);
          }
        }

        await this.taskRepo.save(this.taskRepo.create(taskData));
        created++;
      }

      if (droppedPlanned > 0)
        this.logger.log(`用户 ${state.userId}：丢弃 ${droppedPlanned} 个落在已排好日子上的生成任务`);
      if (skipped > 0)
        this.logger.log(`用户 ${state.userId}：跳过 ${skipped} 个与手动日程时间重叠的生成任务`);
      if (droppedSameGoalDay > 0)
        this.logger.log(`用户 ${state.userId}：同一目标同一天已有任务，丢弃 ${droppedSameGoalDay} 个`);
      if (droppedPlan > 0)
        this.logger.log(`用户 ${state.userId}：不符合方案，丢弃 ${droppedPlan} 个`);

      return { tasksCreated: created, tasksUpdated: 0 };
    };
```

- [ ] **Step 4: 运行 — 预期 GREEN**

```bash
npx vitest run src/batch-compute/batch-compute.service.spec.ts
```

预期：所有 Task 6.4 新增用例通过；Task 6.2 中 `方案排完后不再补` 和 `从第二阶段起步` 也变绿；原有全部用例仍通过。最终运行：

```bash
npx vitest run src/batch-compute/
```

预期：`batch-compute.service.spec.ts`、`schedule-prompt.spec.ts`、`planned-days.spec.ts`、`manual-task-conflict.spec.ts` 全部通过。

- [ ] **Step 5: 提交**

```bash
git add backend/src/batch-compute/batch-compute.service.ts \
        backend/src/batch-compute/batch-compute.service.spec.ts
git commit -m "$(cat <<'EOF'
拆解方案：写入阶段加方案检查、按方案填任务内容、两类丢弃日志

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 7.1 插件列表页和详情页的"方案"标签

对照 design.md 线框 [F1] 编号 1：方案类插件（`kind == 'plan'`）在列表页每行和详情页标题下方，以和"需要连接账号"相同的胶囊样式（`AppText.micro`、`textWeak`）显示"方案"标签。

**Files:**
- Modify: `frontend/lib/models/plugin.dart`（`PluginSummary` 加 `kind`、`isPlan`、`copyWith` 更新）
- Modify: `frontend/lib/l10n/app_zh.arb`（加 `pluginKindPlan`）
- Modify: `frontend/lib/l10n/app_en.arb`（加 `pluginKindPlan`）
- Modify: `frontend/lib/pages/plugins/plugin_list_page.dart`（列表行加方案标签）
- Modify: `frontend/lib/pages/plugins/plugin_detail_page.dart`（详情页标题下加方案标签）
- Modify: `frontend/test/plugin_catalog_pages_test.dart`（新增用例，更新 `makePluginSummary`/`makeDetailJson`）

**Interfaces:**
- Consumes: `AppText.micro`、`AppColors.textWeak`、`AppColors.subtle`、`AppRadius.full`（已有）；`AppLocalizations.pluginKindPlan`（新增）
- Produces: `PluginSummary.kind: String`、`PluginSummary.isPlan: bool`、ARB 键 `pluginKindPlan`

---

- [ ] **Step 1：写失败的 widget 测试（新增到 `plugin_catalog_pages_test.dart`）**

在 `makePluginSummary` 函数签名中加 `kind` 参数（默认 `'plugin'`），在 `makeDetailJson` 中加 `'kind'` 字段，并在 `main()` 末尾追加两组新用例。找到现有文件的以下片段：

```dart
PluginSummary makePluginSummary({
  String id = 'ai-news',
  String name = '每日AI新闻',
  String intro = '每天精选 AI 资讯',
  bool needsAccount = false,
  bool installed = false,
}) =>
    PluginSummary(
      id: id,
      name: name,
      intro: intro,
      icon: _testIcon,
      needsAccount: needsAccount,
      hasDailyCard: true,
      installed: installed,
    );

Map<String, dynamic> makeDetailJson({bool installed = false}) => {
  'id': 'ai-news',
  'name': '每日AI新闻',
  'intro': '每天精选 AI 资讯',
  'icon': {'glyph': '📰', 'color': '#F59E0B'},
  'needsAccount': false,
  'hasDailyCard': true,
  'installed': installed,
  'description': '每天用 AI 为你精选最新的人工智能资讯。',
  'dataLocation': '摘要存在你的账号里，原文在各新闻网站上。',
  'willDo': ['查看今日 AI 新闻'],
  'cannotDo': ['访问你的任务', '读取聊天记录'],
};
```

改成：

```dart
PluginSummary makePluginSummary({
  String id = 'ai-news',
  String name = '每日AI新闻',
  String intro = '每天精选 AI 资讯',
  bool needsAccount = false,
  bool installed = false,
  String kind = 'plugin',
}) =>
    PluginSummary(
      id: id,
      name: name,
      intro: intro,
      icon: _testIcon,
      needsAccount: needsAccount,
      hasDailyCard: true,
      installed: installed,
      kind: kind,
    );

Map<String, dynamic> makeDetailJson({bool installed = false, String kind = 'plugin'}) => {
  'id': 'ai-news',
  'name': '每日AI新闻',
  'intro': '每天精选 AI 资讯',
  'icon': {'glyph': '📰', 'color': '#F59E0B'},
  'needsAccount': false,
  'hasDailyCard': true,
  'installed': installed,
  'kind': kind,
  'description': '每天用 AI 为你精选最新的人工智能资讯。',
  'dataLocation': '摘要存在你的账号里，原文在各新闻网站上。',
  'willDo': ['查看今日 AI 新闻'],
  'cannotDo': ['访问你的任务', '读取聊天记录'],
};
```

然后在 `main()` 末尾、最后一个 `}` 之前追加（作为 `main` 函数体里的新 group）：

```dart
  // ——— 方案标签 ———

  group('方案标签', () {
    testWidgets('列表页：kind=plan 时显示"方案"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(kind: 'plan', name: '表达力 12 周')]);
      expect(find.text('方案'), findsOneWidget);
      expect(find.text('表达力 12 周'), findsOneWidget);
    });

    testWidgets('列表页：kind=plugin 时不显示"方案"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(kind: 'plugin')]);
      expect(find.text('方案'), findsNothing);
    });

    testWidgets('详情页：kind=plan 时标题下方显示"方案"标签', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(kind: 'plan', name: '表达力 12 周')],
        detailJson: makeDetailJson(kind: 'plan'),
      );
      expect(find.text('方案'), findsOneWidget);
    });

    testWidgets('详情页：kind=plugin 时不显示"方案"标签', (tester) async {
      await pumpDetail(tester, [makePluginSummary(kind: 'plugin')]);
      expect(find.text('方案'), findsNothing);
    });

    testWidgets('英文界面：kind=plan 列表页显示 Plan 标签', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpList(
        tester,
        [makePluginSummary(kind: 'plan', name: 'Expression 12W')],
        locale: testEn,
      );
      expect(find.text('Plan'), findsOneWidget);
    });
  });
```

注意：`pumpList` 和 `pumpDetail` 现在分别定义在 `group('PluginListPage', ...)` 和 `group('PluginDetailPage', ...)` 的回调里，**不在** `main()` 作用域，新 group 直接引用会编译失败（`'pumpList' isn't defined`）。**先把这两个函数从各自的 group 回调里移到 `main()` 函数体顶部**（第一个 `setUp` 之前），原来两个 group 里的测试照样能用它们，再追加下面的新 group。

- [ ] **Step 2：运行看失败**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend && flutter test test/plugin_catalog_pages_test.dart
```

预期失败：编译错误——`PluginSummary` 构造函数没有 `kind` 参数（`Error: No named parameter with the name 'kind'.`）。

- [ ] **Step 3：在 ARB 文件中加 `pluginKindPlan` 键**

`frontend/lib/l10n/app_zh.arb` 在 `"pluginNeedsAccount": "需要连接账号",` 之后、`"pluginDataLocation"` 之前插入（即紧跟 `pluginNeedsAccount` 下方）：

原文（约第 530–531 行）：
```json
  "pluginNeedsAccount": "需要连接账号",
  "pluginDataLocation": "数据存在哪",
```

改为：
```json
  "pluginNeedsAccount": "需要连接账号",
  "pluginKindPlan": "方案",
  "pluginDataLocation": "数据存在哪",
```

`frontend/lib/l10n/app_en.arb` 同一位置：

原文：
```json
  "pluginNeedsAccount": "Requires connecting an account",
  "pluginDataLocation": "Where your data is stored",
```

改为：
```json
  "pluginNeedsAccount": "Requires connecting an account",
  "pluginKindPlan": "Plan",
  "pluginDataLocation": "Where your data is stored",
```

然后生成本地化文件：

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend && flutter gen-l10n
```

预期：无错误，`lib/l10n/app_localizations_zh.dart` 和 `app_localizations_en.dart` 中出现 `pluginKindPlan` getter。

- [ ] **Step 4：给 `PluginSummary` 加 `kind` 字段**

`frontend/lib/models/plugin.dart` 中找到 `PluginSummary` 类：

原文（`class PluginSummary` 的字段和构造函数部分，约第 36–78 行）：

```dart
/// 目录里的一行摘要
class PluginSummary {
  final String id, name, intro;
  final PluginIcon icon;
  final bool needsAccount, hasDailyCard, installed;
  final String? serviceName;
  final PluginConnection? connection;

  const PluginSummary({
    required this.id,
    required this.name,
    required this.intro,
    required this.icon,
    required this.needsAccount,
    required this.hasDailyCard,
    required this.installed,
    this.serviceName,
    this.connection,
  });

  factory PluginSummary.fromJson(Map<String, dynamic> json) => PluginSummary(
        id: json['id'] as String,
        name: json['name'] as String,
        intro: json['intro'] as String,
        icon: PluginIcon.fromJson(json['icon'] as Map<String, dynamic>),
        needsAccount: json['needsAccount'] as bool? ?? false,
        hasDailyCard: json['hasDailyCard'] as bool? ?? false,
        installed: json['installed'] as bool? ?? false,
        serviceName: json['serviceName'] as String?,
        connection: PluginConnection.fromString(json['connection'] as String?),
      );

  /// 只改 installed，其他字段原样保留
  PluginSummary copyWith({bool? installed}) => PluginSummary(
        id: id,
        name: name,
        intro: intro,
        icon: icon,
        needsAccount: needsAccount,
        hasDailyCard: hasDailyCard,
        installed: installed ?? this.installed,
        serviceName: serviceName,
        connection: connection,
      );
}
```

改为：

```dart
/// 目录里的一行摘要
class PluginSummary {
  final String id, name, intro;
  final PluginIcon icon;
  final bool needsAccount, hasDailyCard, installed;
  final String? serviceName;
  final PluginConnection? connection;
  final String kind;

  const PluginSummary({
    required this.id,
    required this.name,
    required this.intro,
    required this.icon,
    required this.needsAccount,
    required this.hasDailyCard,
    required this.installed,
    this.serviceName,
    this.connection,
    this.kind = 'plugin',
  });

  bool get isPlan => kind == 'plan';

  factory PluginSummary.fromJson(Map<String, dynamic> json) => PluginSummary(
        id: json['id'] as String,
        name: json['name'] as String,
        intro: json['intro'] as String,
        icon: PluginIcon.fromJson(json['icon'] as Map<String, dynamic>),
        needsAccount: json['needsAccount'] as bool? ?? false,
        hasDailyCard: json['hasDailyCard'] as bool? ?? false,
        installed: json['installed'] as bool? ?? false,
        serviceName: json['serviceName'] as String?,
        connection: PluginConnection.fromString(json['connection'] as String?),
        kind: json['kind'] as String? ?? 'plugin',
      );

  /// 只改 installed，其他字段原样保留
  PluginSummary copyWith({bool? installed}) => PluginSummary(
        id: id,
        name: name,
        intro: intro,
        icon: icon,
        needsAccount: needsAccount,
        hasDailyCard: hasDailyCard,
        installed: installed ?? this.installed,
        serviceName: serviceName,
        connection: connection,
        kind: kind,
      );
}
```

- [ ] **Step 5：在列表页加方案标签**

`frontend/lib/pages/plugins/plugin_list_page.dart`，找到 trailing 的 Row 中判断 `needsAccount` 的 Container：

原文（约第 48–54 行）：
```dart
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (plugin.needsAccount)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                      child: Text(l.pluginNeedsAccount, style: AppText.micro.copyWith(color: c.textWeak)),
                    ),
```

改为：
```dart
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (plugin.isPlan)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                      child: Text(l.pluginKindPlan, style: AppText.micro.copyWith(color: c.textWeak)),
                    ),
                  if (plugin.needsAccount)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                      child: Text(l.pluginNeedsAccount, style: AppText.micro.copyWith(color: c.textWeak)),
                    ),
```

（`if (plugin.isPlan)` 块新增，插在 `if (plugin.needsAccount)` 之前；后面的 `if (plugin.needsAccount && plugin.connection != null)` 等不变）

- [ ] **Step 6：在详情页标题下加方案标签**

`frontend/lib/pages/plugins/plugin_detail_page.dart`，找到插件头部 Column 中 intro 文字之后、`if (needsAccount)` 之前的位置：

原文（约第 180–184 行）：
```dart
                      Text(detail.summary.intro, style: AppText.caption.copyWith(color: c.textSecondary)),
                      if (needsAccount) ...[
```

改为：
```dart
                      Text(detail.summary.intro, style: AppText.caption.copyWith(color: c.textSecondary)),
                      if (detail.summary.isPlan) ...[
                        const SizedBox(height: 4),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                          child: Text(l.pluginKindPlan, style: AppText.micro.copyWith(color: c.textWeak)),
                        ),
                      ],
                      if (needsAccount) ...[
```

（`l` 变量已在 `build` 方法顶部定义为 `context.l10n`，直接可用）

- [ ] **Step 7：运行测试**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend && flutter test test/plugin_catalog_pages_test.dart
```

预期：全部通过，包括原有用例和新增的方案标签用例。

- [ ] **Step 8：静态检查**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend && dart analyze --no-fatal-warnings
```

预期：无 error，warning 数量不增加。

- [ ] **Step 9：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制 && git add \
  frontend/lib/models/plugin.dart \
  frontend/lib/l10n/app_zh.arb \
  frontend/lib/l10n/app_en.arb \
  frontend/lib/l10n/app_localizations_zh.dart \
  frontend/lib/l10n/app_localizations_en.dart \
  frontend/lib/l10n/app_localizations.dart \
  frontend/lib/pages/plugins/plugin_list_page.dart \
  frontend/lib/pages/plugins/plugin_detail_page.dart \
  frontend/test/plugin_catalog_pages_test.dart
git commit -m "$(cat <<'EOF'
拆解方案：插件列表页和详情页显示"方案"标签

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 7.2 任务详情页备注链接可点

对照 design.md 线框 [F2] 编号 2：备注里 `https://` 开头的地址以 `primary` 色加下划线显示，点击后调用 `openLinkOrToast`；`http://` 及其他文字原样显示，不可点。

**Files:**
- Create: `frontend/lib/widgets/notes_text.dart`
- Modify: `frontend/lib/pages/calendar/task_detail_page.dart`（约第 244 行）
- Create: `frontend/test/task_detail_notes_link_test.dart`

**Interfaces:**
- Consumes: `LinkOpener`（`services/link_opener.dart`）、`openLinkOrToast`、`linkOpenerProvider`；`AppColors.primary`（`context.colors.primary`）
- Produces: `class NotesText extends ConsumerWidget`（`frontend/lib/widgets/notes_text.dart`）

---

- [ ] **Step 1：写失败测试**

新建 `frontend/test/task_detail_notes_link_test.dart`：

```dart
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/widgets/notes_text.dart';
import 'support/l10n_host.dart';

void main() {
  Widget buildApp(String notes, {LinkOpener? opener}) {
    final effectiveOpener = opener ?? LinkOpener();
    return ProviderScope(
      overrides: [linkOpenerProvider.overrideWithValue(effectiveOpener)],
      child: testMaterialApp(
        home: Scaffold(body: Padding(
          padding: const EdgeInsets.all(16),
          child: NotesText(notes),
        )),
      ),
    );
  }

  group('NotesText', () {
    testWidgets('https:// 链接有 TapGestureRecognizer，调用 openLinkOrToast', (tester) async {
      bool launched = false;
      final fakeOpener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async {
          launched = true;
          return true;
        },
      );
      const url = 'https://www.ted.com/talks/example';
      const notes = '先做腹式呼吸。$url\n来源：表达力 12 周';

      await tester.pumpWidget(buildApp(notes, opener: fakeOpener));
      await tester.pumpAndSettle();

      // 找包含 https:// 链接的 RichText
      final richTextFinder = find.byWidgetPredicate((w) {
        if (w is! RichText) return false;
        final root = w.text as TextSpan;
        return (root.children ?? []).any(
          (s) => s is TextSpan && (s.text?.startsWith('https://') == true),
        );
      });
      expect(richTextFinder, findsOneWidget, reason: '应找到含 https 链接的 RichText');

      final richText = tester.widget<RichText>(richTextFinder);
      final root = richText.text as TextSpan;
      final httpsSpan = (root.children ?? [])
          .whereType<TextSpan>()
          .firstWhere((s) => s.text?.startsWith('https://') == true);

      expect(httpsSpan.recognizer, isNotNull, reason: 'https 链接应有 recognizer');
      expect(httpsSpan.style?.color, isNotNull, reason: 'https 链接应有颜色');
      expect(httpsSpan.style?.decoration, TextDecoration.underline,
          reason: 'https 链接应有下划线');

      (httpsSpan.recognizer as TapGestureRecognizer).onTap!();
      await tester.pump();

      expect(launched, isTrue, reason: 'tap 后应调用 LinkOpener.open');
    });

    testWidgets('http:// 地址按普通文字显示，无 TapGestureRecognizer', (tester) async {
      bool launched = false;
      final fakeOpener = LinkOpener(
        launch: (uri, {mode = LaunchMode.platformDefault}) async {
          launched = true;
          return true;
        },
      );
      const notes = 'http://example.com 普通文字';

      await tester.pumpWidget(buildApp(notes, opener: fakeOpener));
      await tester.pumpAndSettle();

      // 找到 RichText（http 不被正则匹配，整体为单个普通 TextSpan）
      final richTextFinder = find.byWidgetPredicate((w) {
        if (w is! RichText) return false;
        return w.text.toPlainText().contains('http://example.com');
      });
      expect(richTextFinder, findsOneWidget);

      final richText = tester.widget<RichText>(richTextFinder);

      void assertNoRecognizer(InlineSpan span) {
        if (span is TextSpan) {
          expect(span.recognizer, isNull,
              reason: 'http:// 文字不应有 recognizer，text=${span.text}');
          for (final child in span.children ?? []) {
            assertNoRecognizer(child);
          }
        }
      }

      assertNoRecognizer(richText.text);
      expect(launched, isFalse);
    });

    testWidgets('不含 URL 的纯文字正常渲染', (tester) async {
      const notes = '先做 3 分钟腹式呼吸，然后对着镜子练习。';
      await tester.pumpWidget(buildApp(notes));
      await tester.pumpAndSettle();

      final richTextFinder = find.byWidgetPredicate(
        (w) => w is RichText && w.text.toPlainText().contains('腹式呼吸'),
      );
      expect(richTextFinder, findsOneWidget);

      final richText = tester.widget<RichText>(richTextFinder);
      final root = richText.text as TextSpan;
      // 纯文字：要么 children 为空，要么只有无 recognizer 的 span
      if (root.children != null) {
        for (final c in root.children!) {
          if (c is TextSpan) {
            expect(c.recognizer, isNull);
          }
        }
      } else {
        expect(root.recognizer, isNull);
      }
    });
  });
}
```

- [ ] **Step 2：运行看失败**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend && flutter test test/task_detail_notes_link_test.dart
```

预期失败：编译错误——`package:mysecretary/widgets/notes_text.dart` 不存在（`Error: 'notes_text.dart' not found.`）。

- [ ] **Step 3：创建 `NotesText` 组件**

新建 `frontend/lib/widgets/notes_text.dart`：

```dart
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../services/link_opener.dart';
import '../theme/app_theme.dart';

/// 把文字里的 https:// 链接渲染成可点击的彩色下划线，其余文字原样。
/// http:// 和其他非 https 内容不可点。
class NotesText extends ConsumerWidget {
  const NotesText(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final defaultStyle = DefaultTextStyle.of(context).style;
    final linkStyle = defaultStyle.copyWith(
      color: c.primary,
      decoration: TextDecoration.underline,
      decorationColor: c.primary,
    );

    final spans = <TextSpan>[];
    int start = 0;
    final regex = RegExp(r'https://\S+');

    for (final match in regex.allMatches(text)) {
      if (match.start > start) {
        spans.add(TextSpan(text: text.substring(start, match.start)));
      }
      final url = match.group(0)!;
      spans.add(TextSpan(
        text: url,
        style: linkStyle,
        recognizer: TapGestureRecognizer()
          ..onTap = () => openLinkOrToast(context, ref, url),
      ));
      start = match.end;
    }
    if (start < text.length) {
      spans.add(TextSpan(text: text.substring(start)));
    }

    return RichText(
      text: TextSpan(
        style: defaultStyle,
        children: spans.isEmpty
            ? [TextSpan(text: text)]
            : spans,
      ),
    );
  }
}
```

- [ ] **Step 4：在任务详情页用 `NotesText` 替换 `Text`**

`frontend/lib/pages/calendar/task_detail_page.dart`，在文件顶部 import 区加：

```dart
import '../../widgets/notes_text.dart';
```

然后找到备注区（约第 240–244 行）：

原文：
```dart
        if (task.description != null && task.description!.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text(l.taskDetailNotes, style: AppText.caption.copyWith(color: c.textWeak)),
          const SizedBox(height: 8),
          Text(task.description!),
        ],
```

改为：
```dart
        if (task.description != null && task.description!.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text(l.taskDetailNotes, style: AppText.caption.copyWith(color: c.textWeak)),
          const SizedBox(height: 8),
          NotesText(task.description!),
        ],
```

- [ ] **Step 5：运行测试**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend && flutter test test/task_detail_notes_link_test.dart
```

预期：3 个用例全部通过。

- [ ] **Step 6：静态检查**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend && dart analyze --no-fatal-warnings
```

预期：无 error。

- [ ] **Step 7：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制 && git add \
  frontend/lib/widgets/notes_text.dart \
  frontend/lib/pages/calendar/task_detail_page.dart \
  frontend/test/task_detail_notes_link_test.dart
git commit -m "$(cat <<'EOF'
拆解方案：任务详情页备注里 https 链接可点

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 8.1 基线文档 prd.md、arch.md

**Files:**
- Modify: `openspec/prd.md`
- Modify: `openspec/arch.md`

**验证命令（来自 tasks.md）：**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
grep -n "拆解方案" openspec/prd.md openspec/arch.md
grep -n "还没开始做" openspec/prd.md
```

预期：前两个命令各有至少一条结果；最后一个命令无输出。

---

- [ ] **Step 1：`openspec/prd.md` — 第 1 节插件描述**

找到约第 14 行：

原文：
```
- **插件**：官方插件目录里的插件装上后，可以给秘书增加能力、在聊天里出卡片、有自己的页面；插件都由我们自己写，目前只有「每日AI新闻」（见第 3 节 `plugin`）。
```

改为：
```
- **插件**：官方插件目录里的插件装上后，可以给秘书增加能力、在聊天里出卡片、有自己的页面；插件都由我们自己写，目前有「每日AI新闻」、「飞书笔记」（需要连接飞书账号，只对白名单用户可见）和拆解方案类插件（如《表达力 12 周》，只对界面语言相同的用户可见）（见第 3 节 `plugin`）。
```

- [ ] **Step 2：`openspec/prd.md` — 核心原则 3 加第三条硬保护**

找到约第 23 行：

原文：
```
3. **夜间排期只补还没排的日子，不碰用户已经有的安排。** 已经有夜间排期任务的日子整天不动，补排时避开用户手动任务占用的时间段，这两条是代码里的硬保护，不靠模型自觉（`backend/src/batch-compute/planned-days.ts`、`manual-task-conflict.ts`；`planning/nightly-batch`）。
```

改为：
```
3. **夜间排期只补还没排的日子，不碰用户已经有的安排。** 已经有夜间排期任务的日子整天不动，补排时避开用户手动任务占用的时间段，同一目标同一天已有子任务就不再补排，这三条是代码里的硬保护，不靠模型自觉（`backend/src/batch-compute/planned-days.ts`、`manual-task-conflict.ts`；`planning/nightly-batch`）。
```

- [ ] **Step 3：`openspec/prd.md` — 能力地图 `plugin` 行**

找到 `| plugin |` 所在行（约第 44 行）：

原文：
```
| `plugin` | 官方插件目录、安装和卸载、按页面说明书画出的插件页面、秘书调用插件的能力、第一个插件「每日AI新闻」 | 在变更 `add-plugin-framework` 里：`catalog`、`page`、`chat`、`ai-news` |
```

改为：
```
| `plugin` | 官方插件目录、安装和卸载、按页面说明书画出的插件页面、秘书调用插件的能力；「每日AI新闻」；「飞书笔记」（需要连接账号，`add-feishu-notes-plugin`）；拆解方案类插件（单一语言，只对同语言用户可见，`add-goal-plans`）——方案内容和按方案填任务由 `plugins/goal-plans/` 提供，不引用任务模块 | 在变更 `add-plugin-framework` 里：`catalog`、`page`、`chat`、`ai-news`；飞书笔记见 `add-feishu-notes-plugin`；方案插件规格见 `add-goal-plans/specs/` |
```

- [ ] **Step 4：`openspec/prd.md` — 能力地图 `planning` 行**

找到 `| planning |` 所在行（约第 43 行）：

原文：
```
| `planning` | 每晚为活跃用户补排近期还没排的日子 | `nightly-batch` |
```

改为：
```
| `planning` | 每晚为活跃用户补排近期还没排的日子；对有方案的目标按方案周排对应阶段的练习；三条硬检查：已有排期的日子不动、避开手动任务时间段、同一目标同一天不重复 | `nightly-batch` |
```

- [ ] **Step 5：`openspec/prd.md` — 第 6 节删除"飞书笔记还没开始做"**

找到约第 82 行：

原文：
```
- **连接第三方账号、对外部开发者开放插件**：现在只有我们自己写的官方插件，不连任何第三方账号（飞书笔记是后续变更 `add-feishu-notes-plugin`，还没开始做）。
```

改为：
```
- **连接第三方账号、对外部开发者开放插件**：飞书笔记（`add-feishu-notes-plugin`，2026-12-22 上线）需要连接飞书账号，只对白名单用户可见；其余官方插件不连任何第三方账号。插件只由我们自己写，暂不对外部开发者开放（用户自定义插件的方向见草稿变更 `add-plugin-recipes`）。
```

- [ ] **Step 6：`openspec/arch.md` — `batch-compute` 依赖加 `plugins`**

找到 `batch-compute` 所在行（约第 44 行）：

原文：
```
| `batch-compute` | 夜间排期 Agent（定时触发、LangGraph 三节点）、运行日志 | 无 | `chat` |
```

改为：
```
| `batch-compute` | 夜间排期 Agent（定时触发、LangGraph 三节点）、运行日志 | 无 | `chat`、`plugins` |
```

- [ ] **Step 7：`openspec/arch.md` — `plugins` 职责加拆解方案**

找到 `plugins` 所在行（约第 47 行）：

原文：
```
| `plugins` | 官方插件目录、安装和卸载、运行时（调用插件并检查输出）、聊天接入；`plugins/ai-news/` 是每日AI新闻（读 S3、生成、扣点） | `/plugins` | `billing` |
```

改为：
```
| `plugins` | 官方插件目录、安装和卸载、运行时（调用插件并检查输出）、聊天接入；账号连接服务（AES-256-GCM 加密存储凭证、PKCE OAuth）；`plugins/ai-news/` 是每日AI新闻；`plugins/feishu-notes/` 是飞书笔记；`plugins/goal-plans/` 是拆解方案（方案文件检查、`GoalPlanProvider` 生成、只读方案目录 `GoalPlanCatalog` 和「按方案填任务」纯函数，供聊天模块和夜间排期使用） | `/plugins` | `billing` |
```

- [ ] **Step 8：验证**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
grep -n "拆解方案" openspec/prd.md openspec/arch.md
grep -n "还没开始做" openspec/prd.md
```

预期：第一条命令在 prd.md 和 arch.md 里都有结果（arch.md 的 `plugins` 行、prd.md 第 1 节和能力地图的 `plugin` 行都含"拆解方案"）；第二条命令没有输出。

- [ ] **Step 9：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制 && git add openspec/prd.md openspec/arch.md
git commit -m "$(cat <<'EOF'
拆解方案：同步基线文档 prd.md 和 arch.md

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 8.2 其他文档：database.md、architecture.md、agent-architecture.md、deploy/README.md

**Files:**
- Modify: `docs/database.md`
- Modify: `docs/architecture.md`
- Modify: `docs/agent-architecture.md`
- Modify: `deploy/README.md`

**验证命令（来自 tasks.md）：**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
grep -n "plan_started_on" docs/database.md
grep -n "task-plan.sql" deploy/README.md
grep -n "plan_practice" docs/agent-architecture.md
```

预期：三条命令各有至少一条结果。

---

- [ ] **Step 1：`docs/database.md` — `tasks` 表加四列**

找到 `tasks` 表字段表格中 `synced_to_system_calendar` 所在行（约第 76 行）：

原文：
```
| `synced_to_system_calendar`、`last_synced_at` | 是否已写入手机系统日历 |
```

改为（在该行之后追加四行，`synced_to_calendar` 行保持不动）：
```
| `synced_to_system_calendar`、`last_synced_at` | 是否已写入手机系统日历 |
| `plan_id` | 目标绑定的方案编号（`varchar(40)`，可空）；日级任务不使用 |
| `plan_start_stage` | 起步阶段序号（`smallint`，可空，从 1 起）；与 `plan_id` 一起记录，日级任务不使用 |
| `plan_started_on` | 方案开始日期（`date`，可空，`YYYY-MM-DD`）；按用户时区的建目标当天填入 |
| `plan_practice` | 练习代号（`varchar(40)`，可空）；仅日级任务使用，按方案生成时记下，夜间排期据此计数 |
```

- [ ] **Step 2：`docs/architecture.md` — `batch-compute` 行加方案读取描述，`plugins` 行加 goal-plans**

在后端模块表格中找到 `batch-compute` 行（约第 72 行）：

原文：
```
| `batch-compute` | 夜间排期 Agent，写批量运行日志 |
```

改为：
```
| `batch-compute` | 夜间排期 Agent，写批量运行日志；新增依赖 `plugins`：对有方案的目标从 `GoalPlanCatalog` 读方案内容，按方案周生成练习任务，硬检查同一目标同一天不重复及每周次数上限 |
```

找到 `plugins` 行（约第 77 行）：

原文：
```
| `plugins` | 官方插件目录（`PluginRegistry`）、运行时（`PluginRuntime`，30 秒超时、输出检查）、安装与卸载接口、聊天接入（`PluginChatBridge`）；账号连接服务（`PluginConnectionService`：发起授权、公开 OAuth 回调、续期、断开，AES-256-GCM 加密存储访问凭证）；`plugins/ai-news` 是每日AI新闻的读源、生成与扣点；`plugins/feishu-notes` 是飞书笔记插件 |
```

改为：
```
| `plugins` | 官方插件目录（`PluginRegistry`）、运行时（`PluginRuntime`，30 秒超时、输出检查）、安装与卸载接口、聊天接入（`PluginChatBridge`）；账号连接服务（`PluginConnectionService`：发起授权、公开 OAuth 回调、续期、断开，AES-256-GCM 加密存储访问凭证）；`plugins/ai-news` 是每日AI新闻的读源、生成与扣点；`plugins/feishu-notes` 是飞书笔记插件；`plugins/goal-plans` 提供方案文件加载（`GoalPlanCatalog`）和按方案填任务纯函数（`practiceTaskFields`），供 `chat` 和 `batch-compute` 使用，不引用 `tasks` 模块 |
```

- [ ] **Step 3：`docs/agent-architecture.md` — `create_task` 和 `decompose_task` 加新参数**

在工具目录表格中找到 `create_task` 行（约第 76 行）：

原文：
```
| `create_task` | 新建任意层级任务 | `level`(1年 2月 3周 4日)、`title`、`period_start/end`、`parent_id`、`start_time/end_time`、`estimated_duration_min` |
```

改为：
```
| `create_task` | 新建任意层级任务 | `level`(1年 2月 3周 4日)、`title`、`period_start/end`、`parent_id`、`start_time/end_time`、`estimated_duration_min`；可选 `plan_id`（方案编号，仅年/月/周目标）、`plan_start_stage`（起步阶段，默认 1）：带方案时检查方案已安装且对该用户语言可用、起步阶段在范围内、同一方案无其他未完成目标，`period_end` 由系统按方案最后一周末填入 |
```

找到 `decompose_task` 行（约第 79 行）：

原文：
```
| `decompose_task` | 把年/月/周目标批量拆成日级子任务（最多 30 条） | `parent_task_id`、`sub_tasks[]` |
```

改为：
```
| `decompose_task` | 把年/月/周目标批量拆成日级子任务（硬上限 30 条，超出整次失败，不写任何子任务） | `parent_task_id`、`sub_tasks[]`（每项可含可选 `plan_practice`：练习代号）；父目标有方案且方案仍对该用户可用时，每条子任务必须带 `plan_practice`，系统按代号从方案文件填 `title`、`estimated_duration_min`、`description`（做法 + 链接 + 来源行），模型给的标题和时长被忽略；代号缺失或不存在时整次失败；方案已卸载时按普通目标拆，不要求 `plan_practice` |
```

- [ ] **Step 4：`deploy/README.md` — 迁移表加 `2026-12-23-task-plan.sql`**

找到迁移表格末尾（约第 72 行）：

原文：
```
| `2026-12-22-plugin-connections.sql` | 新建 `plugin_connections`（主键 `(user_id, plugin_id)`）、`plugin_oauth_states`（主键 `state`，索引 `user_id`）、`plugin_feishu_notes_targets`（主键 `user_id`） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
```

在该行后追加：
```
| `2026-12-23-task-plan.sql` | 给 `tasks` 表加四列：`plan_id varchar(40) NULL`、`plan_start_stage smallint NULL`、`plan_started_on date NULL`、`plan_practice varchar(40) NULL`；`ADD COLUMN IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
```

- [ ] **Step 5：验证**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
grep -n "plan_started_on" docs/database.md
grep -n "task-plan.sql" deploy/README.md
grep -n "plan_practice" docs/agent-architecture.md
```

预期：三条命令各有结果（`plan_started_on` 在 `docs/database.md` tasks 表格；`task-plan.sql` 在 `deploy/README.md` 迁移表；`plan_practice` 在 `docs/agent-architecture.md` decompose_task 行）。

- [ ] **Step 6：提交**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制 && git add \
  docs/database.md \
  docs/architecture.md \
  docs/agent-architecture.md \
  deploy/README.md
git commit -m "$(cat <<'EOF'
拆解方案：同步技术文档和部署手册

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

### Task 9.1 整体通过（前后端按顺序跑，不并行）

- [ ] **Step 1：后端全量测试**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npm test
```

预期：`Test Files N passed`，无 failed。若出现零星 hook timeout（见内存笔记），单独重跑失败的文件：

```bash
npx vitest run <失败的路径>
```

- [ ] **Step 2：后端 lint**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npm run lint
```

预期：无 error，warning 数量不超过基线。

- [ ] **Step 3：后端构建**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/backend && npm run build
```

预期：`dist/` 生成，无 TypeScript 编译错误。

- [ ] **Step 4：前端静态检查**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend && dart analyze --no-fatal-warnings
```

预期：无 error。

- [ ] **Step 5：前端全量测试**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制/frontend && flutter test
```

预期：全部通过，新增的 `plugin_catalog_pages_test.dart` 和 `task_detail_notes_link_test.dart` 均绿灯。

- [ ] **Step 6：OpenSpec 变更验证**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制 && openspec validate add-goal-plans --strict
```

预期：`add-goal-plans` 变更规格验证通过，无 violation。

---

### Task 9.2 真机走一遍（需要开发者配合）

本任务无代码提交，由开发者在手机上逐步确认。

**前提：** 本变更已合并到 `main`、流水线已完成后端部署和 Android APK 发布、开发者手机安装最新 APK。

---

**开发者操作步骤和预期结果：**

- [ ] **步骤 1：中文账号安装《表达力 12 周》方案**

   进入「插件」页，确认列表中出现「讲」图标、名称「表达力 12 周」、右侧显示紫色胶囊标签「方案」（`primary` 色图标 + `subtle` 背景 + `textWeak` 文字）。点进详情页，确认名称下方同样出现「方案」标签。点「安装」，安装成功。

   **开发者核对：** ☐ 列表有方案标签 ☐ 详情页有方案标签 ☐ 安装成功

- [ ] **步骤 2：说出方案目标，观察询问流程**

   在聊天框输入「今年想锻炼一下表达能力」，发送。

   **开发者核对：**
   - ☐ 秘书**先问开始前的问题**（「你现在表达最头疼的是哪一步？」或类似），而非直接建任务
   - ☐ 回答问题后，秘书给出**预览**（起步阶段、几周、每周几次几分钟、打算排在哪几天几点、前 30 天建几条），**此时日历里没有任何新任务**
   - ☐ 预览里没有「· 名称 · 时间」格式的行（否则防编造护栏会误判）

- [ ] **步骤 3：确认排期**

   回复「行」。

   **开发者核对：**
   - ☐ 目标任务被建出（年/月/周级）
   - ☐ 前 30 天的日级任务被批量建出
   - ☐ 打开其中一条日级任务的详情页：
     - ☐ 备注显示做法文字
     - ☐ 备注中的 `https://` 链接**以 `primary` 色 + 下划线显示**
     - ☐ 点击链接**跳转到系统浏览器打开对应地址**（如无法打开则显示 SnackBar 提示）
     - ☐ 备注最后一行是「来源：《表达力 12 周》· 开口与声音」（或对应阶段名）

- [ ] **步骤 4：说不用方案另起一个目标**

   输入「不用方案，今年想读完 10 本书」。

   **开发者核对：**
   - ☐ 秘书按普通目标拆解，**不走方案流程**，不问开始前的问题
   - ☐ 任务建出，备注无「来源：《表达力 12 周》」

- [ ] **步骤 5：英文账号验证方案不可见**

   切换到语言设置为英文的账号（或将当前账号语言改为英文后退出重进）。

   **开发者核对：**
   - ☐ 插件列表中**看不到**「表达力 12 周」（方案按语言过滤，`language=zh` 的方案对英文用户不可见）

---

### Task 9.3 夜间排期第一次真正产出的检查

本任务在上线后第二天早上（北京时间 02:00–05:00 之后）由开发者执行，查 CloudWatch 确认方案目标被正确补排。

**前提：** 步骤 3 中按方案建好的目标和前 30 天任务已存在于线上库；夜间排期窗口（02:00）已过。

---

- [ ] **步骤 1：查今晚排期运行日志**

```bash
aws logs filter-log-events \
  --log-group-name /ecs/mysecretary \
  --region ap-southeast-1 \
  --start-time $(date -d 'today 02:00' +%s)000 \
  --filter-pattern '"batch-compute"' \
  --query 'events[*].message' \
  --output text 2>/dev/null | head -60
```

在 macOS 上 `date -d` 不可用，改用：

```bash
START=$(python3 -c "import datetime,time; d=datetime.datetime.now().replace(hour=2,minute=0,second=0,microsecond=0); print(int(time.mktime(d.timetuple()))*1000)")
aws logs filter-log-events \
  --log-group-name /ecs/mysecretary \
  --region ap-southeast-1 \
  --start-time $START \
  --filter-pattern '"batch-compute"' \
  --query 'events[*].message' \
  --output text | head -80
```

**开发者核对：**
- ☐ 日志中出现 `batch-compute` 相关记录，说明定时任务触发成功
- ☐ 若出现「用户 XXX：同一目标同一天已有任务，丢弃 N 个」，N 合理（前 30 天已由聊天建好，丢弃符合预期）
- ☐ 若出现「用户 XXX：不符合方案，丢弃 N 个」，N 合理（如 0 或极小数，说明模型没乱填练习代号）

- [ ] **步骤 2：查方案目标在第 31 天以后的补排情况**

```bash
aws logs filter-log-events \
  --log-group-name /ecs/mysecretary \
  --region ap-southeast-1 \
  --start-time $START \
  --filter-pattern '"droppedSameGoalDay" OR "droppedPlan" OR "写入"' \
  --query 'events[*].message' \
  --output text | head -40
```

**开发者核对：**
- ☐ 方案目标在第 31 天及以后有新任务生成（说明夜间排期第一次真正产出）
- ☐ 生成的任务标题与方案文件对应练习标题一致（非模型随意生成）
- ☐ 同一方案周内同一练习代号的任务数量不超过 `timesPerWeek`（例如 `s1-read` 每周 3 次，同一方案周最多 3 条）
- ☐ 没有同一目标同一天出现重复任务（`droppedSameGoalDay` 计数合理）

- [ ] **步骤 3：用只读查询核对数据库（可选，更细粒度确认）**

通过 `deploy/admin-run-sql.sh` 起一次性任务查询（参见内存笔记"查生产库的只读方式"）：

```sql
-- 查按方案生成的日级任务：有 plan_practice 的任务
SELECT t.id, t.title, t.period_start, t.plan_practice, t.source
FROM tasks t
WHERE t.source = 3
  AND t.plan_practice IS NOT NULL
ORDER BY t.period_start DESC
LIMIT 20;
```

**开发者核对：**
- ☐ 结果中 `source=3`（夜间排期生成）、`plan_practice` 非空
- ☐ `title` 与方案文件对应练习 `title` 字段字面相同（确认"按方案填任务"函数生效）
- ☐ 没有同一 `(parent_id, period_start, plan_practice)` 出现超过一次（每个方案周每项练习不超次数）

---

### Task 9.4 归档顺序

本任务无代码提交，由执行者确认三个前置变更已归档后再执行本变更的归档。

**归档顺序（contract.md 逐字规定）：**
1. `add-profile-names`
2. `add-plugin-framework`
3. `add-feishu-notes-plugin`
4. `add-goal-plans`（本变更，最后归档）

---

- [ ] **步骤 1：确认前三个变更已归档**

```bash
ls /Users/cxu160/orca/workspaces/mysecretary/插件机制/openspec/changes/archive/
```

预期输出中包含：
```
add-profile-names
add-plugin-framework
add-feishu-notes-plugin
```

三个目录都在 `archive/` 下之后才继续。

- [ ] **步骤 2：归档 `add-goal-plans`**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
openspec archive add-goal-plans
```

- [ ] **步骤 3：验证归档后全量规格校验通过**

```bash
cd /Users/cxu160/orca/workspaces/mysecretary/插件机制
openspec validate --all
```

预期：`All changes valid`，无 violation。

- [ ] **步骤 4：确认本变更修改的 `plugin/catalog`、`chat/llm-tools` 以 `add-plugin-framework` 的版本为基础**

归档后检查 `openspec/specs/plugin/catalog/spec.md` 和 `openspec/specs/chat/llm-tools/spec.md` 是否包含本变更（`kind` 字段、`plan_practice` 参数）的更新内容，且基础版本来自 `add-plugin-framework` 归档时的快照（不含 `add-goal-plans` 新增之前的内容会导致规格缺失）。
