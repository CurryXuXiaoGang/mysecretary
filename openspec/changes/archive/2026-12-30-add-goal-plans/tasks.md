## 1. 数据库与撤销

- [x] 1.1 迁移和实体：新增 `backend/migrations/<日期>-task-plan.sql`，给 `tasks` 加 `plan_id varchar(40) NULL`、`plan_start_stage smallint NULL`、`plan_started_on date NULL`、`plan_practice varchar(40) NULL`（`ADD COLUMN IF NOT EXISTS`）；`task.entity.ts` 加四个字段。验证：`cd backend && npx vitest run src/tasks/task-plan.migration.spec.ts` 通过——四列存在、可空，连续执行两次不报错
- [x] 1.2 撤销覆盖四列：`task-undo.service.ts` 的 `TASK_COLUMNS` 和 `taskSelect` 加四列。验证：`npx vitest run src/tasks/task-undo.service.spec.ts` 新增用例通过——改过方案字段的目标撤销后四列恢复原值；撤销建目标那一批后目标和它的方案记录都不在

## 2. 插件框架

- [x] 2.1 类别和单一语言：登记表加 `kind`（`plugin` / `plan`），目录和详情接口返回它；登记检查对标了 `singleLanguage` 的插件只检查那一种语言。验证：`npx vitest run src/plugins/plugin-registry.spec.ts src/plugins/plugins.catalog.http.spec.ts` 新增用例通过——只写中文的方案插件能注册，缺中文的被拒并写明缺哪个字段；普通插件缺英文仍被拒；接口返回的每项都有 `kind`
- [x] 2.2 按语言可用：`isAvailableTo` 改为接收 `{ userId, language }`，`PluginRegistry.availableTo` / `getAvailable` 及所有调用处传入用户语言：目录、详情、安装、插件页、动作、聊天接入，以及 `plugin-connection.service.ts` 的 `start()` 和 `handleCallback()`；`plugin-oauth.controller.ts` 的 `registry.all()` 不改。验证：`npx vitest run src/plugins` 全部通过，新增用例：语言为 `en` 的用户看不到中文方案，请求它的详情、安装、插件页都返回 404；飞书笔记白名单行为不变

## 3. 方案插件

- [x] 3.1 方案文件检查：`plugins/goal-plans/` 下用 zod 实现规格「方案文件的内容与检查」的全部规则，启动时读取 `plans/*.yaml`，不合格的记 ERROR 日志（文件名 + 原因）后跳过。验证：`npx vitest run src/plugins/goal-plans/plan-file.spec.ts` 通过——每条规则各有一个不合格样例被拒且原因写对；一份不合格不影响其他方案；另有一个用例加载仓库里全部方案文件，必须都合格；还有一个用例对照 `plans/practice-codes.lock`，锁里的每个练习代号在对应方案里都还在
- [x] 3.2 生成插件：每份合格方案生成一个 `GoalPlanProvider` 并入 `PLUGIN_PROVIDERS`；登记表的名字、图标、简介、详细说明（含适合谁、不适合谁、各阶段名字和周数）取自方案，"数据存在哪""它会""它碰不到"用规格里的固定文字，`kind=plan`，`onUninstall` 不做任何事。验证：`npx vitest run src/plugins/goal-plans/goal-plan.provider.spec.ts` 通过——详细说明含四个阶段名，固定文字与规格逐字一致，卸载不改任何任务
- [x] 3.3 方案的插件页：按规格「方案的插件页」用现有积木生成。验证：同一测试文件新增用例通过——页面通过 `validatePage`，依次是简介、怎么开始、四个阶段组（组标题"第 1–3 周 · 开口与声音"等）、适合谁和不适合谁，链接是 https
- [x] 3.4 "看方案"能力：`view_plan`（`changesData: false`，无参数）返回方案全文，附每阶段一张小卡的聊天卡片；中文说明不超过 200 字，写明先问问题、先预览、同意后才建、预览里不用「· 名称 · 时间」、不用方案就照常拆。验证：同一测试文件新增用例通过——结果含全部练习代号，卡片通过 `validateChatCard`，说明含这几条关键短语且不超过 200 字
- [x] 3.5 按方案填任务和只读方案目录：一个不碰数据库的函数，输入方案、练习代号，输出标题、预估时长、备注（做法 + 阶段链接 + "来源：《方案名》· 阶段名"）；一个只读服务按编号取方案，并按开始日期、起步阶段算某天属于第几个方案周、哪个阶段。验证：`npx vitest run src/plugins/goal-plans/plan-tasks.spec.ts` 通过——备注三部分齐全且来源一行逐字正确；起步阶段 2 时第一周是第二阶段；排完之后返回"已结束"

