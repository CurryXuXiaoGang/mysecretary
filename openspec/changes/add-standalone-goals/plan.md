# 目标可以不拆任务 Implementation Plan

> **For agentic workers:** 用 superpowers:subagent-driven-development 逐个任务做，每个任务先写失败的测试（TDD）。

**Goal:** 目标可以只设定不拆任务（含季目标）、复盘页按周月季年切换并能自己标达成、任务可选归到一个目标。

**Architecture:** `tasks` 表加 `auto_split`、`goal_id` 两列；后端 `tasks` 模块负责拆不拆、归属、周期复盘和两个页面写接口；手机和网页只显示服务端给的东西。聊天部分和 PR #174 撞文件，排最后。

**Spec:** `openspec/changes/add-standalone-goals/`（proposal.md、design.md、specs/**）。计划和规格冲突时按规格。

本计划给出接口、文件和必须覆盖的场景，不预先贴完整代码；实现者照规格场景先写测试。

## Global Constraints

- 迁移只加列、可重复执行、不改不删已有数据；已有目标（`auto_split` 为空）视为「拆」。
- 所有按用户的查询带 `user_id`。
- 使用统计不加事件、字段、取值。`review_viewed` 只在按月看时记，按周、季、年看都不记（手机要有测试）。
- 与隐私政策 V3.9 一致：写建议发给模型的项目和现在一样，只是范围换成所选那一期和同类型前一期；「之前到期」「以后到期」两组写建议和复盘页聊天都不发（要有测试）。聊天查任务、看任务详情时多带的只有「目标拆不拆」和「任务归到哪个目标」（详情页带目标标题）。手机和浏览器不多存东西，网页只在地址里带正在看的那一期。
- 面向用户的文案中英文一起写（后端 `backend/src/i18n/messages.ts`，手机两份 ARB，网页 `web/src/i18n.ts`）。
- 手机样式用 `context.colors`、`AppText`、`AppRadius`，不写裸色值；网页用 `web/src/theme.css` 的变量。
- 仓库公开：测试和文档里不放真实个人内容、密钥、邮箱。
- 提交信息中文，结尾 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`。不 push、不开 PR（控制者做）。
- 后端验证：`cd backend && ./node_modules/.bin/vitest run <文件>`、`./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`、`npm run lint`。本机 5432 有测试用数据库；不要和别的测试并行跑。
- 网页验证：`cd web && ./node_modules/.bin/vitest run`、`npm run build`、`npm run lint`。
- 手机验证：`cd frontend && /Users/cxu160/development/flutter/bin/flutter test --no-pub`、`/Users/cxu160/development/flutter/bin/dart analyze .`（不要用 `flutter analyze`，中文路径会崩）。

## 共用的接口（各任务照这里的名字）

层级：`1=年, 5=季, 2=月, 3=周, 4=日`。目标 = level 1、5、2、3。大小顺序 `1 > 5 > 2 > 3`。

周期编号：周 `2026W53`（ISO 周）、月 `2026-12`、季 `2026-Q4`、年 `2026`。`view` 取值 `week|month|quarter|year`。

`GET /tasks/review?view=&period=`：都不带 = 当月；只带 `view` = 那种视图的当前期；带 `period` 时视图由编号格式决定，同时带了不一致的 `view` 返回 400。返回：

```ts
{ view, period, start, end, previous: string | null, next: string | null,
  planned, done, percent, periods, postponed,            // 和现在一样
  goals: ReviewGoal[], goalCounts: { total, achieved, unconfirmed },
  overdueGoals: ReviewGoal[], overdueCount: number,
  laterGoals: ReviewGoal[], laterCount: number }
ReviewGoal = { id, title, level, periodStart, periodEnd, outcome: 'achieved'|'missed'|'unconfirmed'|'ongoing',
               note: string | null, split: boolean, practices: number }  // practices: 记成没做到会一起删掉几次练习
```

不再返回 `month`、`previousMonth`、`nextMonth`。

`GET /review-advice?period=`、`POST /review-advice { period, seen? }`：返回形状不变。

`PATCH /tasks/:id/outcome { status: 1|2|4, note?: string }`：只接受目标，返回 `{ success: true }`。
`PATCH /tasks/:id/goal { goalId: string | null }`：只接受没有 `parent_id` 的日级任务，返回 `{ success: true }`。
编号不合法或不是自己的任务：404 `task_not_found`；类型不对：400 带原因。

`GET /tasks/:id` 在现有返回上多：
- 日级任务：`goal: { id, title, level, from: 'split'|'link' } | null`；`goalOptions: { id, title, level }[]`（`from` 是 `split` 时为 `[]`）。
- 目标：`split: boolean`、`outcome`、`practices: number`、`linked: { total, done, tasks: { id, title, periodStart, status }[] }`（从它拆出来的和归到它的日级任务，最多 20 条，日期从近到远，不含取消的）。

聊天请求的复盘上下文：`{ type: 'review', period }`。

---

### Task 1: 数据列、季层级、拆不拆、归属、删除修正（后端核心）

**Files:**
- Create: `backend/migrations/2027-01-02-standalone-goals.sql`、`backend/src/tasks/goal-levels.ts`
- Modify: `backend/src/tasks/entities/task.entity.ts`、`task-undo.service.ts`、`tasks.service.ts`、`task-plan.service.ts`（计划目标写 `autoSplit: true`）、`backend/src/review-advice/advice-prompt.ts`（层级名加季）、`backend/src/i18n/messages.ts`、`deploy/README.md`（迁移表加一行）
- Test: 新 `backend/src/tasks/standalone-goals.migration.spec.ts`（照 `plan-schedule.migration.spec.ts`）、新 `backend/src/tasks/goal-split.service.spec.ts`（连真库，照 `tasks.delete.service.spec.ts` 的起法）

**Produces:**
- 实体 `autoSplit: boolean | null`（列 `auto_split boolean NULL`）、`goalId: string | null`（列 `goal_id bigint NULL`，不建外键）。
- `goal-levels.ts`：`GOAL_LEVELS = [1,5,2,3]`、`isGoal(level: number): boolean`、`goalRank(level: number): number`（年 4、季 3、月 2、周 1、其他 0）、`isSplit(task: Pick<Task,'autoSplit'>): boolean`。
- `TasksService.createTask` 行为：level 4 且 `parentId` 指向本人一个不拆的目标 → 存成 `goalId`、`parentId` 空；`goalId` 不是本人目标 → `TaskUpdateError('task.badGoal')`；给了 `goalId` 又有 `parentId`、或非日级带 `goalId` → 同样报错；日级带 `autoSplit` 忽略。
- `TasksService.updateTask` 行为：`fields.autoSplit === false`：日级 → `TaskUpdateError('task.onlyGoalSplit')`；有 `planSchedule` → `TaskUpdateError('task.planAlwaysSplit')`；否则删掉 `parentId` 指向它、`level=4`、`status=1`、`periodStart >= 用户时区今天` 的任务（记进同一撤销批次），返回值带 `splitRemoved: number`。`fields.goalId`（string 或 null）：只许 level 4 且 `parentId` 为空，目标须本人且是目标，否则 `TaskUpdateError`。
- `TASK_COLUMNS` 加 `auto_split`、`goal_id`（旧快照没有这两项时写回 null）。
- `deleteTaskSubtree`：先取全部后代一次；已完成的解挂，其余全删（含挂在已完成后代下面的）；撤销能把树原样放回。
- 季：`tasks.service.ts` 里所有 `t.level < 4`、`IN (1,2,3)`、按 `level` 升序的地方改成认 5，且季排在年和月之间（目标列表、祖先链、层级查询、按月查）。

**必须覆盖:** `specs/task/goal-split`「改成不拆」「撤销」「照计划排的」；`specs/task/goal-link` 全部服务层场景（归到不拆的、拆出来的不能改归、别人的目标、删目标再撤销归属回来）；`specs/task/hierarchy` 级联删除三个场景加撤销；迁移可重复执行、与实体一致、旧快照可撤销。

### Task 2: 按周期复盘和建议

**Files:**
- Create: `backend/src/tasks/review-period.ts`（及 `.spec.ts`），删 `review-month.ts`（`MONTH_PATTERN` 若别处仍用就挪过来并保持导出）
- Modify: `monthly-review.ts`、`tasks.service.ts`（`getMonthlyReview`、`getReviewGoals`）、`tasks.controller.ts`、`review-advice/{service,controller,advice-prompt,entities}.ts`、`i18n/messages.ts`
- Test: 现有 `tasks.review.http.spec.ts`、`monthly-review.spec.ts`、`review-advice/*.spec.ts`

**Produces:**
- `review-period.ts`：`type ReviewView = 'week'|'month'|'quarter'|'year'`；`interface Period { view: ReviewView; key: string; start: string; end: string }`；`parsePeriod(key: unknown): Period | null`；`periodOfDate(view: ReviewView, date: string): Period`；`shiftPeriod(p: Period, by: 1|-1): Period`；`requirePeriod(value: unknown): Period`（错了抛 400 `t('task.badMonth')` 改文案为「时间段写错了」）。
- `TasksService.getMonthlyReview(userId, periodKey, today)` 返回「共用接口」的形状（名字不改，chat 和 review-advice 在用）；`getReviewGoals(userId, periodKey, today)` 仍返回 `{ goals, goalCounts }`。
- 目标列法：到期日在 `[start,end]` 且 `goalRank(level) <= 视图等级`（周 1、月 2、季 3、年 4），大的在前、同级到期早的在前，最多 20。`overdueGoals`/`laterGoals` 只在当前期、只列 `goalRank == 视图等级`；overdue = `periodEnd < start` 且 status=1；later = `periodEnd > end` 且 status≠3。
- `previous`：有 `最初日期 < start` 的未取消日级任务，或有会在更早周期里列出的未取消目标；`next`：`end < today` 时给下一期。
- `ReviewGoal.split = isSplit`，`practices` = 该目标有 `planSchedule` 时未到钟点的练习数（用 `isUpcomingPractice`），否则 0。
- 建议：`review_advices.month` 列直接存周期编号，实体属性名不改；`get/textOf/write` 的参数是周期编号；`AdviceInput.month` 改名 `period`（`Period`），提示词里「这个月/上个月/复盘的月份/这个月到期的目标」按视图写成 周/月/季/年 对应说法（月视图的中英文逐字保持现在的样子）。`digestOf` 只用现有那几项，goals 里只取现有字段（id,title,level,periodStart,periodEnd,outcome,note），这样旧的月建议不会因为新字段变成过时。
- 上一期：`shiftPeriod(p,-1)`。

**必须覆盖:** `specs/task/monthly-review` 全部场景（跨年周 2026W53、W53/W01 边界、按季、翻页、只列同级、过了年才标）；`specs/task/review-advice`「各周期分开存」「以前的月建议还在」（用旧算法的 digest 插一行，读出 `outdated=false`）；原有测试只改参数名和字段名，别的断言尽量不动。

### Task 3: 页面写接口、详情多返回、夜间排期

**Files:**
- Modify: `tasks.controller.ts`、`tasks.service.ts`、`batch-compute/batch-compute.service.ts`、`i18n/messages.ts`
- Test: 新 `tasks.goal-page.http.spec.ts`（照 `tasks.delete.http.spec.ts`）、`batch-compute.service.spec.ts`

**Produces:** 「共用接口」里的两个 PATCH 和详情字段。两个页面操作各记成单独一批撤销（`randomUUID()`，`sourceMessageId: null`），不记 `task_changed`（`updateTask` 加参数跳过统计）。outcome 复用 `updateTask`（含练习目标记没做到删练习）。`goalOptions`：本人未完成（status=1）目标里起止包含任务最初日期（`originalDate ?? periodStart`）的，加上当前归的那个；大的在前。
夜间排期：取目标条件 `level IN (1,5,2,3)`、`status=1`、`auto_split IS DISTINCT FROM false`、`period_end >= 运行当天`；模型返回的 `parent_id` 不在交给它的目标里就置空；`existingChildDays` 也算 `goalId`。照计划排的目标（`continuePlans`）不受归属影响，过期的照旧跳过。

**必须覆盖:** `specs/task/goal-outcome`「在页面上记结果」四个场景、别人的数据 404、练习目标记没做到再撤销；`specs/task/goal-link`「详情页选」「改期以后」「有归到它的事」；`specs/planning/nightly-batch`：不拆和过期的不进模型输入、编造的 parent_id 被去掉、归属算当天已有。

### Task 4: 网页（复盘页和任务详情页）

**Files:**
- Modify: `web/src/pages/{Review,ReviewGoals,ReviewAdvice,TaskPage,Settings}.tsx`、`web/src/{i18n.ts,theme.css,types.ts}`、`web/src/chat/*`（复盘上下文带 `period`）
- Test: `web/src/review.test.tsx`、任务详情相关测试

**做什么:** design.md [F1][F2][F3] 编号 0–9；原型在 `~/curryxuxiaogang/goals-without-tasks-prototype/web.html`。要点：
- 复盘页顶部 `周 | 月 | 季 | 年`（按钮组，`aria-pressed`），翻页箭头，标题：周「12月28日 – 1月3日」、月「2026年12月」、季「2026年第4季度」/「Q4 2026」、年「2026年」。地址 `/review?view=week&period=2026W53`，刷新、从详情返回还在原处；旧的 `?month=` 不再认。
- 「到今天为止」= `next === null`。`review_viewed` 不在网页记（现在也没记）。
- 三组目标：之前到期还没确认、这X的目标 · 达成 n / m（X 按视图：周/月/季/年；月、季、年多一句「包含这期间到期的更小目标，标一次到处都变」）、以后到期。每个目标：标题（点进详情）、「级别目标 · 到 日期（· 不拆任务）」、两个按钮「达成了」「没做到」（`aria-pressed`），再点一次回到未完成；没做到时出现原因输入和「保存」。`practices > 0` 时点没做到先 `window.confirm` 写明会删几次练习。请求失败写原因、状态不变；成功后重取整页。没有目标且是当前期：写一句怎么定。
- 详情页：日级任务一行「目标」（`from==='split'` 只显示名字；否则 `<select>`，含「不归」）；目标页写「不拆任务」、结果按钮、「归到这个目标的事 n 件，打勾 m 件」列表（`total` 为 0 不显示）。层级名加季（`levels` 数组下标不能再用 `level-1`）。
- 设置页入口和页面标题改「目标与复盘」/ "Goals & review"。
- 聊天框提示词随视图（「跟秘书说说这周…/这个月…/这一季…/今年…」）。

**必须覆盖:** `specs/web/review` 和 `specs/task/monthly-review`「App 的复盘页」场景；`goal-outcome`「点错了」「失败」。320 宽无横向滚动。

### Task 5: 手机（复盘页和任务详情页）

**Files:**
- Modify: `frontend/lib/pages/review/*.dart`、`pages/calendar/task_detail_page.dart`、`pages/settings`（入口文字）、`models/{monthly_review,task,chat_context,review_advice}.dart`、`services/api_service.dart`、两份 ARB（改完跑 `flutter gen-l10n`，生成文件一起提交）
- Test: `frontend/test/` 现有复盘、详情测试

**做什么:** 和 Task 4 一样的内容和文字。切换用 `SegmentedButton`；没做到原因用 `TextField` 加「保存」；目标选择用底部弹层单选；练习确认用 `showDialog`。`review_viewed` 的 `month_offset` 只在月视图记（`month_offset` = 当月与所看月份相差的月数）。详情页 `_buildBreadcrumb` 层级名加季（`levelLabel` 加 5）。
`models/monthly_review.dart` 改为按 `view`/`period` 字符串，不认识的字段给默认值。

**必须覆盖:** 同 Task 4 的场景写组件测试，含 320 宽大字号不溢出、英文界面没有汉字。

### Task 6: 聊天（和 PR #174 撞，最后做）

**Files:**
- Modify: `chat/llm.service.ts`、`chat/prompts/system-prompt.{zh,en}.ts` 和黄金文件、`chat/prompts/page-context.ts`、`chat/chat-context.ts`、`chat/chat.service.ts`、`chat/claim-guard.ts`、`i18n/messages.ts`
- Test: `llm.service.*.spec.ts`、`chat.review-context.spec.ts`、`prompts/*.spec.ts`、`claim-guard.*.spec.ts`

**做什么:**
- 工具：`query_tasks` 结果多 `autoSplit`（目标才带，布尔）、`goalId`；层级说明 `1=年 5=季 2=月 3=周 4=日`；`create_task` 加 `auto_split?: boolean`（目标才用，缺省 false 即写 `autoSplit:false`）、`goal_id?`；`update_task` 加 `auto_split?`、`goal_id?`（空字符串表示解除归属），结果带 `removed_tasks` 条数；`decompose_task` 对不拆的目标返回错误 `plan.error.notSplit`。工具里的 `TaskUpdateError` 都转成 `{ error }`。
- 提示词第 3 条改写（中英文）：按 `specs/task/goal-split` 和 `specs/chat/assistant-behavior` 决定拆不拆，不反问；不拆时回一句「记好了「X」，N月N日到期。要排进日程跟我说一声」；周期只剩 3 天内时先问这期还是下期；加一句归属怎么做（用户说「这个算我X目标的」→ `update_task` 带 `goal_id`，对得上两个先问）和改主意怎么做。编号顺序保持连续（现有测试检查）。
- 拦截：用户这句话里有「目标」/"goal"、这一轮没有成功改任务、回复说「记下了」类 → 和复盘页一样走重做（复用 `claimsNoted`）。
- 复盘上下文：`{type:'review', period}`，校验用 `parsePeriod`；提示词里「这个月」按视图说；`recordedText` 按周期写名字（月视图逐字不变）。任务详情上下文带归属目标名。`page-context.ts` 层级名加季。

**必须覆盖:** `specs/chat/*`、`specs/chat/page-context` 场景；不带上下文、不带新功能时黄金文件只多改过的那几行。

### Task 7: 原型图、文档、真模型评测脚本

**Files:**
- Create: `openspec/changes/add-standalone-goals/mockups/{review-app,review-web}.html`（照 `openspec/mockup-template.html`，编号同 design.md）
- Modify: `openspec/{prd,design,arch}.md`、`docs/{architecture,agent-architecture,database}.md`、`README.md`
- 仓库外：`~/curryxuxiaogang/goals-eval/`（脚本和 README），**不提交**

评测脚本：中英文各一组话（只定目标、明说不拆、说节奏、说节奏但不排、年末、归属、改主意），每句看调了哪个工具、`auto_split` 是什么、有没有建任务；默认用假模型跑通；接真模型的开关从环境变量读，脚本里不写取令牌的方法。控制者在跑真模型前要先问协调方。
