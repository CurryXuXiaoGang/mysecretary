## RENAMED Requirements

- FROM: `### Requirement: 四级任务层级模型`
- TO: `### Requirement: 任务层级模型`
- FROM: `### Requirement: 任务内容的编辑只走聊天，页面上只能勾选完成和删除日级任务`
- TO: `### Requirement: 任务内容的编辑只走聊天，页面上只能做少数几样操作`

## MODIFIED Requirements

### Requirement: 任务层级模型

系统 SHALL 以 1=年、5=季、2=月、3=周、4=日 五个层级存储任务（从大到小是年、季、月、周、日；列出目标时按这个顺序，不按编号），每条任务通过 `parent_id` 外键可选挂载到上级任务；日级别任务 SHALL 额外存储 `start_time`、`end_time`（HH:MM 格式）和 `estimated_duration_min` 字段，非日级别任务这三个字段值为 null。季目标 SHALL 覆盖一个自然季（1–3 月、4–6 月、7–9 月、10–12 月），用户另说了起止日期的照用户说的。

#### Scenario: 日级别任务含时间字段

- **WHEN** 一条 level=4 的任务被创建，同时传入 start_time 和 end_time
- **THEN** 系统 SHALL 将其持久化，`period_start` 与 `period_end` SHALL 相同，均为当天日期

#### Scenario: 高层级任务不含时间字段

- **WHEN** 一条年、季、月、周目标被创建
- **THEN** 系统 SHALL 允许 `start_time`、`end_time`、`estimated_duration_min` 均为 null，`period_start` 与 `period_end` 表示该任务覆盖的起止日期

### Requirement: 任务内容的编辑只走聊天，页面上只能做少数几样操作

系统 SHALL 只通过 AI 聊天工具（`create_task`、`decompose_task`、`update_task`、`delete_task`）创建任务、修改任务内容（标题、日期、时间、层级、拆不拆）、删除任意层级的任务；这里的聊天包括聊天页，也包括日历页和任务详情页内嵌的聊天框（见 `chat/inline-chat`）。例外只有用户在客户端直接做的四件事：设置日级任务的完成状态、删除一条日级任务、记目标的结果（见 `task/goal-outcome`）、给日级任务选目标（见 `task/goal-link`）。`/tasks/**` REST 接口 SHALL NOT 提供任何创建任务的端点，也 SHALL NOT 提供修改标题、日期、时间或层级的端点；删除端点只接受日级任务，客户端无法直接删除年、季、月、周目标。

#### Scenario: REST 接口拒绝写操作

- **WHEN** 客户端向 `/tasks` 发送 POST/PUT/PATCH/DELETE 请求，或向 `/tasks/:id` 发送 POST/PUT/PATCH 请求（`/tasks/:id` 的 DELETE 仅限日级任务，见「删除日级任务」）
- **THEN** 系统 SHALL 返回 HTTP 404 或 405，不创建也不修改任何任务

#### Scenario: AI 创建任务

- **WHEN** 用户通过聊天要求创建一条日级别任务
- **THEN** AI SHALL 调用 `create_task` 工具，系统 SHALL 以 `source=1` 保存该任务并返回新任务的 ID 和标题

#### Scenario: 页面内嵌的聊天框同样走聊天工具

- **WHEN** 用户在任务详情页的聊天框里说「把开会改到 16 点」
- **THEN** 助手 SHALL 调用 `update_task` 修改该任务，页面上 SHALL NOT 出现任何直接修改标题或时间的表单

### Requirement: 级联删除保留已完成后代

系统 SHALL 在事务中执行任务删除：被删任务名下任意深度的已完成（status=2）后代 SHALL 保留并把 `parent_id` 置为 null；其余后代（包括挂在已完成后代下面的）SHALL 删除；最后删除任务本身。

#### Scenario: 未完成子任务随父任务一起删除

- **WHEN** 用户通过 AI 删除一条月级别任务，该任务下有两条 status=1 的日级别子任务
- **THEN** 系统 SHALL 在同一事务内删除该月任务及两条子任务，`tasks` 表中这三条记录 SHALL 消失

#### Scenario: 已完成子任务保留并解挂

- **WHEN** 用户通过 AI 删除一条月级别任务，该任务下有一条 status=2 的日级别子任务
- **THEN** 系统 SHALL 删除月任务，但 SHALL 保留该日级别子任务并将其 `parent_id` 置为 null

#### Scenario: 已完成目标名下没打勾的任务

- **WHEN** 删除一个年目标，它名下有一个已完成的月目标，月目标名下有一条未打勾和一条已打勾的日任务
- **THEN** 月目标和已打勾的任务 SHALL 保留，未打勾的任务 SHALL 删除；撤销后三条 SHALL 全部回到原来的位置
