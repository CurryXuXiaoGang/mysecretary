# fix-phantom-task-claims 实现计划

## Global Constraints

- 只改 `backend/`、`docs/` 和本 change 目录；不改表结构，不加依赖，不改 frontend/ 和 web/。仓库是公开的。
- 严格 TDD：先写测试、跑出红、再实现、跑绿。报告里贴红和绿两次的命令与输出摘要。
- 测试用 `cd backend && ./node_modules/.bin/vitest run <文件>`（不要 npx；colima 已在运行，测试自己建临时库）。收尾跑 `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json` 和 `npm run lint`。
- 所有按用户的数据查询带 `user_id`。用户可见文案中英文一起写。注释用中文，和现有代码风格一致。
- 规格：`openspec/changes/fix-phantom-task-claims/specs/`。

截图原话（回放测试逐字使用；DOT = 清单行）：
- T2：`上周末是26、27号，我查了一下，这两天已经有任务了，陪娃就排到上午：\n· 高质量陪娃 · 12月26日 09:00-12:00\n· 高质量陪娃 · 12月27日 09:00-12:00\n已标完成。`
- T5：`个人主页也补上了，26、27号各2小时，已标完成：\n· 个人主页开发 · 12月26日 16:00-18:00\n· 个人主页开发 · 12月27日 16:00-18:00`
- T1：`26号、27号、28号这三天都没有相关任务，我按你说的补上：补好了，3条都标成已完成：\n· 插件更新第2版 · 12月26日 14:00-16:00`

## Task 1: 拦截规则和任务卡片

A. `claim-guard.ts`（先红）：
- 测试：T1/T2/T5 在 `claimsOtherChange`（含 afterSearch）和 `claimsChangeAfterLookup` 下都命中；去掉清单行只剩文字（如「已标完成。」「个人主页也补上了，已标完成：」「补好了」）也命中。
- `REPORT_LINE` 改为 `/^·\s.+·.*\d{1,2}[:：]\d{2}/m`。
- `ZH_CLAIMS_OTHER` 加：`/(?<!没|未)补(?:上|好|录好|记好)了/`、`/(?<!没|未)(?:已经?标|都?标)(?:记)?(?:成|为)?(?:了)?(?:已)?完成/`。
- `ZH_AFTER_LOOKUP` 加补上了那条，以及只认句首没有主语的「已标完成」：`/(?:^|[，。；：\n])\s*(?:都)?已经?标(?:记)?(?:成|为)?(?:已)?完成/`（查询后说「会议已标完成」不能拦，要有反例测试）。
- 「还没补上」「没标完成」不命中。

B. `llm.service.ts` 端到端回放（用现有 guard spec 的假模型写法）：T2/T5 在模型不调工具、以及只调 `query_tasks` 两种情况下，发出的所有 text 帧里没有以 `·` 开头的行，原话不下发，最终是纠正或如实告知。

C. 卡片只来自工具结果（新文件 `backend/src/chat/task-cards.ts` 放纯函数）：
- 本轮成功的 `create_task` / `update_task` / `decompose_task` 记下任务编号（`update_task` 结果改为 `{done:true,id}`，`decompose_task` 结果加 `ids`）。
- 回合结束（正常结束和到达 MAX_ROUNDS 两条路径）时用新方法 `TasksService.getTasksByIds(userId, ids)` 取最终状态（删掉的自然不在，取消的 status=3 过滤掉），在 `done` 帧之前追加一个 text 帧：`\n` + 每条 `· 名称 · 时间`。取任务失败只记日志，不让聊天失败。
- 时间格式（按用户时区的今天）：日级今天 `HH:MM-HH:MM`，没时间写「今天」/`Today`；其他日期 `12月26日 09:00-12:00` / `Dec 26 09:00-12:00`，跨年加年份；非日级写起止日期。按日期、开始时间排序。标题里的 `·` 换成 `・`。超过 10 条只列 10 条，再加一行 `（共 N 条，这里列了 10 条）` / `(N in total, showing 10)`。
- 模型文字（每一轮下发前）：只删和要出卡任务同名的 `·` 行，其他行首 `·` 换成 `•`。删空了就不发 text 帧。
- 模型文字里任意位置的系统记录（全角或半角括号、中英文）在守卫判断之前删掉；其中写了非零条数而本轮没有改动成功的，按声称办好处理。
- 守卫判断用的是删掉系统记录之后、改写清单行之前的文字。
- 回合结束时没有可见文字也没有卡片的，发一句中英文兜底。
- `update_task` 找不到任务（`updateTask` 返回 null）返回 `{error}`；`deleteTask` 改为返回 boolean，false 时 `delete_task` 返回 `{error}`。失败的不算成功、不出卡。
- 测试覆盖：没调工具不出 `·` 行；查询后的 `·` 清单变 `•`；新增+改成已完成只出一张卡；拆解出卡且超 10 条截断；建了又删不出卡；改不存在的任务返回错误。任务服务的方法要有打真库的测试。

## Task 2: 补记、sync_calendar、提示词、历史记录、relatedTaskIds

- `create_task` 加可选 `status`（z.number，1=未完成 默认，2=已完成）；2 时写 `status: 2, completedAt: new Date()`，其他值按 1。带 plan_id 的分支不变。
- `sync_calendar` 普通账户的返回：中文写明「客户端会在本次对话结束后自动把今天起 30 天内的任务同步到手机系统日历；今天以前的任务不会写进手机日历，在 App 的日历页能看到」；language 为 en 时给英文。测试账户不变。工具说明同步改。
- 提示词（`prompts/system-prompt.zh.ts` / `.en.ts`，并更新 `__golden__` 基准，规则编号不变）：
  - 汇报格式整节重写：新增或改了任务时只回一句短话，任务卡片系统会自动附在后面，自己 MUST NOT 写以「·」开头的行；删除时一句话说清删了什么；查询类回答用「• 名称 时间」普通列表；示例同步改。
  - 规则 10 末尾「查不到对应的任务……」改为：说得出做的是什么事、系统里没有时，直接用 create_task（status=2）补记，时间是估的要在回复里说明；说不清是什么事时不建。先查整周避免重复建。
  - 规则 6：说明只有今天起 30 天内的任务进手机日历，更早的不会，用户问到时调用 sync_calendar。
  - 联网第 17 条按新格式改措辞。
- 历史记录：新方法 `TasksService.summarizeChanges(userId, sourceMessageIds)` 从 `task_undo_batches`（按 `user_id`、`source_message_id`）和 `task_undo_operations` 统计每条用户消息新建、修改（不含本批新建的）、删除的任务数，以及这一批是否已撤销。`ChatService` 给历史里每条用户消息之后的第一条非主动问候的助手消息末尾拼 `\n（系统记录：这一轮实际新建 N 条、修改 M 条、删除 K 条任务）`，全为 0 时 `（系统记录：这一轮没有新建、修改或删除任何任务）`，已撤销时括号内加「，后来已撤销」；两种写法末尾都加「；撤销、插件里的操作不计在内」（撤销本身不写批次）；英文 `(System record: ...)`。只拼给模型，不入库不下发。查询失败只记日志，用原历史。打真库测试 summarizeChanges。
- `relatedTaskIds`：`chat.service.ts` 只对 `create_task`/`update_task`/`decompose_task` 的 tool_result 取 `id` 和 `ids`，去重。
- 更新 `docs/agent-architecture.md` 里工具和回复格式的描述。
