## 1. 纯函数和文案

- [x] 1.1 新建 `backend/src/batch-compute/overdue-reschedule.ts`：写回看天数和候选天数两个具名常量（都是 7）；写「选出逾期任务并排序」——输入某用户的候选日级任务和运行当天日期，输出 `status=1`、`period_start` 早于今天且不早于今天往前 7 天、`plan_practice` 为空的任务，按 `period_start` 从早到晚、同日按开始时间从早到晚、没有开始时间的排最后。验证：任务 3.1 里对应的单元测试通过（已完成、已取消、今天、今天以后、第 8 天前、方案练习都被排除，三种 `source` 都被选中）。
- [x] 1.2 在同一文件里写「占用和落点」——占用：把今天起连续 7 天内未取消（`status!=3`）、起止时间合法且结束晚于开始的任务不分 `source`、不分完成与否都算占用（复用 `manual-task-conflict.ts` 的 `toMinutes` 和 `Slot`，开区间重叠，首尾相接不冲突）；落点：按 design.md 第 3 条的流程图，保留原钟点从今天起逐天找第一个无冲突的日子；7 天都冲突，或任务本来没有合法起止时间，就落在今天，前者起止时间置空且预估时长保留；每放好一条就并入占用。验证：任务 3.1 的单元测试覆盖规格里「顺延」「首尾相接」「已完成也算占用」「已取消和没钟点的不算占用」「7 天都冲突」「没有钟点」「同一晚两条」这几个场景，全部通过。
- [x] 1.3 在同一文件里写前缀：识别标题是否已以 `[YYYY-MM-DD未完成]` 或 `[YYYY-MM-DD not done]` 开头；没有就按用户语言拼上前缀，有就保持标题不变；原标题加前缀超过 255 个字符时截断原标题、保留前缀。验证：任务 3.1 的单元测试通过，其中一条断言识别用的正则能认出 `t('batch.overdueTitlePrefix', …)` 在中英文下生成的全部结果。
- [x] 1.4 在 `backend/src/i18n/messages.ts` 加 `batch.overdueTitlePrefix`：中文 `[{date}未完成]`，英文 `[{date} not done]`。验证：`t('batch.overdueTitlePrefix', { date: '2026-12-22' }, 'zh')` 返回 `[2026-12-22未完成]`，`'en'` 返回 `[2026-12-22 not done]`（并入任务 3.1 的测试）。

## 2. 接入夜间排期

- [x] 2.1 在 `backend/src/batch-compute/batch-compute.service.ts` 的图里加第四个节点 `rescheduleOverdue`，接在 `writeTasks` 之后：节点用任务仓库读该用户 level=4、`status=1`、`period_start` 在 [今天往前 7 天, 今天) 的任务，以及今天起连续 7 天内的全部日级任务作占用，调用任务 1.1 至 1.3 的函数算出落点，逐条写库。所有查询都带 `user_id`。验证：任务 3.2 的集成测试通过（逾期任务被挪到预期的日期、钟点和标题，其他用户的任务不动）。
- [x] 2.2 写库用带条件的更新：`WHERE id = :id AND user_id = :userId AND status = 1 AND period_start = <读到的原日期>`，只改 `period_start`、`period_end`、`start_time`、`end_time`、`title`；影响行数为 0 的不算挪动、不计数。每条的写入单独捕获错误，整个节点再套一层捕获，出错只写日志（记用户和原因），不抛出。验证：任务 3.3 的集成测试通过（模拟一条写入失败，其余照常挪动；模拟读完之后被勾成已完成，那条保持已完成且不被计数）。
- [x] 2.3 把挪动的条数放进状态的 `tasksUpdated`，`runForUser` 写日志时用它，不再固定为 0；`rescheduleOverdue` 出错不改变日志 `status`。验证：任务 3.2 的集成测试里，有挪动时 `batch_compute_logs.tasks_updated` 等于挪动条数，没有逾期任务时为 0，没有年、月、周目标的用户同样被挪动且 `generateSchedule` 没有调用模型，模型失败的用户 `status` 为 2 但逾期任务照常被挪动。

## 3. 测试

