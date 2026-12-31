# 按周练习 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 自建插件多一类用途"按周练习"：说一句，AI 起草分阶段的计划，用户逐段改；对秘书说开始练，先给看怎么排，说行才排进日程，后面几周夜里照说好的日子接着排。

**Architecture:** 日子和时间由后端的纯函数算（`plugins/goal-plans/plan-schedule.ts`，已经写好并提交），聊天、夜间排期、新建插件的最后一步用同一份。官方方案和自建计划都是 `PracticePlan`，从用户装着的插件里取；说好的日子存在目标任务的 `plan_schedule` 上。手机和网页各加两步，规则和文字一样。

**Tech Stack:** NestJS + TypeORM + PostgreSQL + LangChain（后端，vitest）；Flutter + Riverpod（手机）；React + TypeScript + Vite（网页，vitest）。

**Spec:** `openspec/changes/add-weekly-practice/specs/`（十份增量，是准绳）、同目录 `design.md`（做法、界面线框、文字表）、`mockups/`（两份原型）。

## Global Constraints

- 改动只为这个需求服务，不顺手改别的；照身边代码的写法、命名和注释密度。注释用中文，只写代码看不出来的原因。能少写就少写，不留用不到的参数和分支。
- 测试先行：先写会失败的测试，看它因为没实现而失败，再写实现。测试查行为，不查替身。
- 后端测试只用 `./node_modules/.bin/vitest run <文件>`，不用 `npx vitest`；类型另查 `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`；`npm run lint` 现有 12 条警告，不能变多。
- 手机：先 `export PATH=<Flutter 的 bin 目录>:$PATH`；`flutter test --no-pub <文件>`、`dart analyze <目录>`；不用 `flutter analyze`，不跑 `dart format`；改了 ARB 跑 `flutter gen-l10n`，生成的文件一起提交。
- 网页：`npx --no-install tsc -b --force`、`npm run lint`、`./node_modules/.bin/vitest run <文件>`。
- 电脑同时有几路在跑：平时只跑相关的测试文件，全量只在提交前跑一次。后端和手机的全量不要同时跑。
- 仓库是公开的：代码、注释、提交信息里不能有密钥、邮箱、个人信息，也不写对隐私政策的判断。
- **日志里不能出现用户写的那段话，也不能出现模型写回来的内容，出错时也一样。** 只记原因的种类（超时、断开、写回来的不能用、错误的类名），不记 `message`、不记堆栈。
- **起草时发给模型的只有：固定说明、插件的语言、用户写的那段话。** 每次聊天因为计划多带的只有：计划的编号、名字、开始时说的那句话。
- 用户看得到的文字中英文一起写，用大白话；新建插件的页面和后端返回的原因里不出现内容池、提示词、记录本、插件页、模型（英文 pool、prompt、record book、plugin page、model）。
- 提交信息用中文，以 `按周练习：` 开头，末尾一行 `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`。只提交自己改的文件，不推送。

## 三端共用的接口

后端、手机、网页同时做，都按这里写，改动要先回来改这一节。

**插件包里的计划**（`RecipePackage.plan`，可选；没有就是不要计划）：

```json
"plan": {
  "start": "开始练俯卧撑",
  "stages": [{
    "name": "打基础", "weeks": 4, "outcome": "一次能做 15 个跪姿的",
    "practices": [{ "title": "跪姿俯卧撑", "timesPerWeek": 3, "minutes": 20, "howTo": "膝盖着地，胸口贴近地面再撑起来" }]
  }]
}
```

`howTo` 没写时不带这个键。请求和返回里都没有练习代号。

**上限**（`RECIPE_LIMITS` 新增，两端从 `GET /plugins/builder` 的 `limits` 取）：

```
planStages 6, planPractices 3, planStageWeeks 12, planTotalWeeks 52, planTimes 7, planMinutesMin 5, planMinutesMax 120,
planStageNameZh 8, planStageNameEn 20, planOutcomeZh 60, planOutcomeEn 120, planPracticeZh 20, planPracticeEn 40,
planHowToZh 150, planHowToEn 300, planWish 300
```

`start` 的上限用现有的 `example`（30）。

**不合格的位置**（后端 `issues[].path`，两端自己的检查用同样的写法）：`plan.start`、`plan.stages`（段数、总周数）、`plan.stages.0.name`、`plan.stages.0.weeks`、`plan.stages.0.outcome`、`plan.stages.0.practices`（项数、一周次数合计）、`plan.stages.0.practices.0.title`、`.timesPerWeek`、`.minutes`、`.howTo`。

**用途**：`GET /plugins/builder` 的 `purposes` 最后多一项 `{ "id": "practice", "glyph": "练"（英文 "P"）, "color": "#DB2777", ... }`。它的例子里 `draft` 只有空的名字、简介、图标和空的 `abilities`，**没有 `plan`**；`sample` 是预填的那句"想练什么"。

**认是不是这一类**（三处同一条规则）：有 `plan`，而且没有记录、没有本事、没有每日卡片、没有插件页、没有提醒 → `practice`；有 `plan` 又有别的 → 认不出（`null`）。

**起草**：`POST /plugins/mine/plan-draft`，收 `{ "wish": string, "language": "zh" | "en" }`，回 `{ "name": string, "start": string, "stages": [...] }`（`stages` 和插件包里一样）。不能新建 403；`wish` 空或太长 400（`issues[0].path` 是 `wish`）；点数不够 402；没起草出来 502（`message` 是"这次没起草出来，没有扣点。可以再试一次，或者自己写"）。

**最后一步的样子**：`POST /plugins/mine/preview` 的 `scenes` 多一种，排在最前面：

```json
{ "type": "plan", "say": "开始练俯卧撑", "reply": "从"打基础"开始：…这样排可以吗？", "card": { "title": "俯卧撑", "blocks": [...] },
  "agree": "行", "done": "排好了，第一次是今晚 19:30。", "task": { "title": "跪姿俯卧撑", "time": "19:30-19:50" } }
```

第一次练习不是今天时，`task.time` 带日期，和聊天里那行同一个写法：`2027年1月1日 19:30-19:50`、`Jan 1, 2027 19:30-19:50`。

有计划的，`page` 那一块也给：`blocks` 是一个 `card_list`，每段一项，`title` 是"第 1–4 周 · 打基础"，`body` 是每项练习一行加"练到：…"一行。

**插件列表和详情**：每项多一个 `hasPlan: boolean`（官方方案和有计划的自建插件是 true）。只有计划的自建插件 `kind` 是 `"plan"`、`mine` 是 true。

**两端新的步骤名**（使用统计也用它）：`planWish`、`planStages`。`practice` 的步骤是 `planWish`、`planStages`、`result`；编辑时从 `planStages` 开始，不出现 `planWish`，步数显示 `3/4`、`4/4`。

## 新加的文字

