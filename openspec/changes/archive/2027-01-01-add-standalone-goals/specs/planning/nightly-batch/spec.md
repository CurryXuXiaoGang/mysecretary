## MODIFIED Requirements

### Requirement: 四阶段排期流程

系统 SHALL 按四个顺序执行的阶段处理每位用户（代码里用工作流图编排）：(1) `fetchData`——先照说好的日子把练习接着排好（见「夜里照说好的日子接着排练习」），再加载该用户 `status=1`、记为拆（见 `task/goal-split`）、到期日不早于运行当天的年、季、月、周目标及窗口内现有 level=4 任务，已经照计划排的目标不再往下交；(2) `generateSchedule`——调用 LLM，依据其余的高层级目标和用户作息偏好（睡眠时段、工作时段）生成日级别任务 JSON 数组；(3) `writeTasks`——将生成结果写入数据库；(4) `rescheduleOverdue`——重排逾期未完成的任务（见「重排逾期未完成的任务」）。模型返回的任务指向这次没有交给它的目标时，系统 SHALL 去掉这个指向。若无高层级目标（`highLevelTasks` 为空），`generateSchedule` SHALL 跳过 LLM 调用直接返回空列表；第 (4) 阶段不依赖高层级目标，也不调用 LLM，SHALL 照常执行。

#### Scenario: 有高层级目标时生成排期

- **WHEN** 用户有至少一个 status=1、记为拆、没过期、没有照计划排的目标
- **THEN** 系统 SHALL 调用 LLM 生成日级别任务并在 `writeTasks` 节点写入数据库

#### Scenario: 无高层级目标时跳过 LLM

- **WHEN** 用户没有任何可交给模型的目标（不拆的、过期的不算），也没有逾期未完成的任务
- **THEN** 系统 SHALL 跳过 LLM 调用，`tasksCreated` 和 `tasksUpdated` SHALL 均为 0

#### Scenario: 无高层级目标时仍然重排逾期任务

- **WHEN** 用户没有任何可交给模型的目标，但有 2 条逾期未完成的日级任务
- **THEN** 系统 SHALL 跳过 LLM 调用，`tasksCreated` SHALL 为 0，`tasksUpdated` SHALL 为 2，这 2 条任务 SHALL 被重排

#### Scenario: 只有练习计划时不调模型

- **WHEN** 用户唯一没完成的目标是照计划排的俯卧撑
- **THEN** 系统 SHALL 接着排练习，SHALL NOT 调用 LLM，`tasksCreated` SHALL 是这一晚排的练习条数

### Requirement: 同一目标同一天不重复生成

某一天已经存在某个目标的日级子任务、或归到它的任务（见 `task/goal-link`；不论来源是聊天还是夜间排期，不论状态）时，系统 SHALL NOT 再为这个目标在这一天写入新的生成任务；以本次运行开始时的数据为准，同一次运行里为同一目标同一个空着的日子生成的多条任务 SHALL 都被写入。这条规则 SHALL 对所有目标生效，不只是记着方案的目标，并且 SHALL 只看该用户自己的任务。因本规则被丢弃的生成任务，系统 SHALL 在日志里记录用户和丢弃的数量。

#### Scenario: 聊天里已建的日子不再补同一个目标

- **WHEN** 用户在聊天里把"每周健身 3 次"拆成了 12-01、12-03、12-05 三条子任务（`source=1`），夜间排期为这个目标在 12-03 又生成了一条健身
- **THEN** 12-03 的这条生成任务 SHALL 被丢弃，12-03 这个目标 SHALL 仍只有一条子任务

#### Scenario: 别的目标不受影响

- **WHEN** 12-03 已有目标 A 的子任务，模型为目标 B 在 12-03 生成了一条不与手动任务重叠的任务
- **THEN** 系统 SHALL 写入目标 B 的这条任务
