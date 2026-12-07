## Purpose

每天凌晨自动为所有活跃用户生成未来 30 天的日级别任务安排：读取用户的高层级目标（年/月/周任务），调用 LLM 按照用户作息习惯拆解排期，仅写入系统生成的任务，不覆盖用户手动创建的安排，并将每次运行结果记录到日志表。聊天窗口封锁机制见 `openspec/specs/chat/quota-check`（Batch-compute window enforcement 小节）。

## Requirements

### Requirement: 固定时间调度（Asia/Shanghai 02:00）

系统 SHALL 通过 cron 表达式 `0 2 * * *` 每天触发批量排期，服务器容器时区 SHALL 为 `Asia/Shanghai`（Dockerfile 中 `TZ=Asia/Shanghai`），因此实际触发时刻为北京时间每日 02:00。

#### Scenario: 凌晨 02:00 自动触发

- **WHEN** 服务器北京时间到达 02:00:00
- **THEN** 批量排期任务 SHALL 自动启动，逐个处理所有 `status=1` 的活跃用户

### Requirement: 规划窗口为今天起 30 天

每次运行时，系统 SHALL 将规划窗口的起点设为运行当天（`windowStart`），终点设为当天往后第 30 天（`windowEnd`），以 ISO 日期字符串（YYYY-MM-DD）表示；窗口边界 SHALL 记录到 `batch_compute_logs` 表以供审计。

#### Scenario: 窗口边界正确记录

- **WHEN** 批量排期在 2026-11-01 触发
- **THEN** 日志记录中 `window_start` SHALL 为 `2026-11-01`，`window_end` SHALL 为 `2026-12-01`

### Requirement: 三阶段排期流程

系统 SHALL 按三个顺序执行的阶段处理每位用户的排期（代码里用工作流图编排）：(1) `fetchData`——加载该用户所有 `status=1` 的 level 1/2/3 任务及窗口内现有 level=4 任务；(2) `generateSchedule`——调用 LLM，依据高层级目标和用户作息偏好（睡眠时段、工作时段）生成日级别任务 JSON 数组；(3) `writeTasks`——将生成结果写入数据库。若无高层级目标（`highLevelTasks` 为空），`generateSchedule` SHALL 跳过 LLM 调用直接返回空列表。

#### Scenario: 有高层级目标时生成排期

- **WHEN** 用户有至少一条 status=1 的年/月/周任务
- **THEN** 系统 SHALL 调用 LLM 生成日级别任务并在 `writeTasks` 节点写入数据库

#### Scenario: 无高层级目标时跳过 LLM

- **WHEN** 用户没有任何 status=1 的 level 1/2/3 任务
- **THEN** 系统 SHALL 跳过 LLM 调用，`tasksCreated` 和 `tasksUpdated` SHALL 均为 0

### Requirement: 保护用户手动创建的任务

LLM 在排期时 SHALL 收到所有 `source=1` 的日级别任务列表作为"已有安排（不得修改）"上下文，以防止覆盖用户手动安排；`writeTasks` 节点在写入时 SHALL 仅对 `source!=1` 的同名同日任务执行 update（更新时间字段），不存在则 insert，不直接修改或删除 `source=1` 的任务记录。此外，写入前系统 MUST 做硬检查：如果一个系统生成的任务与同一用户同一天、未取消（`status!=3`）且有起止时间的手动任务（`source=1`）在时间上重叠，系统 SHALL NOT 新建或更新该任务。时间重叠按开区间判断，首尾相接不算重叠；没有起止时间的手动任务、已取消的手动任务、其他日期或其他用户的手动任务 SHALL NOT 阻止写入。跳过时 SHALL 在日志里记录用户和跳过的数量。

#### Scenario: 手动任务不被覆盖

- **WHEN** 用户手动安排了 2026-11-05 10:00–11:00 的任务（source=1），批量排期对该天生成了不同标题、且不与之重叠的任务
- **THEN** 原 source=1 任务 SHALL 保持不变，系统生成的新任务 SHALL 以新行插入，source=3

#### Scenario: 与手动任务时间重叠的生成任务不写入

- **WHEN** 用户手动安排了某天 10:00–11:00 的任务，模型同一天生成了 10:30–11:30 的任务和 14:00–15:00 的任务
- **THEN** 系统 SHALL 只写入 14:00–15:00 的任务，10:30–11:30 的任务 SHALL NOT 被创建，手动任务 SHALL 保持不变

#### Scenario: 首尾相接不算重叠

- **WHEN** 用户手动安排了某天 10:00–11:00 的任务，模型生成了同一天 11:00–12:00 的任务
- **THEN** 系统 SHALL 写入该生成任务

#### Scenario: 已取消或没有时间的手动任务不阻止排期

- **WHEN** 同一天的手动任务已取消，或者没有起止时间，模型生成了任意时间段的任务
- **THEN** 系统 SHALL 写入该生成任务

#### Scenario: 其他日期和其他用户的手动任务不阻止排期

- **WHEN** 手动任务在另一天，或属于另一个用户，模型生成了与它同一时间段的任务
- **THEN** 系统 SHALL 写入该生成任务

#### Scenario: 更新已有的系统任务时同样检查

- **WHEN** 窗口内已有上次生成的同名同日 source=3 任务，这次模型给它的新时间与某个手动任务重叠
- **THEN** 系统 SHALL NOT 更新该任务，它 SHALL 保持原来的时间

#### Scenario: 重复运行对系统任务执行 upsert

- **WHEN** 批量排期第二次运行时，窗口内存在上次生成的同名同日 source=3 任务，且新时间不与任何手动任务重叠
- **THEN** 系统 SHALL 更新该任务的 `start_time`、`end_time`、`estimated_duration_min`，而不创建重复条目

### Requirement: 每用户独立运行与失败隔离

系统 SHALL 对每位 `status=1` 的用户独立执行排期，单个用户失败 SHALL NOT 中断其他用户的处理；每次单用户排期无论成功或失败都 SHALL 写入 `batch_compute_logs` 一条记录，status=1 表示成功、status=2 表示失败，同时记录 `tasks_created`、`tasks_updated` 和 `duration_ms`；LLM 调用失败时 `generatedTasks` SHALL 为空列表，对应日志 `error_message` SHALL 记录具体错误。

#### Scenario: 单用户 LLM 失败不影响其他用户

- **WHEN** 批量排期运行中用户 A 的 LLM 调用超时
- **THEN** 用户 A 对应的日志记录 `status` SHALL 为 2 且 `error_message` 包含错误描述，用户 B、C 的排期 SHALL 继续正常执行

#### Scenario: 成功运行写入完整日志

- **WHEN** 用户排期成功创建 5 条、更新 2 条日级别任务
- **THEN** `batch_compute_logs` 中 SHALL 新增一条 status=1、`tasks_created=5`、`tasks_updated=2` 的记录，`duration_ms` SHALL 记录本次运行耗时