两端逐字一样，键也一样。**已经按这张表生成好并提交**：两份 ARB、网页 `builder/texts.ts`，还有两份固定数据 `frontend/test/fixtures/plugin_builder_{zh,en}.json`（新用途和新上限）。直接用，不要改动；真要改先回来改这张表。

| 键 | 中文 | 英文 |
|---|---|---|
| `pluginBuilderPlanTitle` | 你想练什么？ | What do you want to practice? |
| `pluginBuilderPlanHint` | 想练什么、现在什么水平、一周能练几次 | What to practice, where you are now, how often you can |
| `pluginBuilderPlanDraft` | 让 AI 起草计划（约 1 点） | Draft a plan with AI (about 1 point) |
| `pluginBuilderPlanDrafting` | 正在起草，要等一会儿… | Drafting, this takes a moment… |
| `pluginBuilderPlanRedraft` | 重新起草（约 1 点），会换掉现在这份 | Draft again (about 1 point), replaces this plan |
| `pluginBuilderPlanOwn` | 也可以自己一项一项写 | Or write it yourself |
| `pluginBuilderNeedPlan` | 让 AI 起草，或者自己写 | draft a plan, or write your own |
| `pluginBuilderPlanLook` | 看看这份计划 | Look over the plan |
| `pluginBuilderPlanWeeks` | 第 {from}–{to} 周 | Weeks {from}–{to} |
| `pluginBuilderPlanWeek` | 第 {from} 周 | Week {from} |
| `pluginBuilderPlanPractice` | {title}，每周 {times} 次，每次 {minutes} 分钟 | {title}, {times}× a week, {minutes} min |
| `pluginBuilderPlanGoal` | 练到：{text} | Goal: {text} |
| `pluginBuilderPlanStageName` | 这一段叫什么 | Name of this part |
| `pluginBuilderPlanStageWeeks` | 练几周 | How many weeks |
| `pluginBuilderPlanWeekCount` | {count} 周 | {count, plural, one{{count} week} other{{count} weeks}} |
| `pluginBuilderPlanWhat` | 练什么 | What to do |
| `pluginBuilderPlanTimes` | 每周 {count} 次 | {count}× a week |
| `pluginBuilderPlanMinutes` | 每次 {count} 分钟 | {count} min |
| `pluginBuilderPlanHow` | 怎么练（可以不写） | How (optional) |
| `pluginBuilderPlanOutcome` | 练到什么程度 | What you'll be able to do |
| `pluginBuilderPlanAddPractice` | ＋ 再加一项练习（最多 {max} 项） | + Add an exercise (up to {max}) |
| `pluginBuilderPlanAddStage` | ＋ 再加一段（最多 {max} 段） | + Add a part (up to {max}) |
| `pluginBuilderPlanRemoveStage` | 删掉这一段 | Remove this part |
| `pluginBuilderPlanDraftNote` | 这是 AI 写的草稿，改成适合你的。量力而行，有伤病先问医生 | This is a draft by AI, so make it fit you. Go at your own pace, and check with a doctor if you're injured |
| `pluginBuilderPlanOwnNote` | 量力而行，有伤病先问医生 | Go at your own pace, and check with a doctor if you're injured |
| `pluginBuilderPlanEditNote` | 已经排好的练习不变，以后新排的用新的计划。练完的段也留着，删了后面的会提前。想马上都换成新的，对秘书说"重新排一下{name}" | Practice already scheduled stays the same; new weeks use the new plan. Keep parts you've finished, or later ones move up. To switch now, tell your secretary "Reschedule {name}" |
| `pluginBuilderPlanStart` | 想开始时，说 | To start, say |
| `pluginBuilderAutoPlanStart` | 开始练{name} | Start {name} |
| `pluginBuilderAutoPlanStartShort` | 开始{name} | Start {name} |
| `pluginBuilderAutoIntroPlan` | 一共 {weeks} 周，每周 {times} 次 | {weeks, plural, one{{weeks} week} other{{weeks} weeks}}, {times}× a week |
| `pluginBuilderNeedPlanStageName` | 写一下这一段叫什么 | a name for this part |
| `pluginBuilderNeedPlanPractice` | 写一下练什么 | what to do |
| `pluginBuilderNeedPlanOutcome` | 写一下练到什么程度 | what you'll be able to do |
| `pluginBuilderPlanTooOften` | 一周最多练 {max} 次 | Up to {max} times a week |
| `pluginBuilderPlanTooLong` | 一共最多 {max} 周 | Up to {max} weeks in total |
| `pluginBuilderScenePlan` | 想开始的时候 | When you want to start |
| `pluginBuilderScenePlanNote` | 说行之前不会建任务，后面几周夜里接着排 | Nothing is scheduled until you agree. Later weeks are added every night |
| `pluginBuilderPartPlan` | 练习计划 | Practice plan |
| `pluginBuilderPlanAdd` | ＋ 加一份练习计划 | + Add a practice plan |
| `pluginBuilderPlanRemove` | 不要这份计划 | Remove this plan |
| `pluginDeletePlanNote` | 已经排好的练习还在日程里，以后不再排新的。都不要了，跟秘书说一声 | Practice already in your schedule stays, and no more will be added. To clear it, just tell your secretary. |

段标题是"第 1–4 周 · 打基础"：前半用 `pluginBuilderPlanWeeks`（只有一周用 `pluginBuilderPlanWeek`），后半接 ` · 名字`。简介里次数各段不同时写成 `3–4`。名字以"练"开头时用 `pluginBuilderAutoPlanStartShort`；英文两条一样，不用判断。

## 怎么分

三路各在自己的副本和分支里做，互相不碰文件；接口以上面那节为准。

- 后端（任务 1–6）：`backend/`。副本 `/tmp/wp/backend`，分支 `wp/backend`。
- 手机（任务 7–9）：`frontend/`。副本 `/tmp/wp/app`，分支 `wp/app`。ARB、固定数据已经生成好，三路都不改。
- 网页（任务 10–11）：`web/`。副本 `/tmp/wp/web`，分支 `wp/web`。
- 合到一起以后：文档（任务 12）、整体验证（任务 13）。

已经做好并提交的（`5b1db8a6`）：`backend/src/common/clock.util.ts`、`backend/src/plugins/goal-plans/{practice-plan,plan-schedule,plan-summary}.ts` 和它们的测试、`messages.ts` 里 `plan.*` 的文字。对应 tasks.md 2.1。

---

### Task 1: 目标上存说好的日子，一个事务里建、换、接着排（tasks.md 2.2、2.3）

**Files:**
- Create: `backend/migrations/2027-01-01-plan-schedule.sql`、`backend/src/tasks/task-plan.service.ts`、`backend/src/tasks/plan-schedule.migration.spec.ts`、`backend/src/tasks/task-plan.service.spec.ts`
- Modify: `backend/src/tasks/entities/task.entity.ts`、`backend/src/tasks/task-undo.service.ts`、`backend/src/tasks/tasks.module.ts`、`backend/src/tasks/tasks.service.ts`