- [x] 3.1 新建 `backend/src/batch-compute/overdue-reschedule.spec.ts`，按 `specs/planning/nightly-batch/spec.md` 里「重排逾期未完成的任务」的场景逐条写纯函数测试：昨天挪到今天同一钟点、顺延、首尾相接、已完成和系统任务也占用、已取消和没钟点的不占用、7 天都冲突回落今天并变待办、没有钟点落今天、再次逾期前缀不叠加、英文前缀、同一晚两条按初定日期先后落位、已完成已取消不选、今天及以后不选、第 8 天前不选、方案练习不选、重复运行结果不变。验证：在 `backend` 目录运行 `./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts`，全部通过。
- [x] 3.2 在 `backend/src/batch-compute/batch-compute.service.spec.ts` 里加连真实 PostgreSQL 的集成测试：手动任务（`source=1`）逾期被原地挪走且其余字段不变、挪入已有夜间排期任务的日子时当天已有任务不变、没有年月周目标的用户同样被挪动、模型失败的用户逾期任务照常挪动且日志 `status=2`、其他用户的任务不受影响、日志 `tasks_updated` 符合预期、同一天连续运行两次第二次不再改动、`source=3` 挪入空日子后下一晚该天被视为已排好、`source=1` 挪入则不是。验证：连得上库时全部通过（连不上库按该文件现有约定会被跳过，要在能连库的环境确认没有被跳过）。
- [x] 3.3 同一个文件里再加两条：单条写入出错时其余照常挪动、日志 `status` 不变；读完之后任务被勾成已完成时不被覆盖也不计数。验证：同 3.2。
- [x] 3.4 回归：顺序运行整个后端测试（不要并行，并行时本机连库会超时），并在 `backend` 目录运行 `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`。验证：测试全绿，类型检查无错误；原有 `planned-days.spec.ts`、`manual-task-conflict.spec.ts` 和 `batch-compute.service.spec.ts` 里的老用例没有被改动就继续通过。

## 4. 文档和基线

- [x] 4.1 改 `openspec/prd.md`：第 2 节第 3 条加上「逾期未完成的任务会被挪到后面」的例外，第 3 节 `planning` 一行补一句；不写规格里的具体数字（7 天）。验证：读改完的两处，措辞与规格「重排逾期未完成的任务」一致，且没有出现具体天数。
- [x] 4.2 改 `openspec/arch.md`：`batch-compute` 行和第 106 行的「三节点」改为四节点。验证：`grep -n "三节点" openspec/arch.md` 没有结果。
- [x] 4.3 改 `README.md` 第 3 行、第 30–31 行「每晚自动排期」一节、第 37 行：说明逾期未完成的任务会被挪到后面并带上 `[初定日期未完成]` 前缀，挪过去的任务也要等下次打开 App 才有通知；第 71 行的「三节点流程」改为「四节点流程」。验证：读改完的四处，与规格一致，没有「不会再被改动」这类现在不准确的说法，`grep -n "三节点" README.md` 没有结果。
- [x] 4.4 改 `docs/architecture.md` 第 72 行和第 169 行：`batch-compute` 一行补「挪动逾期未完成的任务」；通知一段里「夜间排期只补新日子、不改已有任务」改成「夜间排期只补新日子，只挪已经过期的任务」，并补挪过去的任务要等下次打开 App 才有通知。验证：读改完的两处，与 design.md「与旧文档、旧设计不一致的地方」一节一致。
- [x] 4.5 改 `docs/agent-architecture.md` 第 3 节：mermaid 图加第四个节点，节点表加 `rescheduleOverdue` 一行（做什么、不调用模型、放在最后的原因一句话），`writeTasks` 一行的「夜间排期不再修改任何已有任务」改为「这个节点不修改已有任务」，日志那句补「更新数量是挪动的条数」；第 10 行表格里的「（3 个节点）」改为「（4 个节点）」。验证：mermaid 图与 design.md 的流程图节点顺序一致，`grep -n "不再修改任何已有任务" docs/agent-architecture.md` 没有结果。
- [x] 4.6 改 `docs/database.md` 第 75 行 `source` 说明和第 165 行 `batch_compute_logs` 说明：去掉「夜间排期不再修改已有任务」「`updated` 恒为 0」，写明 `updated` 是当晚挪动的逾期任务条数、挪动只改日期、起止时间和标题。验证：`grep -n "恒为 0" docs/database.md` 没有结果。
- [ ] 4.7 变更归档并同步增量规格之后，手工改 `openspec/specs/planning/nightly-batch/spec.md` 开头的 Purpose：补上「把逾期未完成的任务挪到后面」，并把「仅写入系统生成的任务，不覆盖用户手动创建的安排」改成与新例外一致的说法（增量规格里写 Purpose 会被忽略）。验证：读改完的 Purpose，与「不覆盖用户手动创建的任务」要求里的例外一致。

## 5. 上线

- [x] 5.1 （可选，用户决定跳过：目前只有作者一个用户，不需要预估第一晚的挪动条数）上线前用只读方式（`run_oneoff_task` 起一次性任务跑聚合查询，不读库密码）统计线上最近 7 天内日期早于今天、`status=1`、`plan_practice` 为空的日级任务条数，估计第一晚会挪几条。验证：把统计结果告诉用户；没有做则在汇报里写明跳过。
- [ ] 5.2 开 PR，等 CI 全绿后停下，由用户合并；合并并部署后，用户确认可以时用只读方式查第二天 `batch_compute_logs` 里 `tasks_updated` 是否符合预期。验证：PR 的检查全绿；合并后第一次 02:00 运行的日志里有 `tasks_updated`，且抽查一条被挪的任务，日期、起止时间、标题前缀与规格一致。