## 4. 第一份方案

- [x] 4.1 《表达力 12 周》：按 `openspec/changes/add-goal-plans/plans/expression-12w.md`（文末三件事已定）转成 `backend/src/plugins/goal-plans/plans/plan-expression-12w.yaml`。验证：3.1 里"加载全部方案文件"的用例通过；数据文件的标题、做法、链接与初稿逐字一致；开发者看过数据文件后确认

## 5. 聊天

- [x] 5.1 `create_task` 带方案：年/月/周目标可带 `plan_id`、`plan_start_stage`；检查方案已安装且对该用户可用、起步阶段在范围内、同一方案没有其他未完成目标在用；`plan_started_on` 取用户时区当天；目标的结束日期由系统按方案算成最后一周的最后一天；日级任务带方案参数时报错。验证：`npx vitest run src/chat/llm.service.goal-plan.spec.ts` 通过——规格「目标上记着方案」的三个场景各一个用例，加上成功建目标后三列和结束日期正确、日级任务带方案被拒
- [x] 5.2 `decompose_task` 按练习代号填：父目标记着方案、方案仍安装并对用户可用时，每条子任务必须带 `plan_practice`，由 3.5 的函数填标题、时长、备注并记下 `plan_practice`，模型给的标题和时长被忽略；缺代号或代号不存在时整次失败、不写子任务；方案已卸载或语言不符时按普通目标拆；sub_tasks 超过 30 条时整次失败。验证：同一测试文件新增用例通过——规格「按方案生成的日级任务」三个场景、方案卸载后按普通目标拆、`chat/llm-tools`「子任务超过 30 条」场景
- [x] 5.3 提示词第 3 条加例外（中英文）："如果用户装了和这个目标对得上的拆解方案，按方案能力的说明先问、先预览，用户同意后再建。" 验证：`npx vitest run src/chat/llm.service.prompt.spec.ts` 更新后通过，中英文两份都含这句，其余提示词逐字不变
- [x] 5.4 纠正提示加一句（中英文）："如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。" 验证：`npx vitest run src/chat/claim-guard.notes.spec.ts src/chat/llm.service.guard.spec.ts` 通过，新增断言纠正提示含这句

## 6. 夜间排期

- [x] 6.1 窗口起点按上海日期：`windowStart` 取 `Asia/Shanghai` 的当天。验证：`npx vitest run src/batch-compute` 新增用例通过——模拟北京时间 2026-11-01 02:00（UTC 10-31 18:00）运行，`window_start` 为 `2026-11-01`
- [x] 6.2 读方案：`fetchData` 对记着方案、方案仍安装且对用户可用的未完成目标，取方案内容，算出窗口里每天所属方案周和阶段；方案没装或不可用时按普通目标处理；排完的方案不再给这个目标安排。验证：`npx vitest run src/batch-compute/batch-compute.service.spec.ts` 新增用例通过——规格「按方案补排」的"从第二阶段起步""方案排完后不再补""卸载方案后按普通目标排"三个场景
- [x] 6.3 发给模型的内容：方案目标附上窗口里各方案周的练习（代号、标题、每次几分钟、每周几次）和已有子任务数，要求返回的任务带 `practice`；普通目标的提示照旧。验证：`npx vitest run src/batch-compute/schedule-prompt.spec.ts` 新增用例通过——有方案目标时提示里含练习代号和每周次数，没有时提示与原来逐字一致
- [x] 6.4 写入前的两条硬检查和按方案填写：同一目标同一天已有子任务就丢弃（所有目标）；方案目标的任务练习必须属于那天的阶段、每项练习每方案周不超过每周次数（按已有子任务的 `plan_practice` 数）；方案目标的任务按 3.5 填标题、时长、备注；两类丢弃都记日志。验证：`npx vitest run src/batch-compute` 新增用例通过——规格「同一目标同一天不重复生成」两个场景、「按方案补排」的"排对应阶段的练习""每周次数不超过方案""删掉的练习会在同一方案周里补上"三个场景；原有用例全部仍通过

## 7. 前端