**Interfaces:**
- Produces:

```ts
// entities/task.entity.ts：目标上才有。days 1 是周一；through 是排到了哪天；weeks 是排的时候一共几周；preview 是照哪条消息里给看过的那份排的
export interface TaskPlanSchedule { days: number[]; byUser: boolean; time: string; through: string; weeks: number; preview: string }
@Column({ name: 'plan_schedule', type: 'jsonb', nullable: true }) planSchedule: TaskPlanSchedule | null;

// task-plan.service.ts
/** 要写进去的一次练习 */
export interface PracticeRow { date: string; startTime: string; endTime: string; title: string; minutes: number; description: string; practice: string }
export interface GoalFields { title: string; periodStart: string; periodEnd: string; planStartStage: number; planStartedOn: string; planSchedule: TaskPlanSchedule }
/** 加锁以后读到的：busy 里没有正要换掉的那几条，也没有取消的；practices 是这个目标还留着的练习的日子（做完的、取消的、已经过了钟点的） */
export interface PlanDay { goal: Task | null; busy: Map<string, Slot[]>; taken: Set<string> }
export interface PlanWrite { goal: GoalFields; rows: PracticeRow[] }

@Injectable() export class TaskPlanService {
  /** 还没练完的那个目标：状态是未完成、有 planSchedule、最后一天不早于 today；没有是 null */
  activeGoal(userId: string, planId: string, today: string): Promise<Task | null>;
  /** 不加锁地看：和 schedule 里读到的一样，给看怎么排时用 */
  look(userId: string, planId: string, range: DateRange): Promise<PlanDay>;
  /** 照计划排：没有目标就建，有就换掉没做的。decide 返回 null 就什么都不写。整批能撤销 */
  schedule(userId: string, planId: string, range: DateRange, decide: (day: PlanDay) => PlanWrite | null, change: TaskChangeContext): Promise<{ goal: Task; tasks: Task[]; replaced: number } | null>;
  /** 夜里接着排：source 3，不记撤销。decide 返回 null 就什么都不写 */
  extend(userId: string, goalId: string, range: DateRange, decide: (day: PlanDay) => PlanWrite | null): Promise<number>;
}
/** 要排的日子，都含；today、clock 是用户时区的今天和现在几点（分钟），决定哪些练习算已经过了钟点 */
export interface DateRange { from: string; to: string; today: string; clock: number }
```

- Consumes: `common/clock.util.ts` 的 `Slot`、`toMinutes`；`TaskUndoService` 的 `snapshotTask`、`recordOperation`。

**要点：**
- 每个用户一把锁：事务开头 `SELECT pg_advisory_xact_lock(hashtext($1))`，参数 `plan:<userId>`，和 `feedback.service.ts` 的写法一样；锁上以后再读目标和任务。
- 要换掉的：这个目标下 `level=4`、`plan_practice` 不空、`status=1`、（日子晚于今天，或者就是今天而且开始时间晚于现在）的练习。其余的留着，它们的日子进 `taken`。
- 撤销：建目标记 `create`；改目标记 `update`（前后快照）；删旧练习记 `delete`（`payload` 是 `{ task, descendants: [] }`）；建新练习记 `create`。同一个 `change.batchKey`，所以一次撤销全部回去。撤销是倒着做的：先记删旧的，再记建新的。
- `busy` 按日子收，只收 `level=4`、`status<>3`、起止时间都有且结束晚于开始的，不分来源。
- 使用统计照 `createTask` 的写法：目标和每条练习各记一条 `task_created`，`via` 是 `plugin`；夜里的是 `nightly`。`replaced` 大于 0 时另记一条 `task_changed`（`change: 'rescheduled'`，`via: 'chat'`）。
- `TasksService.findActiveGoalWithPlan` 不再有人用时删掉（任务 3 里删，这里先留着）。

- [ ] **Step 1: 写会失败的测试**：迁移（照 `task-plan.migration.spec.ts`：在没有这一列的库上执行两遍，列的类型是 jsonb、可空，和实体一致）；`task-plan.service.spec.ts` 连真库，每条一个行为：

```ts
it('没有目标：建一个月级目标和全部练习，来源是 1，练习挂在目标下面')
it('已经有目标：没做的换成新的；做完的、取消的、今天已经过了钟点的都留着，编号不变')
it('正要换掉的不算占用，留着的日子在 taken 里')
it('decide 返回 null：什么都没写')
it('写到一半出错：目标和练习一条都没有')            // 让其中一条练习的标题超过 255 个字符
it('两个请求同时到：只有一个目标')                  // Promise.all 两次 schedule，decide 里 day.goal 不为空就返回 null
it('撤销第一次排的：目标和练习都没了')
it('撤销改时间：换掉的练习按原来的编号、时间回来，新的没了，目标上说好的日子也回去')
it('只动自己的：别人的目标、别人的任务不受影响，也不算占用')
it('夜里接着排：来源是 3，撤销不会撤掉它，目标上记到哪天')
it('没练完的目标：取消的、最后一天已经过了的、没有说好日子的都不算')
```

- [ ] **Step 2: 跑，确认因为没实现而失败**：`cd backend && ./node_modules/.bin/vitest run src/tasks/task-plan.service.spec.ts src/tasks/plan-schedule.migration.spec.ts`
- [ ] **Step 3: 写迁移（`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_schedule jsonb NULL;`，开头两行注释照 `2026-12-23-task-plan.sql`）、实体、撤销的字段清单（`TASK_COLUMNS` 和 `taskSelect` 各加一行；写回时 jsonb 要能原样回去）、服务**
- [ ] **Step 4: 跑到全过，再跑 `src/tasks` 整个目录、`tsc`、`eslint`**
- [ ] **Step 5: 提交** `按周练习：目标上记着说好的日子，照计划排和改都在一个事务里，能整批撤销`

---

### Task 2: 插件包里的计划，从装着的插件里取计划（tasks.md 2.4）

**Files:**
- Create: `backend/src/plugins/recipes/recipe-plan.ts`、`backend/src/plugins/recipes/recipe-plan.spec.ts`、`backend/src/plugins/goal-plans/plan-pages.ts`
- Modify: `recipes/recipe-package.ts`、`recipe-manifest.ts`、`recipe-texts.ts`、`recipe.provider.ts`、`user-plugins.service.ts`（编辑时不用再管代号）；`plugins/plugin.types.ts`、`plugin-registry.ts`（能力上限 6）、`plugins.dto.ts`、`plugins.controller.ts`、`goal-plans/{goal-plan.provider,goal-plan.texts,plan-file,plan-tasks}.ts`、`i18n/messages.ts`；对应的 `*.spec.ts`

**Interfaces:**
- Produces:

