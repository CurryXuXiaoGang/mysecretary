## ADDED Requirements

### Requirement: 撤销上一次修改

系统 SHALL 把同一条用户消息触发的整轮对话里对任务的所有改动（`create_task`、`update_task`、`delete_task`、`decompose_task`）记为一个批次，并记录每次改动前的任务状态以及删除时受影响的整棵子树。模型 SHALL 通过 `undo_last_change` 工具撤销上一次修改：系统 SHALL 在单个数据库事务里倒序回退当前用户最近一批尚未撤销的改动，按删除任务的规则移除该批新建任务及其子树（未完成的下级删除，已完成的下级保留并解除挂载）、把修改过的任务恢复为改动前的全部字段、恢复被删除的任务及被连带删除的子树并重新挂回被解挂的已完成子任务；撤销完成后该批次 SHALL 标记为已撤销，再次撤销才会回退更早的一批。撤销 SHALL 保留任务原有编号，SHALL 只作用于当前用户自己的数据，SHALL NOT 影响其他用户；当前这一轮自身正在记录的批次 SHALL NOT 被本轮撤销，同一轮对话里 SHALL 最多成功撤销一批，重复调用 SHALL 返回带 `error` 的结果且不再改动任务。撤销成功的结果 SHALL 包含该批改动的创建时间。没有可撤销改动时工具 SHALL 返回带 `error` 的结果且不修改任何数据。撤销本身 SHALL NOT 产生新的可撤销批次。当用户说「撤销刚才的修改」「撤销上一次修改」「改回去」等时，助手 SHALL 调用 `undo_last_change`，且只有工具返回成功后才能声称撤销完成。

#### Scenario: 一次对话改动多个任务后整批撤销

- **WHEN** 一条用户消息触发了新建两条任务、修改一条任务和删除一条带子任务的任务，随后用户说「撤销刚才的修改」
- **THEN** `undo_last_change` SHALL 在一次调用里删除这两条新建任务、把修改的任务恢复为改动前字段、恢复被删除的任务及其子任务并重新挂回已完成子任务，结果 SHALL 与这条消息之前一致

#### Scenario: 多次对话逐批撤销

- **WHEN** 用户先有一批任务改动，随后又有一批任务改动，然后连续两次要求撤销
- **THEN** 第一次撤销 SHALL 只回退最近一批改动，第二次撤销 SHALL 回退更早一批，已经撤销过的批次 SHALL NOT 被重复撤销

#### Scenario: 没有可撤销修改

- **WHEN** 当前用户没有尚未撤销的任务改动，模型调用 `undo_last_change`
- **THEN** 工具 SHALL 返回带 `error` 的结果，任务数据和撤销批次 SHALL NOT 发生变化，助手 SHALL 如实告知没有可撤销的修改

#### Scenario: 只撤销当前用户的数据

- **WHEN** 用户 A 和用户 B 都有尚未撤销的任务改动，用户 A 要求撤销
- **THEN** 系统 SHALL 只回退用户 A 最近一批改动，用户 B 的任务和撤销历史 SHALL 保持不变

#### Scenario: 没有调用工具不能声称撤销成功

- **WHEN** 用户要求撤销上一次修改，模型没有调用 `undo_last_change` 却回复「撤销好了」
- **THEN** 系统 SHALL 按「声称办好必须有工具调用支撑」处理，不发出这条回复，并给模型纠正提示要求调用 `undo_last_change`

## MODIFIED Requirements

### Requirement: 向模型提供的工具目录

系统 SHALL 在每次对话时向模型提供且仅提供以下 8 个工具，任何工具调用都只能操作当前认证用户自己的数据：

| 工具名 | 用途 | 关键参数 | 数据效果 |
|--------|------|---------|---------|
| `query_tasks` | 按日期范围和层级查询任务 | level（可选，1=年/2=月/3=周/4=日）、period_start、period_end | 只读 |
| `create_task` | 创建任意层级的新任务 | level、title、period_start、period_end；日级别需 start_time、end_time | 写入新任务，source=1，status=1 |
| `update_task` | 修改任务字段（标题、时间、状态等） | task_id；status（1=未完成 2=已完成 3=已取消） | 更新现有任务 |
| `delete_task` | 删除任务 | task_id | 级联删除未完成子任务；已完成子任务保留并解除父子关系 |
| `decompose_task` | 将年/月/周目标批量拆解为日级别子任务 | parent_task_id；sub_tasks 列表（最多 30 条） | 批量写入日级别子任务 |
| `undo_last_change` | 撤销上一次对话里对任务做的整批改动 | 无 | 回退最近一批尚未撤销的新建、修改、删除（含级联删除） |
| `sync_calendar` | 告知客户端日历会在本次对话结束后自动同步 | 无 | 无数据变更，仅返回提示文本 |
| `update_user_habit` | 追加用户习惯/偏好到档案 | content（一句话描述） | 追加（换行分隔）到 users.user_prompt_habit 列 |
