## 1. 后端：设置日级任务完成状态

- [x] 1.1 在 `TasksService` 新增带条件的更新方法（只改 `status`，限定 `user_id`、`level=4`、`status IN (1,2)`），影响行数为 0 时区分 404（不存在或不属于该用户）和 400（非日级、已取消）。验证：`cd backend && npx vitest run src/tasks/tasks.completion.service.spec.ts` 通过——勾选、取消勾选、重复提交相同目标、月任务被拒、已取消被拒（两个方向）、跨用户和不存在的任务被拒，且被拒时任务字段不变、上下级任务不受影响（测试需要本地 PostgreSQL，显示「skipped」说明没连上库，不算通过）
- [x] 1.2 在 `TasksController` 新增 `PATCH /tasks/:id/completion`，请求体用 DTO 校验 `completed` 必须是布尔值，非法 id（非数字）按 404 处理，写好 Swagger 说明。验证：`npx vitest run src/tasks/tasks.completion.http.spec.ts`（真实登录守卫 + `setupApp`）通过——成功返回更新后的任务、未登录 401、缺少 `completed` 或 `completed` 为字符串返回 400、非数字 id 返回 404；`PATCH /tasks/:id`、`POST /tasks`、`DELETE /tasks/:id` 仍然是 404/405；勾选一条日级任务不改变它的父周任务和其他日级任务
- [x] 1.3 确认勾选不进入撤销批次。验证：`tasks.completion.http.spec.ts` 里断言勾选前后 `task_undo_batches` 行数不变；先通过聊天工具路径改一条任务、再勾选、再调用撤销，任务恢复为聊天改动前的全部字段（含未完成）；没有任何聊天改动时勾选后调用撤销返回无可撤销
- [x] 1.4 后端整体通过。验证：`cd backend && npm test && npm run lint && npm run build` 全部成功，原有测试不回归

## 2. 前端：数据层与统一入口

- [x] 2.1 `Task` 增加只改 `status` 的 `copyWith`。验证：`cd frontend && flutter test test/task_completion_model_test.dart` 通过，其他字段原样保留
- [x] 2.2 `ApiService` 新增 `setTaskCompletion(taskId, completed)`，调用 `PATCH /tasks/:id/completion` 并返回更新后的 `Task`。验证：`flutter test test/task_completion_api_test.dart` 通过——请求路径、方法和请求体正确，404/400 抛出带中文 `message` 的错误，`errorMessageOf` 能取到它
- [x] 2.3 `CalendarNotifier` 新增 `refreshReminders()`：取回 upcoming 后只重排通知（复用现有的 `_runReminders`），取回失败只记日志、不抛错、不调用重排；`syncToday` 不改。验证：`flutter test test/calendar_refresh_reminders_test.dart` 通过（成功时重排一次且没有日历同步和 ack；取回失败时不抛错、不重排；重排本身抛错时不抛错），现有 `test/calendar_sync_reminders_test.dart` 和 `test/reminder_triggers_test.dart` 不改动、全部通过
- [x] 2.4 `CalendarNotifier` 新增「设置完成状态」方法：单任务在途保护、乐观更新 `tasksByDate` 里所有包含该任务的日期列表（找不到则不改）、失败回滚并抛出、成功后在后台取回并重排通知，不同步系统日历、不上报同步确认、取回失败不影响勾选结果。验证：`flutter test test/calendar_task_completion_test.dart` 通过，覆盖这些场景：乐观更新后状态立即变化；接口失败后还原并抛出；同一任务在途时再次点击被忽略；成功后通知重排被调用一次且没有 ack 和日历同步；取回 upcoming 失败时勾选仍然成功；该日期不在 `tasksByDate` 时不报错

## 3. 前端：界面

- [x] 3.1 详情页转成 `ConsumerStatefulWidget`，在层级标签下方为未取消的日级任务显示「标记为已完成」一行，点击后立即更新勾选框和「状态」一行，失败时还原并弹出 `errorMessageOf` 的提示；年、月、周任务和已取消任务不显示这一行；底部提示改为「时间、标题等修改请通过聊天告知助手」。验证：`flutter test test/task_detail_completion_test.dart` 通过（日级显示、月任务不显示、已取消不显示、点击后状态行更新、失败还原并提示、提示文案）
- [x] 3.2 日历页 `_TaskCard` 的左侧状态点改成勾选圈：空心圈的边框沿用未确认/进行中/未开始的语义色，已勾选为成功色底加对勾并给标题划线，可点击范围不小于 44 逻辑像素并带「已勾选/未勾选」语义；已取消的任务显示取消图标且不可点；点击卡片其余部分仍进入详情；失败时弹提示。验证：`flutter test test/calendar_card_completion_test.dart` 通过（勾选后卡片立即变化、点勾选圈不打开详情、点卡片其余部分打开详情、已取消无勾选框、失败还原并提示、可点击范围尺寸）
- [x] 3.3 联动：详情页和卡片都经过同一个入口后，返回日历页时摘要和卡片与详情页一致。验证：`flutter test test/calendar_completion_flow_test.dart` 通过——从日历页进入详情、勾选、返回，当天「x / y 项已完成」多一项且卡片已完成；从通知进入详情（`tasksByDate` 里没有该日）勾选后，再选中那一天，任务显示为已完成

## 4. 文档与主规格

- [x] 4.1 同步文档里的旧说法：`README.md` 第 5 行、`docs/architecture.md` 的 `tasks` 一行和通知重排时机，并核对 `docs/agent-architecture.md` 是否有同类说法。验证：`grep -rn "日历页只读\|唯一的编辑入口" README.md docs` 没有残留；`docs/architecture.md` 的 `tasks` 一行写明「任务内容的写入只走聊天，唯一的例外是勾选日级任务完成状态」，与规格一致
- [ ] 4.2 归档同步主规格之后，直接修改 `openspec/specs/task/hierarchy/spec.md` 的 Purpose，去掉「只读 REST 接口」和「聊天是唯一写入路径」的说法。验证：`grep -n "唯一写入路径" openspec/specs/task/hierarchy/spec.md` 没有结果，Purpose 与新的要求名一致
- [ ] 4.3 `openspec/config.yaml` 项目背景里的「聊天是唯一的数据编辑入口；日历页只读」改成与规格一致的说法。属于工作流配置，动手前单独征得用户同意。验证：用户同意后改完，`grep -n "日历页只读" openspec/config.yaml` 没有结果

## 5. 整体验证与发布

- [x] 5.1 `openspec validate add-task-completion-checkbox --strict` 通过
- [x] 5.2 前端整体通过。验证：`cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test` 全部成功（与 CI 相同的参数；基线本来就有 20 条 info 级提示，不新增），原有测试不回归
- [ ] 5.3 真机或模拟器手动验证（后端指向本地）：日历页勾选后摘要变化；详情页勾选后返回日历页一致；取消勾选可恢复；月任务详情页没有勾选框；已取消任务没有勾选框；断网时勾选回滚并提示；Android 上设一条 2 分钟后开始的任务，勾选后不响铃、取消勾选后到点响铃；深浅色主题下勾选圈都清晰可辨
- [ ] 5.4 按发布顺序上线：先发后端并验证新接口可用，再发 Android 客户端。验证：后端流水线通过，线上用测试账号对一条日级任务调用新接口得到 200，再发客户端