```ts
// recipe-plan.ts
export interface RecipePlan { start: string; stages: Array<{ name: string; weeks: number; outcome: string; practices: Array<{ title: string; timesPerWeek: number; minutes: number; howTo?: string }> }> }
/** 逐项检查，path 按「三端共用的接口」写；checkRecipePackage 里调它 */
export function planIssues(plan: RecipePlan, language: Language, add: (path: string, key: MessageKey, params?: Record<string, string | number>) => void): void;
/** 变成能排的样子：代号按位置给，s1p1 是第一段第一项；没写怎么练是空串，没有参考链接 */
export function toPracticePlan(id: string, pkg: RecipePackage): PracticePlan;

// plugin.types.ts
interface PluginProvider { /** 能排进日程的练习计划：官方方案、有计划的自建插件才有 */ readonly practicePlan?: PracticePlan }
interface PluginManifest { hasPlan?: boolean }

// plan-pages.ts：官方方案和自建计划共用
/** 插件页：每段一个标题，下面是练习、练到什么程度、参考链接 */
export function planPageBlocks(plan: PracticePlan): PluginBlock[];
/** 一段一张小卡：聊天里看计划、新建时最后一步看计划用它；withOutcome 时最后加"练到：…" */
export function planStageCards(plan: PracticePlan, withOutcome: boolean): PluginCard[];
/** 给秘书看的每一段：第几周到第几周、练习、练到什么程度 */
export function planStagesForModel(plan: PracticePlan): Array<Record<string, unknown>>;
```

- `PracticePlan` 在 `goal-plans/practice-plan.ts`。`plan-tasks.ts` 的 `practiceTaskFields` 改成收 `PracticePlan`；`howTo` 是空串时备注不留空行；`planDayPosition`、`totalPlanWeeks`、`planEndDate` 删掉（`plan-schedule.ts` 里有新的），任务 5 之前夜间排期还在用的先留着，由任务 5 删。

**要点：**
- 检查规则、数字和"没写/太长"的说法照规格 `plugin/recipes`「插件包的内容与检查」；字数上限按插件的语言取 `…Zh` 或 `…En`。`checkRecipePackage` 存库的是整理过的计划：去掉首尾空格，没写的 `howTo` 不带这个键。"至少有一样"把计划算进去。
- 详情页文字（"它会"两行排在最前、"它碰不到"、"数据存在哪"）逐字照规格 `plugin/recipes`「由插件包生成详情页文字」。
- 只有计划、别的都没有：`manifest.kind` 是 `'plan'`，别的自建插件还是 `'recipe'`。`plugins.controller.ts` 里靠 `kind === 'recipe'` 判断是不是自建的那一处，改成看编号以 `u-` 开头。`brokenSummary` 的 `hasPlan` 是 false。
- `view_plan`：自建的能力说明写成 `用户说"{start}"、或者问这份计划练什么、怎么练时用它看内容；要排进日程用 preview_plan`，英文同义；加上开始的话以后不超过 200 个字符。官方方案的 `viewPlanDescription` 改成：先问开始前的问题，问完用 `preview_plan` 给用户看怎么排（带上从第几段开始），用户说不用方案就照常拆。中英文各不超过 200。
- 插件页：自建的在简介和"你可以说…"后面放 `planPageBlocks`，再放原来的内容；"你可以说"先写开始的那句。官方方案的插件页改用 `planPageBlocks`，**输出逐字不变**（现有测试守着）。
- 官方方案文件多一条检查：一个阶段里各项加起来每周不超过 7 次，说法 `每个阶段每周合计不能超过 7 次`。

- [ ] **Step 1: 写会失败的测试**：`recipe-plan.spec.ts` 覆盖每一条数字的两边（刚好合格、刚好超一），中英文上限不同；整理后的样子；代号；`recipe-manifest.spec.ts`、`recipe.provider.spec.ts`、`plugins.catalog.http.spec.ts`、`plugin-registry.spec.ts`（第 6 项合格、第 7 项拒绝）、`plan-file.spec.ts` 按规格的场景各加几条
- [ ] **Step 2: 跑，确认失败**
- [ ] **Step 3: 写实现**
- [ ] **Step 4: 跑 `src/plugins` 整个目录、`tsc`、`eslint`**
- [ ] **Step 5: 提交** `按周练习：插件包能放练习计划，详情、插件页和看计划都照它来`

---

### Task 3: 聊天里先给看、说行才排（tasks.md 2.5）

**Files:**
- Create: `backend/src/chat/plan-tools.ts`、`backend/src/chat/plan-tools.spec.ts`、`backend/src/chat/llm.service.plan.spec.ts`
- Modify: `chat/llm.service.ts`、`chat/chat.service.ts`、`chat/claim-guard.ts`、`chat/prompts/system-prompt.{zh,en}.ts` 和 `__golden__`、`plugins/plugin-output.ts`（`PluginCardRecord` 加 `plan?`）、`i18n/messages.ts`、`analytics/events.json`、`tasks/tasks.service.ts`
- Delete: `chat/llm.service.goal-plan.spec.ts`、`plugins/goal-plans/goal-plan.catalog.ts`（`GOAL_PLANS` 挪到 `plan-file.ts`；`batch-compute` 对它的引用由任务 5 去掉，任务 5 先做完再删）

**Interfaces:**
- Consumes: `PluginProvider.practicePlan`、`TaskPlanService`、`plan-schedule.ts`、`plan-summary.ts`、`practiceTaskFields`。
- Produces:

```ts
// plugin-output.ts：只存在服务端用，两端不认识、会忽略
export interface PlanPreview { days: number[]; byUser: boolean; time: string; startStage: number; startDate: string | null; kind: 'start' | 'change' | 'again' }
export type PluginCardRecord = { pluginId: string; pluginName: string; card: PluginChatCard; plan?: PlanPreview };

// plan-tools.ts
export interface PlanToolDeps {
  plans: TaskPlanService;
  /** 最近 24 小时里、这一轮之前，最后一张给看过这份计划怎么排的卡片；没有是 null */
  lastPreview(userId: string, planId: string): Promise<{ messageId: string; plan: PlanPreview } | null>;
  now(): Date;
}
/** 装着计划时才有的两个工具；plans 是空的返回 [] */
export function buildPlanTools(user: User, plans: PracticePlan[], language: Language, cards: PluginCardRecord[], change: TaskChangeContext, deps: PlanToolDeps): StructuredTool[];
```

