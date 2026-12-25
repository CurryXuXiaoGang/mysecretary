## Context

会改任务完成状态或日期的写入路径有四条：

1. `TasksService.setDailyTaskCompletion`（页面勾选）
2. `TasksService.updateTask`（聊天里的 `update_task`）
3. `BatchComputeService` 的 `rescheduleOverdue` 节点（直接写 `taskRepo`）
4. `TaskUndoService.restoreSnapshot`（撤销，按固定字段清单 `TASK_COLUMNS` 整行写回）

新建任务的路径一律写 `status=1`，不用改。动机见 proposal.md。

## Goals / Non-Goals

**Goals:** 三项记录在所有写入路径上一致，撤销后也一致。

**Non-Goals:** 不做查询、统计接口和界面；不做事件流水表。

## Decisions

### D1 在 `tasks` 上加三列，不建事件表

| 列 | 类型 | 默认 | 含义 |
|---|---|---|---|
| `original_date` | `date NULL` | NULL | 第一次延期前的 `period_start`；没延期过为 NULL，读的时候用 `original_date ?? period_start` |
| `postpone_count` | `smallint NOT NULL` | 0 | 延期次数 |
| `completed_at` | `timestamptz NULL` | NULL | 标记完成的时刻 |

放弃事件表（每次挪动一行）：复盘要的是「拖了几次、最后做没做」，两个数就够；事件表还要处理删除、撤销和账号清除。

### D2 用应用代码维护，不用数据库触发器

放弃触发器：开发和测试库由实体自动建表，不会执行迁移里的触发器；撤销需要把旧值原样写回，触发器会把它当成一次新的改动。

### D3 在同一条 UPDATE 里按旧值计算，不先读后写

新值写成 SQL 表达式（`SET` 右边取的是更新前的行）：

- 完成时间：改成已完成时 `CASE WHEN status = 2 THEN completed_at ELSE now() END`；改成其他状态时置空。
- 延期：给了新的 `period_start` 时，`level = 4 AND period_start < 新日期` 才给 `postpone_count` 加 1，并在 `original_date` 为空时写入旧的 `period_start`。

这样勾选和聊天修改同时发生时不会互相盖掉。这组表达式放在 `tasks` 模块里一处，勾选、`updateTask` 和夜间挪动共用。

新日期可能来自模型，用 `pg` 的 `escapeLiteral` 转义后拼进表达式：`repo.update` 的表达式不能另外绑定参数。放弃改用查询构造器绑定参数：夜间挪动有两条现有测试靠拦截 `taskRepo.update` 模拟失败和同时勾选，换写法要连它们一起改。

### D4 撤销：三列加进 `TASK_COLUMNS`，旧快照缺 `postpone_count` 时补 0

`restoreSnapshot` 对缺失字段写 NULL。发版前记下的撤销快照没有这三个键，不补 0 会违反非空约束，导致发版后第一次撤销失败。另外两列写 NULL 即「未知」，可以接受。

## 影响范围

```mermaid
flowchart LR
  chat[chat] --> tasks[tasks 任务服务]
  tasks --> undo[tasks 撤销]
  batch[batch-compute] --> tasks
  tasks --> db[(tasks 表)]
  undo --> db
  batch --> db
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class tasks,undo,batch,db chg
  class chat same
```

处理流程和调用顺序不变，只是各写入点多写几列，不另画时序图。

### 改动点清单

| 位置 | 改什么 | 任务 |
|---|---|---|
| `tasks` 表 | 加三列和迁移 | 1.1 |
| `tasks` 任务服务 | 勾选、修改时维护三项 | 2.1、2.2 |
| `tasks` 撤销 | 快照和还原带上三列 | 2.3 |
| `batch-compute` | 挪动过期任务时维护延期 | 2.4 |

## Risks / Trade-offs

- [发版前已被挪过的任务，下次挪动时记下的初定日期会晚于标题前缀里的日期] → 接受，不回填；线上数据很少。
- [完成时间是打勾时间，不是实际做完的时间，隔天补打会偏晚] → 复盘按任务日期统计完成率，完成时间只作辅助。
- [以后新增写任务的路径时忘记维护] → 表达式集中在一处，规格按行为写，不按路径写。

## Migration Plan

迁移只加列（可空或有默认值），流水线在发新镜像前自动执行。迁移之后、新代码上线之前，以及回滚到旧代码之后，旧代码照常运行，但不维护这三列，期间的记录可能不准：勾选完成不记完成时间；取消勾选后完成时间还留着；撤销推后之后，次数和初定日期还留着。重新上线后再次勾选会刷新完成时间，多出来的延期次数不会自动改回。
