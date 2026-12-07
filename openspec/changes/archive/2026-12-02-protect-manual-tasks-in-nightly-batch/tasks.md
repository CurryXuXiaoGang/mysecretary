## 1. 先写失败的测试

- [x] 1.1 `manual-task-conflict.spec.ts`（纯函数）：时间解析、开区间重叠、首尾相接、手动任务取消/没有时间/别的日期；验证：实现前失败
  - 实际：`manual-task-conflict.spec.ts` 28 个用例（时间解析、开区间重叠的 8 种位置关系、别的日期、无时间/坏数据、已取消/已完成/非手动任务、同一天多个手动任务）；实现前因模块不存在整个文件失败。
- [x] 1.2 `batch-compute.service.spec.ts`（连测试库，假的模型）：重叠的生成任务不写、不重叠的写、首尾相接写、已取消/无时间/别的日期/别的用户的手动任务不挡、更新分支同样检查、手动任务本身不被改动、日志里记数量；验证：实现前相关用例失败
  - 实际：`batch-compute.service.spec.ts` 9 个用例，连真实临时 Postgres、假的模型，走完整的 `runForUser`；实现前 3 个失败（重叠仍被写入、更新分支把时间挪到手动任务上、日志没有跳过记录），其余用例本来就通过（守住不退化）。

## 2. 实现

- [x] 2.1 新增 `manual-task-conflict.ts`，`writeTasks` 在新建和更新前调用，删掉没用的 `manualTaskDates`，跳过时记日志；验证：新测试通过
  - 实际：新增 `manual-task-conflict.ts`，`writeTasks` 在新建和更新之前统一检查，删掉了没用的 `manualTaskDates`，跳过时记一行日志；37 个用例全过（28 加 9）。
- [x] 2.2 变异检查：去掉新建前检查、去掉更新前检查、把开区间改成闭区间、不排除已取消的手动任务、忽略日期，对应用例都变红；验证：恢复后全绿
  - 实际：6 个变异（去掉检查、开区间改闭区间、不排除已取消的手动任务、忽略日期、自动任务也挡、不记日志）各有 1–3 个用例变红，恢复后逐字一致、37 个全绿。

## 3. 验证和发布

- [x] 3.1 后端 `vitest` 全量通过，类型检查通过，`openspec validate protect-manual-tasks-in-nightly-batch --strict` 通过
  - 实际：后端 31 个文件 407 个用例全过（含另外三个变更），生产代码类型检查通过，四个变更 `--strict` 校验都通过。
- [x] 3.2 `deploy/release.sh` 发布；验证：滚动完成、`/health` 200
  - 实际：已发布（用户确认后执行），镜像 `e5583a3e-dirty-130f691a`，运行 1/期望 1，滚动完成；`/health` 200。
- [x] 3.3 归档（同步进 `planning/nightly-batch`）；验证：`openspec validate --specs` 通过
  - 实际：已把修改后的「保护用户手动创建的任务」同步进主规格 `planning/nightly-batch`（要求数不变，场景从 2 个增加到 7 个），`openspec validate --specs` 23 项全过；变更已归档。