**要点：**
- `preview_plan`：参数 `plan_id`（枚举，只含装着的）、`days`（1–7 的整数数组，1 是周一）、`time`（HH:MM）、`start_date`（YYYY-MM-DD，今天到今天起第 30 天）、`start_stage`；后四个都可选，说明里写明"用户说了才带，没说不要自己填"。`schedule_plan` 只有 `plan_id`。两个工具说明里每份计划写一行 `编号：名字（用户会说"{start}"）`，官方方案没有 `start` 就只写名字；**不写计划的内容**。
- 有还没练完的目标（`activeGoal`）时：什么都没带 → `kind: 'again'`；只带了 `days`、`time` → `'change'`，第 1 天和段不变，没带的那样用目标上的；带了 `start_stage` 或 `start_date` → `'start'`（从那一段重新开始）。没有目标 → `'start'`。
- 排的范围：第一次开始和从某段重新开始，今天（或 `start_date`）起 30 天；改和重新排，今天到 `max(今天 + 29, through)`。
- 结果：`{ say, card: '怎么排的卡片已经显示在回复下面', next: '用户同意以后调用 schedule_plan；还没同意不要说排好了' }`，`say` 来自 `planSay`；卡片 `planCard` 推进 `cards`，带上 `plan`。推不进去（一条回复已经有 3 张）就把卡片的文字放进结果，这时没有存下看过的那份，说明里请用户再说一次。
- 没有合适的钟点（`pickTime` 是 null）：结果 `{ ask: '问用户想几点练' }`，没有卡片。30 天里一次都排不下：`{ error: '这个时间 30 天里都排不下，请用户换个时间' }`。段超出范围、日期超出范围、编号没装：`error`。
- 审查核心代码时定的（已经写进 `plan-schedule.ts`、`plan-summary.ts`）：`pickTime` 收从起步那一段开始的全部段；`planSay`、`planCard` 不能用空的排法，给看和真排都要先挡住。`days` 先排序、去重再用。改日子以后剩下的日子里一次都没有（计划快结束了）时，`error` 说"这份计划剩下的日子里没有这几天"，不说 30 天排不下。用户自己改过目标最后一天的（`endByUser`），排到那天为止，`PlanOutline.end` 带上它；从某一段重新开始的，最后一天重新算，不带。
- `schedule_plan`：`lastPreview` 是 null、或者目标的 `planSchedule.preview` 已经是这条消息 → `error`，让秘书先 `preview_plan`。这一轮里已经给看过（本轮 `cards` 里有这份计划的）→ `error`，让秘书等用户回话。通过 `TaskPlanService.schedule` 排，`decide` 里按锁上以后读到的重新 `layOut`；一次都排不下 → `error`，什么都没写。成功的结果：`{ done: true, id: 第一次练习的编号, count, say: doneSay(...) }`；和给看的时候不一样（改了时间或排不下的变了）时再加 `changed: [...]`。
- `lastPreview` 在 `ChatService` 里查：`chat_messages` 里这个用户、`role=2`、`created_at` 在 24 小时内、`plugin_cards` 里有 `pluginId` 是它而且带 `plan` 的，取最新一条的最后一张。这一轮的回复还没存，天然不会查到自己。通过构造好的函数传给 `streamChat`/`buildTools`，别让 `LlmService` 反过来依赖 `ChatService`。
- `create_task` 去掉 `plan_id`、`plan_start_stage`；`decompose_task` 去掉 `plan_practice`，父目标有 `planSchedule`、计划仍装着时返回 `error`（让秘书用 `preview_plan`），不写任何任务。`messages.ts` 里没人用的 `plan.error.*` 删掉。`TasksService.findActiveGoalWithPlan` 删掉。
- `TASK_MUTATION_TOOLS`、`CARD_TOOLS`、`TASK_ID_TOOLS` 加 `schedule_plan`；它的结果只带第一次练习的编号，所以回复末尾只列第一次。
- 守卫（在复盘分支改过的那一版上加，不动它的几行）：本轮成功调用过 `preview_plan`、没有成功的改动时，`排好了` 和英文 `scheduled`（句子以它结束，或后面不是时间）一律算声称办好；没有任何工具成功时，英文 `It's scheduled.` 也算。用户装着计划时，纠正提示后面接一句：用户同意了给看过的排法就调用 `schedule_plan`，还在等用户同意就再问一遍、不要说排好了（中英文，照 `resetCorrectionHint` 的样子）。`这样排可以吗？`、`Does this work?` 这类给看的话不能被拦。
- 提示词第 3 条，中文把"如果用户装了和这个目标对得上的拆解方案，按方案能力的说明先问、先预览，用户同意后再建。"换成"如果用户装了和这个目标对得上的练习计划，先问计划开始前的问题（没有就不问），再给用户看怎么排，用户同意后再排进日程。"；英文同义。金样跟着更新，别的字不变。
- `events.json` 的 `tool_used.tool` 加 `preview_plan`、`schedule_plan`、`plugin_custom__view_plan`。

- [ ] **Step 1: 写会失败的测试**：`plan-tools.spec.ts` 用真库的 `TaskPlanService` 和假的 `lastPreview`、固定的 `now`，覆盖规格 `plugin/goal-plans` 前四条要求的每个场景（俯卧撑 13 次、只有周二周四、晚上 9 点才说、改到早上 7 点、从第二段重新开始、改了计划重新排、没看过、同一轮、超过 24 小时、已经用过、撤销后能再用、和给看时不一样）；`llm.service.plan.spec.ts` 用假模型按剧本走一遍"开始练 → 给看 → 行 → 排好"，查发出去的文字、卡片、清单行只有一行、守卫拦下"给看过就说排好了"；没装计划时工具列表和以前一样
- [ ] **Step 2: 跑，确认失败**
- [ ] **Step 3: 写实现**
- [ ] **Step 4: 跑 `src/chat`、`src/plugins`、`src/tasks`、`src/analytics`、`tsc`、`eslint`**
- [ ] **Step 5: 提交** `按周练习：聊天里先给看怎么排，说行才排进日程，看没看过由系统把关`

---

### Task 4: 让 AI 起草计划（tasks.md 2.7）

**Files:**
- Create: `backend/src/plugins/recipes/plan-draft.ts`、`backend/src/plugins/recipes/plan-draft.spec.ts`、`backend/src/plugins/recipes/plan-draft.http.spec.ts`
- Modify: `recipes/user-plugins.service.ts`、`recipes/user-plugins.controller.ts`、`plugins.dto.ts`、`i18n/messages.ts`

**Interfaces:**
- Consumes: `RecipePlan`、`RECIPE_LIMITS`、`RecipeModel`、`cutText`。
- Produces: `POST /plugins/mine/plan-draft`（见「三端共用的接口」）；

```ts
export interface PlanDraft { name: string; start: string; stages: RecipePlan['stages'] }
export const PLAN_DRAFT_TIMEOUT_MS = 50_000;
/** 没起草出来：kind 是给日志用的种类，不带任何原文 */
export class PlanDraftError extends Error { constructor(readonly kind: string) }
export function draftPlan(model: RecipeModel, wish: string, language: Language, signal: AbortSignal): Promise<{ draft: PlanDraft; outputTokens: number }>;
/** 把模型写的整理成合格的；一项练习都整理不出来是 null */
export function tidyPlan(raw: unknown, language: Language): PlanDraft | null;
```

