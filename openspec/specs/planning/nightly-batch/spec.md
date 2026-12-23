## Purpose

每天凌晨自动为所有活跃用户生成未来 30 天的日级别任务安排：读取用户的高层级目标（年/月/周任务），调用 LLM 按照用户作息习惯拆解排期，仅写入系统生成的任务，不覆盖用户手动创建的安排，并将每次运行结果记录到日志表。聊天窗口封锁机制见 `openspec/specs/chat/quota-check`（Batch-compute window enforcement 小节）。

## Requirements

### Requirement: 固定时间调度（Asia/Shanghai 02:00）

系统 SHALL 通过 cron 表达式 `0 2 * * *` 每天触发批量排期，服务器容器时区 SHALL 为 `Asia/Shanghai`（Dockerfile 中 `TZ=Asia/Shanghai`），因此实际触发时刻为北京时间每日 02:00。批量排期 SHALL 只处理 `status=1` 的普通用户，SHALL NOT 处理测试账户（`is_test` 为真，见 `auth/test-account`）。

#### Scenario: 凌晨 02:00 自动触发

- **WHEN** 服务器北京时间到达 02:00:00
- **THEN** 批量排期任务 SHALL 自动启动，逐个处理所有 `status=1` 的活跃用户

#### Scenario: 测试账户被跳过

- **WHEN** 北京时间 02:00 批量排期触发，测试账户里有年、月、周任务
- **THEN** 系统 SHALL NOT 对测试账户调用模型，SHALL NOT 为它写入任务，`batch_compute_logs` 里 SHALL NOT 出现它的记录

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

### Requirement: 只给还没有系统任务的日子排期

系统 SHALL 只为规划窗口内「还没有系统任务」的日子写入新的日级别任务。某一天只要已存在属于该用户的 `source` 为 2（历史上的拆解生成）或 3（夜间排期）的日级别任务，不论其状态是未完成、已完成还是已取消，这一天 SHALL 被视为已排好：系统 SHALL NOT 为这一天新建任务，也 SHALL NOT 修改这一天任何已有任务的标题、日期、开始时间、结束时间、预估时长或状态。只有手动任务（`source=1`，包含聊天里直接创建和拆解出的任务）的日子，以及没有任何日级别任务的日子，SHALL 被视为还没排好，系统 SHALL 按「不覆盖用户手动创建的任务」的规则为它们写入。一天是否已排好 SHALL 以本次运行开始时的数据为准；同一次运行里为同一个还没排好的日子生成的多条任务 SHALL 都被写入。该判断 SHALL 只看该用户自己的任务，SHALL NOT 受其他用户的任务影响。因本规则被丢弃的生成任务，系统 SHALL 在日志里记录用户和丢弃的数量。

#### Scenario: 已有夜间排期任务的日子不动

- **WHEN** 2026-11-05 已有该用户一条未完成的夜间排期任务「健身」18:00–19:00，批量排期时模型对同一天生成了「健身」17:00–18:00 和「阅读」20:00–21:00
- **THEN** 系统 SHALL NOT 为该天新建任何任务，「健身」SHALL 保持 18:00–19:00，当天任务数量 SHALL 不变

#### Scenario: 历史上拆解生成（source=2）的任务所在的日子也算已排好

- **WHEN** 2026-11-06 已有该用户历史上拆解生成的任务「跑步」（`source=2`），批量排期时模型对同一天生成了标题不同的「晨跑」
- **THEN** 系统 SHALL NOT 新建「晨跑」，当天 SHALL 只有「跑步」

#### Scenario: 已完成或已取消的系统任务也算已排好

- **WHEN** 2026-11-07 该用户唯一的系统任务状态是已完成（或已取消），批量排期时模型对同一天生成了新任务
- **THEN** 系统 SHALL NOT 为该天新建任务，已有任务的状态 SHALL 保持不变

#### Scenario: 只有手动任务的日子仍会被补

- **WHEN** 2026-11-08 该用户只有一条手动任务（`source=1`，在聊天里直接创建或拆解的任务）10:00–11:00，模型对同一天生成了 14:00–15:00 的任务
- **THEN** 系统 SHALL 写入该生成任务（`source=3`）

#### Scenario: 窗口里没有任何任务的新日子被补上

- **WHEN** 规划窗口终点那一天该用户没有任何日级别任务，模型为这一天生成了 2 条不重叠的任务
- **THEN** 系统 SHALL 写入这 2 条任务

