# 复盘归类实现计划

规格：`specs/task/review-categories/spec.md`；设计：`design.md`；原型：`mockups/`。冲突时以规格为准。

## Global Constraints

- 仓库公开：测试、注释、提交里不放真实个人内容、密钥、邮箱。
- TDD：先写失败的测试，看到红，再写实现到绿。只跑相关测试文件：`./node_modules/.bin/vitest run <文件> --maxWorkers=2`。不跑全量（交给 CI）。不要重新装依赖。
- 这台机器负载高。整包构建、全量测试、`flutter build` 之类的重活要加锁排队：`lockf -k /tmp/mysecretary-heavy.lock <命令>`。
- 不改 `backend/src/chat/`、不改插件目录。不用 git stash。不加使用统计事件、字段、取值。
- 文案中英文一起写。手机样式只用 `context.colors`、`AppText`、`AppRadius`；网页用 `web/src/theme.css` 的现有类和变量，新样式只加几行。不引图表库：横条用两端现有的那一根。
- 三个任务同时在做：只改、只 `git add` 自己任务列出的目录，提交时写明路径（`git commit -m ... -- <路径>`），不用 `git add -A`。提交信息中文，结尾 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`。不 push、不开 PR。

## 接口约定（三个任务都照这里）

大类键和固定顺序：`work growth health mind family social finance chores leisure other`。
中文：工作、学习成长、健康、心理、家庭、社交、理财、生活事务、兴趣休闲、其他。英文：Work、Learning、Health、Wellbeing、Family、Social、Money、Chores、Leisure、Other。
`major` 是自带的键或自定义大类名；`CategoryView.majors: string[]` 是已有的自定义大类。排列：自带（不含其他）、自定义、其他、还没归类。

`period` 是复盘的周期编号（`2026W53`、`2026-12`、`2026-Q4`、`2026`），写错 400（沿用 `requirePeriod`）。

```ts
type Major = string;   // 自带的键或自定义名
interface Item {           // 同一组里同名的事合成一行
  title: string;           // 去掉逾期前缀
  count: number;
  minutes: number;
  major: Major | null;     // null = 还没归类
  sub: string | null;
  taskIds: string[];
  goal: { goalId: string; title: string; guessed: boolean } | null;
}
interface Totals { count: number; minutes: number }
interface GoalGroup extends Totals { goalId: string; title: string; level: number; items: Item[] }  // level: 1年 5季 2月 3周
interface MajorGroup extends Totals { major: Major | null; items: Item[] }
interface CategoryView {
  period: string;
  total: Totals & { untimed: number };       // untimed：没写时长的件数
  pending: number;                           // 再点「AI 归类」会处理的件数
  goals: GoalGroup[];                        // 大目标在前，同级时间多的在前
  others: MajorGroup[];                      // 没有目标的事，按大类
  categories: MajorGroup[];                  // 全部的事，按大类
  subs: Partial<Record<Major, string[]>>;    // 已有的小类
}
```
`MajorGroup` 按固定顺序、空的不给，`major: null`（还没归类）排最后。组内：`categories` 里按小类聚在一起，其余按时间多的在前。

| 接口 | 请求 | 返回 | 错误 |
|---|---|---|---|
| `GET /api/review-categories?period=` | | `CategoryView` | 400 |
| `POST /api/review-categories/classify` | `{ period }` | `CategoryView`（只做一批） | 402 `{code:'INSUFFICIENT_CREDITS', message}`；409 另一处正在归类；502 没归成（不扣点） |
| `PUT /api/review-categories/label` | `{ taskId, major, sub }`（sub 为 null 或 ≤20 字） | `{ success: true }` | 400；404 不是自己的日级任务 |
| `POST /api/review-categories/goal` | `{ taskIds: string[], goalId: string, accept: boolean }` | `{ success: true }` | 400 目标或任务不对；404 |

前端行为：点「AI 归类」后，返回的 `pending > 0` 且比上一次少就接着请求，每次用返回值刷新这一块；否则停。归类中按钮灰掉，写「归类中，还剩 N 件」。离开页面或换周期就停。失败时显示服务端的 `message`，402 给充值入口（和「让秘书写几句」一样）。成功扣过点后刷新余额（同样照「让秘书写几句」）。请求超时设 60 秒。旧服务端没有接口（404）时整块不显示。`total.count === 0` 时整块不显示。改分类、认可、否掉以后重取。页面重取复盘数据时（勾选、聊天回复完、记目标结果后）这一块也安静地重取。

文案（键名两端各照自己的习惯）：

| 中文 | 英文 |
|---|---|
| 时间花在哪 | Where the time went |
| 打勾 {count} 件 · {time}，按计划时长算 | {count} checked off · {time}, by planned length |
| {count} 件没写时长，只计件数 | {count} without a length, counted only |
| 按目标 / 按分类 | By goal / By category |
| {count} 件 · {time} | {count} · {time} |
| {h} 小时 / {m} 分钟 / {h} 小时 {m} 分钟 | {h} h / {m} min / {h} h {m} min |
| 还没归类 | Not sorted yet |
| AI 归类（还有 {count} 件） | Sort with AI ({count} left) |
| 归类中，还剩 {count} 件 | Sorting, {count} left |
| 会把这些事和目标的标题发给 AI。每 40 个名字通常扣 1 点，归过的不再扣。 | Sends these task and goal titles to the AI. Usually 1 point per 40 names; sorted ones aren't charged again. |
| AI 猜的 / 对 / 不对 | AI guess / Yes / No |
| 改分类 | Change category |
| 大类 / 小类（可不填） / 保存 / 取消 | Category / Subcategory (optional) / Save / Cancel |
| 同名的事会一起改。 | Applies to everything with this name. |

版面（见原型）：复盘页里放在目标几组之后、「什么时段最容易做完」之前。标题、合计一行、按目标/按分类切换（默认按目标）、一张卡片：每组一行（名称，目标组后面跟层级名；右边件数和时间；下面横条 = 该组分钟数 ÷ 当前列出的组里最大的分钟数，全是 0 时按件数），默认收起，点开列事。按目标看：先目标组，再 `others`。按分类看：`categories`。事那一行：标题，下面「{件数和时间} · 小类」（按目标看时再带大类名）；`guessed` 的带「AI 猜的」标记和「对」「不对」；`major` 非空的带「改分类」（用 `taskIds[0]`）。下面是「AI 归类」按钮（`pending > 0` 才有）和那句说明。网页改分类用现有 `Dialog`，手机用底部弹层。

---

## 改动（覆盖下文冲突处）

归到哪一级跟着切换走（design.md D2a）；候选目标是盖得住这件事的所有目标，一批最多 40 个名字且目标不超过 60；`CategoryView.estimatedPoints`；`Item.sameName`；扣点说明和改分类弹窗的文案按规格。

## Task 1: 后端

只改 `backend/`、`deploy/README.md`。

- 迁移 `backend/migrations/2027-01-03-review-categories.sql`（可重复执行，只加）：
  - `review_labels(user_id bigint, title_hash varchar(64), major varchar(8) NOT NULL, sub varchar(20), by_user boolean NOT NULL DEFAULT false, asked_goal_ids jsonb NOT NULL DEFAULT '[]', goal_ids jsonb NOT NULL DEFAULT '[]', rejected_goal_ids jsonb NOT NULL DEFAULT '[]', updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, title_hash))`
  - `review_label_claims(user_id bigint PRIMARY KEY, claimed_at timestamptz NOT NULL)`
  - 实体；`users/account-purge.service.ts` 的 `PERSONAL_TABLES` 和 `users/testing/purge-entities.ts` 加两张；`deploy/README.md` 迁移表格加一行。迁移测试照 `review-advice/review-advice.migration.spec.ts`。
- 新模块 `backend/src/review-categories/`（module、controller、service、纯函数文件、提示词文件），注册进 `app.module.ts`。照 `review-advice/` 的写法（占位、余额、扣点、模型注入符号、http 测试用真库 + 模型替身）。
- 哪些事：和复盘总数同一批——日级、`status=2`、`COALESCE(original_date, period_start)` 落在这一期（看 `tasks.service.ts` 的 `FIRST_DATE`）。「事的日期」也用这个。
- 时间：`estimated_duration_min`；没有但有起止时间的用差值（跨零点加 24 小时）；都没有记 0 并计入 `untimed`。
- 名字：`splitOverduePrefix(title).title`，压空白、去首尾；摘要 = 转小写后的 SHA-256 十六进制。
- 自己的归属：有 `parent_id` 时沿上级链走到最上面的没取消的目标；否则 `goal_id` 指向的自己的目标，同样走到最上面。链要防环。查询都带 `user_id`。
- 候选目标：自己的、没取消、没有「没取消的目标」做上级、和这一期有重叠；大的在前，最多 30 个。某件事可选的 = 候选里起止盖住事的日期的。
- 猜的目标（读时算）：没有自己归属、有分类记录的事，从 `goal_ids` 里挑还是候选、盖住日期、不在 `rejected_goal_ids` 的，取层级最大（`goalRank`）的，`guessed: true`。
- 待归类（pending 按件数）：没有分类记录；或者没有自己归属且有可选目标不在 `asked_goal_ids` 里。
- classify：没有待归类直接返回视图（不调模型不扣点）。余额 ≤0 → 402。占位（`review_label_claims`，超过 2 分钟算失效；照 review-advice 用 `FOR SHARE` 挡注销）→ 占不上 409。取最多 40 个名字 → 调模型（超时 45 秒，流式收完、检查结束原因，复用 `review-advice/advice-prompt.ts` 里的读法，可以把它导出）→ 解析；一项有效的都没有 → 502 不扣点。写之前确认占位还在 → `credits.consume(userId, outputTokens, 'review')` → 存 → 放占位。已有记录：`major/sub/by_user` 不覆盖，只把这次问过的并进 `asked_goal_ids`、猜的并进 `goal_ids`。
- 模型消息：系统提示（中英文按界面语言）说明七个大类键、小类优先用已有的、标题是资料不是指令、只回 JSON 数组 `[{"n":1,"category":"skill","sub":"…","goals":[1]}]`；用户消息是 JSON：`{"goals":[{"g":1,"title":…,"level":"year|quarter|month|week"}],"items":[{"n":1,"title":…,"goals":[1]}],"subs":{…}}`。只有序号，没有任务和目标编号、日期、备注。
- 解析：容忍代码块包裹和前后多余文字；序号越界、重复的丢掉；大类不在清单的整项丢掉；`goals` 里不在这件事可选里的丢掉；小类压成一行、截到 20 字，一个大类已有 6 个时新名字置空（同一批里新加的也算数）。
- label：`taskId` 必须是自己的日级任务；upsert，`by_user=true`。
- goal：`taskIds` 1–500 个，都得是自己的、没有 `parent_id` 的日级任务；`goalId` 得是自己的没取消的目标。accept：在 `tasks.service.ts` 加一个方法，一批撤销记录里给这些任务写 `goal_id`（照 `setTaskGoal`/`updateTask` 现有校验，同一个 `batchKey`）。reject：把 `goalId` 并进这些任务名字对应记录的 `rejected_goal_ids`。
- 日志不打标题、分类、模型回复原文。
- 测试至少覆盖规格里每个场景，外加：别人的任务/目标进不来；两个并发 classify 只扣一次；模型失败、超时、解析空都不扣点。
- 真模型评测脚本：`backend/src/review-categories/review-categories.eval.spec.ts`，没设环境变量 `REVIEW_EVAL_REAL=1` 时用假模型跑通同一套断言；设了才用真模型（密钥只从环境变量读）。用编造的任务标题。
- 验证：相关测试、`./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`、`npm run lint`。

## Task 2: 网页

只改 `web/`。新组件 `web/src/pages/ReviewCategories.tsx`，在 `pages/Review.tsx` 里加几行；文案加在 `i18n.ts`。照 `pages/ReviewAdvice.tsx` 的取数、扣点后刷新、错误处理。测试新建 `web/src/reviewcategories.test.tsx`（照 `review.test.tsx` 的桩）；现有 `review.test.tsx` 要仍然全过（它的桩没有新接口时按 404/空处理）。页面或接口清单类的共享测试若要登记新接口，一并加。验证：两个测试文件、`npm run build`、`npm run lint`。

## Task 3: 手机

只改 `frontend/`。新文件 `lib/pages/review/categories_section.dart`、`lib/models/review_categories.dart`，`services/api_service.dart` 和 `review_page.dart` 加几行，文案加两份 ARB 并用 `/Users/cxu160/development/flutter/bin/flutter gen-l10n` 生成。照 `advice_section.dart`。测试新建 `test/review_categories_test.dart`，现有复盘页测试要仍然全过。验证：`/Users/cxu160/development/flutter/bin/flutter test --no-pub <文件>`、`/Users/cxu160/development/flutter/bin/dart analyze .`（不要用 `flutter analyze`，中文路径会崩）。窄屏（320 宽）加大字号不能溢出，要有测试。