**要点：**
- 发给模型的只有两条消息：系统消息是固定说明（中英文各一份，写明输出 JSON 的样子、各项上限、从现在的水平起步慢慢加、一段每周合计不超过 7 次、不写医疗建议、`start` 写成用户平时会说的一句话），用户消息就是那段话本身。不带今天的日期、昵称、作息、任务。
- 整理规则照 design.md D5：文字去空格、截短；数字取整、取到范围里，分钟取 5 的倍数；一段超过 7 次的从最后一项减，减到 0 的去掉；一共超过 52 周的从最后一段减，减到 0 的去掉；多出来的段和练习去掉；没有名字的练习去掉，没有练习的段去掉；段名、程度没写的给一句现成的（`第 1 段`/`Part 1`、`能坚持下来`/`Keep it up`）；`name` 空时用第一项练习的名字截短；`start` 空时用"开始练{name}"。整理完再过一遍 `checkRecipePackage`，还不合格当没起草出来。
- 取 JSON：去掉代码围栏，取第一个 `{` 到最后一个 `}`；`JSON.parse` 的错只记种类 `not-json`，**不许把错误的 `message` 往外带**。
- 超时用 `AbortSignal.any([AbortSignal.timeout(PLAN_DRAFT_TIMEOUT_MS), 客户端断开的 signal])`。控制器里 `res.on('close')`、`!res.writableEnded` 时断开；断开的不扣点、不写响应、不当错误记。
- 扣点、余额照 `tryWrite`：先 `hasBalance`，再调模型，成功才 `consume(…, 'plugin')`，写完才发现不够同样 402。
- 日志只有一行 `起草计划没成功 user=<编号>：<种类>`。

- [ ] **Step 1: 写会失败的测试**：整理规则逐条；`draftPlan` 发出的消息正好两条、内容等于固定说明和那段话；HTTP：成功扣一次点、余额 0 不调模型、超时和写坏了 502 不扣点、断开后模型的 signal 已经 aborted 而且没扣点；**日志**：把 `膝盖有旧伤` 放进用户的话、让假模型回一段带着它的坏 JSON、再让假模型抛出 `message` 里带着它的错误，两次都收集全部日志（`Logger` 的 `log/warn/error/debug` 和 `console`），断言没有这几个字
- [ ] **Step 2: 跑，确认失败**
- [ ] **Step 3: 写实现**
- [ ] **Step 4: 跑 `src/plugins/recipes`、`tsc`、`eslint`**
- [ ] **Step 5: 提交** `按周练习：AI 按一句话起草计划，走开就停，日志里不留写的话`

---

### Task 5: 夜里照说好的日子接着排（tasks.md 2.6）

**Files:**
- Create: `backend/src/batch-compute/plan-continue.ts`、`backend/src/batch-compute/plan-continue.spec.ts`
- Modify: `batch-compute/batch-compute.service.ts`、`batch-compute.service.spec.ts`、`planned-days.ts`、`manual-task-conflict.ts`、`schedule-prompt.ts` 和它们的测试、`batch-compute.module.ts`；`plugins/goal-plans/plan-tasks.ts`
- Delete: `batch-compute/plan-goal-context.ts`、`plan-goal-context.spec.ts`

**Interfaces:**
- Consumes: `PluginDirectory`/`PluginInstallationsService`、`UserPluginsService.listMine`、`TaskPlanService.extend`、`layOut`、`dailyHours`、`practiceTaskFields`、`planWeeks`、`planEndDate`。
- Produces:

```ts
export type PlanState = { kind: 'ready'; plan: PracticePlan } | { kind: 'notInstalled' } | { kind: 'gone' } | { kind: 'broken' };
/** 目标记着的那份计划现在怎么样。u- 开头的：删掉了、里面没有计划了是 gone，读不出来是 broken */
export function planStateOf(planId: string, installed: ReadonlySet<string>, official: PluginProvider[], mine: MinePluginRow[]): PlanState;
/** 接着排到 windowEnd；返回新建几条 */
export function continueGoal(goal: Task, plan: PracticePlan, user: User, windowEnd: string, plans: TaskPlanService, now: Date): Promise<number>;
```

**要点：**
- 在 `fetchData` 里、查任务之前做。`ready` 且没练完：接着排，不往下交；`notInstalled`：按普通目标交给模型；`gone`：不排也不交；`broken`：不排也不交，运行日志记一句；没有 `planSchedule` 的旧目标按普通目标。
- 从 `through` 的后一天开始；`through` 早于昨天（停过几晚、重新装回来）时从今天开始。排完 `through` 写成 `windowEnd`。那天是今天、钟点已经过了的不排，用 `now` 和用户时区算。
- 最后一天（用 `plan-schedule.ts` 的 `endByUser` 认）：现在的 `periodEnd` 等于按 `planSchedule.weeks` 算出来的，就跟着计划变（新的 `weeks` 一起写）；不等于，说明用户自己改过，只排到 `periodEnd`，不改回去。计划里已经没有起步的那一段：不排。
- 每个目标各自一个事务，出错记进这一晚的 `error_message`（多条用 `；` 连），接着做下一个；`tasks_created` 把练习算进去。日志里不写计划的文字。
- `buildPlannedDays` 不算带练习代号的；`buildManualSlots` 把带练习代号、没取消的也算进去（不论来源）；交给模型的"已有日程安排"同样带上练习。没有任何计划的用户，发给模型的两段文字逐字不变。
- `schedule-prompt.ts` 里方案那段（`buildPlanGoalsNote` 等）删掉；写入时方案的几条检查（3a–3d）删掉，`practice` 字段不再读。

- [ ] **Step 1: 写会失败的测试**：规格 `planning/nightly-batch`「夜里照说好的日子接着排练习」每个场景一条，连真库、固定时间；同一晚跑两遍不多出任务；一个目标的插件读不出来不影响另一个；没有计划时交给模型的文字和改之前一样（先在改之前把现在的文字存成断言）
- [ ] **Step 2: 跑，确认失败**
- [ ] **Step 3: 写实现，删掉旧的**
- [ ] **Step 4: 跑 `src/batch-compute`、`src/plugins/goal-plans`、`tsc`、`eslint`；`grep -rn "GoalPlanCatalog\|planWindow\|practiceCountInWeek" src` 没有结果**
- [ ] **Step 5: 提交** `按周练习：夜里照说好的日子接着排，不再让模型挑日子`

---

### Task 6: 新用途、最后一步的样子（tasks.md 2.8、2.9）

**Files:**
- Modify: `backend/src/plugins/recipes/recipe-purposes.ts`、`recipe-preview.ts`、`recipe-package.ts`（`RECIPE_LIMITS` 已在任务 2 加好）、`analytics/events.json` 和它们的测试