- [x] 7.1 "方案"标签：插件列表页每行和详情页标题下，`kind` 为方案时显示"方案"标签（ARB 中英文各一条），样式同"需要连接账号"。验证：`cd frontend && flutter test test/plugin_catalog_pages_test.dart` 新增用例通过；对照 design.md 线框 [F1] 核对编号 1
- [x] 7.2 备注链接可点：任务详情页备注里的 `https://` 地址显示成链接（`primary` 色加下划线），点开用 `link_opener` 的 `openLinkOrToast` 以系统浏览器打开，打不开提示；`http://` 和其他文字照旧；用正则切分加 `RichText` 实现，不新增依赖。验证：`flutter test test/task_detail_notes_link_test.dart` 通过——https 可点且调用了打开链接，http 不可点；对照 design.md 线框 [F2] 核对编号 2
- [x] 7.3 方案的卸载提示：方案插件详情页的卸载确认改用"卸载后不会删除已经排好的任务，之后按普通目标继续排"（ARB 中英文各一条），普通插件仍是原来的提示。验证：`flutter test test/plugin_catalog_pages_test.dart` 新增用例通过——方案插件显示新提示、不显示"会被删除"，普通插件照旧
- [x] 7.4 设置页的卸载提示：设置里"已安装插件"页的卸载确认弹窗同样按类别选文字，方案插件用 7.3 的提示。验证：`flutter test test/settings_plugins_test.dart` 新增用例通过——方案插件显示新提示、不显示"会被删除"，普通插件照旧

## 8. 文档

- [x] 8.1 基线：`openspec/prd.md` 改第 1 节"插件目前只有每日AI新闻"、能力地图的 `plugin` 和 `planning` 两行、核心原则 3 加"同一目标同一天不重复"、第 6 节已过时的"飞书笔记还没开始做"；`openspec/arch.md` 模块表 `batch-compute` 依赖加 `plugins`、`plugins` 职责加拆解方案。验证：`grep -n "拆解方案" openspec/prd.md openspec/arch.md` 都有结果，`grep -n "还没开始做" openspec/prd.md` 没有结果
- [x] 8.2 其他文档：`docs/database.md`（tasks 四列）、`docs/architecture.md`（方案插件、夜间排期读方案）、`docs/agent-architecture.md`（`create_task` / `decompose_task` 新参数）、`deploy/README.md`（迁移文件列表加 `<日期>-task-plan.sql`）。验证：`grep -n "plan_started_on" docs/database.md`、`grep -n "task-plan.sql" deploy/README.md`、`grep -n "plan_practice" docs/agent-architecture.md` 都有结果

## 9. 整体验证与上线

- [x] 9.1 整体通过（前后端按顺序跑，不并行）：`cd backend && npm test && npm run lint && npm run build`，然后 `cd frontend && dart analyze --no-fatal-warnings && flutter test`，`openspec validate add-goal-plans --strict`。验证：全部成功
- [ ] 9.2 真机走一遍（需要开发者配合）：中文账号装《表达力 12 周》→ 说"今年想锻炼一下表达能力"→ 先被问开始前的问题 → 看到阶段卡片和预览、此时没有任何新任务 → 说"行"→ 目标和前 30 天任务建好，任务详情备注里有做法、链接可点、最后一行是来源；再说"不用方案"另起一个目标时照常拆；英文账号看不到这份方案。验证：开发者逐条确认（归档时未完成：2026-12-30 主人让先归档，真机上还没有逐项确认，以后验收。）
- [ ] 9.3 夜间排期第一次真正产出：上线后第二天早上查 CloudWatch 里这一晚的排期日志和生成的任务。验证：方案目标在前 30 天之后的日子补上了对应阶段的练习，没有同一目标同一天的重复，每周次数不超过方案；日志里两类丢弃数量合理（归档时未完成：线上还没有人装着方案过夜。《表达力 12 周》2026-12-23 装上当天就卸载了，夜间排期日志里只有"挪动逾期任务"，没有按方案补排过。）
- [x] 9.4 归档：顺序为 `add-profile-names` → `add-plugin-framework` → `add-feishu-notes-plugin` → 本变更（本变更修改的 `plugin/catalog`、`chat/llm-tools` 以 `add-plugin-framework` 的版本为基础）。验证：前三个都在 `openspec/changes/archive/` 里之后才归档本变更；归档后 `openspec validate --all` 通过（2026-12-30）
