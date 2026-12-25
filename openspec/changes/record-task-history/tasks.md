## 1. 数据表

- [x] 1.1 `Task` 实体加 `originalDate`、`postponeCount`、`completedAt`，新增 `backend/migrations/2026-12-25-task-history.sql`（`ADD COLUMN IF NOT EXISTS`）。验证：仿照现有迁移测试写一个，断言三列和默认值、和实体定义一致、可重复执行。

## 2. 写入路径（每项先写失败的测试）

- [x] 2.1 在 `tasks` 模块写一处「按旧值计算三项」的更新表达式，用于 `updateTask`。验证：测试覆盖推后、再推后、提前、只改钟点、月任务改日期、标记完成、重复标记、取消完成，以及修改还没写入时用户先勾了完成。
- [x] 2.2 `setDailyTaskCompletion` 维护完成时间。验证：勾选、重复勾选、取消勾选、已取消任务被拒且不变。
- [x] 2.3 撤销：`TASK_COLUMNS` 和快照查询加三列，缺 `postpone_count` 时补 0。验证：撤销推后和撤销完成后三项还原；手工构造缺这三个键的旧快照能撤销成功。
- [x] 2.4 夜间挪动过期任务时用 2.1 的表达式。验证：扩展 `batch-compute.service.spec.ts`，挪动后次数加 1、初定日期正确，再挪一次初定日期不变。

## 3. 文档和收尾

- [x] 3.1 更新 `docs/database.md`、`docs/architecture.md`、`docs/agent-architecture.md`、`README.md`、`deploy/README.md` 迁移表、`openspec/prd.md` 第 2 节原则 3。验证：对照 design.md D1 的字段表逐项核对。
- [ ] 3.2 在 `backend/` 跑全部测试和 `tsc --noEmit -p tsconfig.build.json`。验证：全部通过。
- [ ] 3.3 变更归档并同步增量规格之后，手工改 `openspec/specs/planning/nightly-batch/spec.md` 里两处旧说法：开头 Purpose 的「标出初定日期」改成「标出原日期」（增量规格里写 Purpose 会被忽略）；场景标题「同一晚多条任务按初定日期先后落位」改成「同一晚多条任务按挪动前的日期先后落位」（在增量规格里改场景名过不了严格校验）。验证：`grep -n "初定日期" openspec/specs/planning/nightly-batch/spec.md` 只剩两处，指的都是新字段。