**要点：**
- 四个例子，`sample` 逐字照规格 `plugin/builder`「让 AI 起草练习计划」；英文：`Get good at push-ups in 12 weeks. I can do 5 in a row now and can train 3 times a week, 20 minutes each`、`Run 5 km without stopping in 8 weeks. I'm out of breath after 1 km now and can run 3 times a week, 40 minutes each`、`Learn the 1,000 most common Spanish words in 10 weeks. I know about half already and can study 5 times a week, 30 minutes each`、空；编号 `pushups`、`running`、`words`、`own`；标签 俯卧撑/Push-ups、跑步/Running、背单词/Vocabulary、自己写/My own。
- 用途的名字：`按周练习` / `Weekly practice`；说明：`说一句想练什么，AI 起草几个星期的计划，你改好以后排进日程` / `Say what you want to practice, AI drafts a plan for a few weeks, and it goes into your schedule once you're happy with it`。
- `purposeOf` 加 `practice`（规则见接口一节）；放在最前面判断：有 `plan` 就只有"是 `practice`"和"认不出"两种。
- `previewScenes`：有计划时第一块是 `plan`，用默认的日子和时间、空的日程、现在的时间算，`planSay`、`planCard`、`doneSay` 和真的一样；`pickTime` 是 null 时用 20:00。`page` 那一块把 `planStageCards(plan, true)` 放在最前，后面接原来的。
- `events.json`：`plugin_created.purpose`、`plugin_builder_step.purpose` 加 `practice`，`plugin_builder_step.step` 加 `planWish`、`planStages`。

- [ ] **Step 1: 写会失败的测试**：`recipe-purposes.spec.ts`（六类、颜色不重复、例子逐字）、`recipe-purpose-of.spec.ts`（有计划又有别的四种都认不出）、`user-plugins.http.spec.ts`（预览的第一块和规格里的例子逐字一样，`now` 固定；没有写任务）
- [ ] **Step 2: 跑，确认失败；Step 3: 写实现；Step 4: 跑 `src/plugins`、`src/analytics`、`tsc`、`eslint`**
- [ ] **Step 5: 提交** `按周练习：第一步多一类用途，最后一步画出怎么开始`

---

### Task 7: 手机：草稿、步骤、检查、代填（tasks.md 3.1）

**Files:**
- Modify: `frontend/lib/models/recipe_draft.dart`、`frontend/lib/models/plugin.dart`、`frontend/lib/pages/plugins/widgets/builder/{builder_flow,builder_controller,builder_texts}.dart`、`frontend/lib/services/api_service.dart`、`frontend/lib/services/analytics/usage_events.dart`、`frontend/test/plugin_builder_{flow,provider}_test.dart`、`frontend/test/plugin_models_test.dart`
- Create: `frontend/lib/models/recipe_plan_draft.dart`

**Interfaces:**
- Produces（任务 8、9 用）：

```dart
class PracticeDraft { String title; int timesPerWeek; int minutes; String howTo; }          // 缺省 3 次、20 分钟
class PlanStageDraft { String name; int weeks; String outcome; List<PracticeDraft> practices; } // 缺省 4 周、一项空的
class PlanDraft { String start; List<PlanStageDraft> stages; }                              // fromJson / toJson / copy
// RecipeDraft 多一个 PlanDraft? plan；null 是不要计划
class RecipeScene … final class PlanScene extends RecipeScene { say, reply, card, agree, done, taskTitle, taskTime }
// BuilderController
Future<void> draftPlan();          // 起草；成功自动进 planStages
void writeOwnPlan();               // 自己写：放一段空的，进 planStages
void cancelDraft();                // 离开这一步、离开页面时调
bool get drafting; String? get draftError; bool get canDraft; bool get planByAi;
String get wish; set wish(String value);   // 用现成的 material
```

**要点：**
- `PurposeKind.practice`；`BuilderStep.planWish`、`planStages`；`stepsOf(practice)` 是 `[planWish, planStages, result]`。`_fits` 对 `practice` 在新建、还没有计划时也成立（`plan == null` 而且别的都空）；编辑时不放行。编辑时开头那一步是 `planStages`，步数照样 `3/4`、`4/4`。
- `purposeOf` 的新规则放最前面，和后端同一组情况。
- 检查（`BuilderProblem` 新加）：`planMissing`（还没有计划，写在按钮上方）、`planStageName`、`planPractice`、`planOutcome`、`planTooOften`、`planTooLong`；太长用现成的 `tooLong`。位置照接口一节。`stepForPath`：`plan.*`、`name`、`intro`、`icon.*` 都回 `planStages`。
- 代填：简介按段算（各段次数不同写 `3–4`）；想开始时的话，AI 起草的用它给的、当作用户写的不再动，自己写的跟着名字变；图标上的字跟着名字。
- 起草：`ApiService.draftPlan(wish, language, cancelToken)`，这一个请求 `receiveTimeout` 60 秒；取消的不算失败、不显示原因；写回来以后名字、说法、段整个换掉；失败时原来那份不动。结果记在点的那个例子上，和 `tryWrite` 一样。

- [ ] **Step 1: 写会失败的测试**：读进来再存内容不变（带和不带计划）；`purposeOf` 同一组情况；每条检查刚好合格和刚好超一；`stepForPath`；代填（跟着改、改过不再动、"练字"）；起草成功、失败、取消、换例子时各是什么样；旧插件（没有计划）读进来再存一字不变
- [ ] **Step 2: 跑，确认失败；Step 3: 写实现；Step 4: 跑这几个测试文件和 `l10n_parity_test.dart`、`dart analyze lib test`**
- [ ] **Step 5: 提交** `按周练习：手机的草稿、步骤、检查和代填`

---

### Task 8: 手机：想练什么、逐段改（tasks.md 3.2、3.3）

**Files:**
- Create: `frontend/lib/pages/plugins/widgets/builder/plan_steps.dart`、`frontend/lib/pages/plugins/widgets/builder/plan_stages.dart`、`frontend/test/plugin_builder_plan_test.dart`
- Modify: `frontend/lib/pages/plugins/plugin_builder_page.dart`

**要点：**
- 对照 `mockups/plugin-builder-app.html` 编号 2 到 9。颜色、字号、圆角只用 `context.colors`、`AppText`、`AppRadius`；现成的控件（`BuilderInput`、`BuilderCard`、`ExampleChips`、`StepColumn`、`StepNote`、`BasicsFields`、`DropdownButton` 的写法）能用就用。
- 段卡照 `record_fields.dart` 的 `_FieldCard`：收起一张卡，点一下在原处展开；有错自己展开；改好了不自己收起。展开后右上角有"收起"。最后一段不能删，最后一项练习不能删。
- 分钟的下拉是 5 到 120、每 5 一档；草稿里不是 5 的倍数的也要能显示。
- 已经有一份计划时：起草按钮换成 `pluginBuilderPlanRedraft`，不显示"也可以自己一项一项写"，"下一步"能点。
- 正在起草时两个按钮和例子都点不了；离开这一步、离开页面都调 `cancelDraft`。
- 320 宽、最大字号不溢出；两列放不下时换行。