#### Scenario: 同一个新日子的多条任务都被写入

- **WHEN** 某一天在运行开始时没有任何日级别任务，模型为这一天生成了 3 条互不重叠的任务
- **THEN** 系统 SHALL 写入全部 3 条，SHALL NOT 因为写入了第 1 条就把这一天当作已排好而丢弃其余的

#### Scenario: 连续两晚运行不改已有任务

- **WHEN** 第一晚批量排期为某一天写入了任务，第二晚模型对同一天生成了不同的标题和时间
- **THEN** 第二晚运行之后，该天的任务 SHALL 与第一晚运行之后逐字段一致，任务数量 SHALL 不变

#### Scenario: 其他用户的任务不影响

- **WHEN** 用户 B 在某一天已有夜间排期任务，用户 A 在同一天没有任何日级别任务，批量排期为用户 A 生成了该天的任务
- **THEN** 系统 SHALL 为用户 A 写入该天的任务，用户 B 的任务 SHALL 保持不变

#### Scenario: 丢弃时记录日志

- **WHEN** 某用户的生成结果里有 4 条任务落在已排好的日子上
- **THEN** 日志 SHALL 记录该用户和被丢弃的数量 4

### Requirement: 不覆盖用户手动创建的任务

LLM 在排期时 SHALL 收到所有 `source=1` 的日级别任务列表作为"已有安排（不得修改）"上下文，以防止覆盖用户手动安排；系统写入时 SHALL NOT 修改或删除 `source=1` 的任务记录。此外，写入前系统 MUST 做硬检查：如果一个系统生成的任务与同一用户同一天、未取消（`status!=3`）且有起止时间的手动任务（`source=1`）在时间上重叠，系统 SHALL NOT 新建该任务。时间重叠按开区间判断，首尾相接不算重叠；没有起止时间的手动任务、已取消的手动任务、其他日期或其他用户的手动任务 SHALL NOT 阻止写入。跳过时 SHALL 在日志里记录用户和跳过的数量。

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

### Requirement: 每用户独立运行与失败隔离

系统 SHALL 对每位 `status=1` 的用户独立执行排期，单个用户失败 SHALL NOT 中断其他用户的处理；每次单用户排期无论成功或失败都 SHALL 写入 `batch_compute_logs` 一条记录，status=1 表示成功、status=2 表示失败，同时记录 `tasks_created`、`tasks_updated` 和 `duration_ms`，其中 `tasks_updated` SHALL 恒为 0，因为夜间排期不再修改已有任务；LLM 调用失败时 `generatedTasks` SHALL 为空列表，对应日志 `error_message` SHALL 记录具体错误。

#### Scenario: 单用户 LLM 失败不影响其他用户

- **WHEN** 批量排期运行中用户 A 的 LLM 调用超时
- **THEN** 用户 A 对应的日志记录 `status` SHALL 为 2 且 `error_message` 包含错误描述，用户 B、C 的排期 SHALL 继续正常执行

#### Scenario: 成功运行写入完整日志

- **WHEN** 用户排期成功创建 5 条日级别任务
- **THEN** `batch_compute_logs` 中 SHALL 新增一条 status=1、`tasks_created=5`、`tasks_updated=0` 的记录，`duration_ms` SHALL 记录本次运行耗时

### Requirement: 生成的任务标题使用用户的语言

夜间批量排期为用户生成的日级任务，其标题 SHALL 使用该用户记录里的语言（见 `user/language`）：英文用户用英文，中文用户用中文。批量排期没有请求可读，SHALL 只依据用户记录里的语言。这条只约束新生成的标题，SHALL NOT 改动用户已有的任务标题。

#### Scenario: 英文用户的批量排期

- **WHEN** 夜间批量为语言记录为 `en` 的用户生成日级任务
- **THEN** 新生成的任务标题 SHALL 为英文

#### Scenario: 中文用户的批量排期不变

- **WHEN** 夜间批量为语言记录为 `zh` 的用户生成日级任务
- **THEN** 新生成的任务标题 SHALL 为中文，与引入语言功能之前一致

#### Scenario: 已有任务标题不被改动

- **WHEN** 夜间批量运行时，用户已有的任务标题与用户语言不同
- **THEN** 这些已有任务的标题 SHALL 保持不变