- [ ] **Step 1: 写会失败的组件测试**：规格「让 AI 起草练习计划」「一段一段地改计划」里界面能看到的每个场景；320×640 和 1.5 倍字号不溢出；英文界面没有汉字（计划内容除外）
- [ ] **Step 2: 跑，确认失败；Step 3: 写实现；Step 4: 跑新测试和 `plugin_builder_page_test.dart`、`dart analyze lib test`**
- [ ] **Step 5: 提交** `按周练习：手机上写一句起草，逐段改`

---

### Task 9: 手机：最后一步、更多设置、删除时说清楚（tasks.md 3.4、3.5）

**Files:**
- Modify: `frontend/lib/pages/plugins/widgets/builder/{result_step,more_step}.dart`、`frontend/lib/pages/plugins/{plugin_detail_page,plugin_list_page}.dart`、`frontend/lib/pages/settings/plugins_manage_page.dart`，对应测试

**要点：**
- `PlanScene`：对照原型编号 10；最后那句下面画一条任务卡片，样子照聊天气泡里的"·"行（`message_bubble.dart` 的 `_buildTaskLine`），能抽出来共用就抽。`page` 那一块每项标题下面多一行正文（`card_list` 的 `body`）。
- 更多设置最下面多一块"练习计划"：没有时一个"＋ 加一份练习计划"，有时是逐段的卡、开始时说的话和"不要这份计划"。加进来的计划开始时说的话按"自己写"代填一次。编辑时说明用 `pluginBuilderPlanEditNote`。
- 删除确认（详情页、列表页）：`hasPlan` 时多一段 `pluginDeletePlanNote`。卸载确认（详情页、管理页）：`isPlan` 用方案那句；不是 `isPlan` 但 `hasPlan` 的，普通那句后面再加方案那句。

- [ ] **Step 1: 写会失败的测试；Step 2: 跑，确认失败；Step 3: 写实现；Step 4: 跑相关测试、`dart analyze lib test`，最后全量 `flutter test --no-pub` 一次**
- [ ] **Step 5: 提交** `按周练习：手机最后一步画出怎么开始，更多设置能加计划，删除时说清楚`

---

### Task 10: 网页：草稿、步骤、检查、代填（tasks.md 4.1）

**Files:**
- Modify: `web/src/builder/{draft,flow,autofill,state,problems,tabDraft}.ts`、`web/src/analytics/events.ts`、`web/src/api.ts`、`web/src/plugins/types.ts` 和对应的 `*.test.ts`、`web/src/builder/fixtures.ts`

**Interfaces:**
- Produces（任务 11 用）：

```ts
export type Practice = { id: string; title: string; timesPerWeek: number; minutes: number; howTo: string };
export type PlanStage = { id: string; name: string; weeks: number; outcome: string; practices: Practice[] };
export type Plan = { start: string; stages: PlanStage[] };
// Draft 多一个 plan: Plan | null
// Act 多：{ type: 'ownPlan' } | { type: 'drafted'; exampleId: string; plan?: { name: string; start: string; stages: unknown[] }; reason?: string }
// Work 多：byAi?: boolean; draftError?: string
```

**要点：**
- 规则和任务 7 一字不差地对应（同一组测试名）；`api.ts` 里 `CHANGES` 的例外加上 `plan-draft`（起草不算改了插件）；`tabDraft.ts` 的 `FORMAT` 加一。
- 固定数据来自手机那两份 JSON（`fixtures.ts` 读 `frontend/test/fixtures/`），已经带上新用途和新上限。

- [ ] **Step 1–4** 同任务 7（测试、失败、实现、`tsc -b --force`、`npm run lint`、相关测试）
- [ ] **Step 5: 提交** `按周练习：网页的草稿、步骤、检查和代填`

---

### Task 11: 网页：两步、最后一步、更多设置、确认（tasks.md 4.2–4.4）

**Files:**
- Create: `web/src/builder/plan.tsx`
- Modify: `web/src/builder/{steps,result,more}.tsx`、`web/src/builder/useBuilder.ts`、`web/src/pages/{PluginBuilder,PluginDetail}.tsx`、`web/src/theme.css`、现有的浏览器测试或组件测试文件

**要点：**
- 对照 `mockups/plugin-builder-web.html` 编号 1 到 13。样式能用现成的类就用，新的类放在 `theme.css` 新建插件那一段。
- 起草：`AbortController`，离开这一步（后退、返回）、组件卸载、刷新都断开；断开的不显示原因。请求没返回时不能再点。`sameUser` 的检查照 `tryWrite`。
- 已经有一份计划时：起草按钮换成 `pluginBuilderPlanRedraft`，不显示"也可以自己一项一项写"，"下一步"能点。
- 段卡：收起时是一个 `button`（`aria-expanded`），键盘按回车展开后焦点到第一个输入框（照 `FieldCard`）；下拉用原生 `select`；加一段、加一项之后焦点进新的那个（`useFocusNew`）。
- 确认框：删除多一段；卸载的文字规则和手机一样。
- 390、320 宽不横向滚动；iPhone 的 Safari 点输入框不放大（输入框字号 16，现有规则已覆盖，新控件别漏）。

- [ ] **Step 1–4** 写测试（含 `web/plugin-builder`「起草计划时走开」每个场景）、确认失败、实现、`tsc -b --force`、`npm run lint`、`npm test`、`npm run build`
- [ ] **Step 5: 提交** `按周练习：网页上起草、逐段改，最后一步画出怎么开始`

---

### Task 12: 文档（tasks.md 5.1）

**Files:** `openspec/prd.md`、`openspec/design.md`、`openspec/arch.md`、`docs/architecture.md`、`docs/agent-architecture.md`、`docs/database.md`、`deploy/README.md`、`README.md`（有写到插件用途的地方）

- [ ] 逐处按代码写现状，不写历史；`grep -rn "plan_start_stage\|plan_practice\|GoalPlanCatalog\|拆解方案" docs openspec/*.md deploy/README.md README.md` 的每一处都对得上代码
- [ ] 提交 `按周练习：基线和说明文档写上练习计划`

### Task 13: 整体验证（tasks.md 6.1、6.3）

- [ ] 三路合到 `CurryXuXiaoGang/按周练习`，`bash deploy/ci/changes.sh "$(git merge-base origin/main HEAD)" HEAD` 列出的每一组全量跑过，后端和手机不同时跑
- [ ] 真启动后端（假登录服务、假模型按剧本回话，`batch_compute` 的时段写成 0），网页用真的 Chrome 走一遍：建一份、开始练、说行、改时间、撤销、删除插件；手机在 iPhone 和 Android 模拟器上走同样的一遍；日历里的条数、时间和卡片上写的一样，留截图
- [ ] 起草到一半断开，假模型服务看到连接断了，余额不变
- [ ] 总审（最强的模型）看整个分支，修一轮，再审一次
