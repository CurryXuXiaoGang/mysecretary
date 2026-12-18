## RENAMED Requirements

- FROM: `### Requirement: 聊天是唯一写入路径`
- TO: `### Requirement: 任务编辑只走聊天，勾选完成除外`

## MODIFIED Requirements

### Requirement: 任务编辑只走聊天，勾选完成除外

系统 SHALL 只通过 AI 聊天工具（`create_task`、`decompose_task`、`update_task`、`delete_task`）创建、修改和删除任务；唯一的例外是用户在客户端直接设置日级任务的完成状态（见「手动设置日级任务完成状态」）。`/tasks/**` REST 接口 SHALL 不提供任何创建任务、删除任务的端点，也 SHALL 不提供修改标题、日期、时间或层级关系的端点，客户端无法绕过 AI 直接写入这些内容。

#### Scenario: REST 接口拒绝写操作

- **WHEN** 客户端向 `/tasks` 或 `/tasks/:id` 发送 POST/PUT/PATCH/DELETE 请求
- **THEN** 系统 SHALL 返回 HTTP 404 或 405，不创建也不修改任何任务

#### Scenario: AI 创建任务

- **WHEN** 用户通过聊天要求创建一条日级别任务
- **THEN** AI SHALL 调用 `create_task` 工具，系统 SHALL 以 `source=1` 保存该任务并返回新任务的 ID 和标题

## ADDED Requirements

### Requirement: 手动设置日级任务完成状态

系统 SHALL 通过 `PATCH /tasks/:id/completion` 让用户直接设置一条日级任务的完成状态，请求体为 `{ "completed": true }` 或 `{ "completed": false }`，给出的是目标状态而不是「切换」：`true` 把任务设为已完成（`status=2`），`false` 设为未完成（`status=1`）。该接口只允许在未完成和已完成之间转换，SHALL 只修改任务的 `status`，不修改其他任何字段，成功时 SHALL 返回更新后的任务。目标状态与任务当前状态相同时 SHALL 同样成功返回，不报错、不改变其他字段。任务不存在或不属于当前用户时，SHALL 返回 HTTP 404 和 `任务不存在`；任务不是日级任务（`level` 不为 4）或已取消（`status=3`）时，SHALL 返回 HTTP 400 和中文原因，且 SHALL NOT 修改任务；请求体缺少 `completed` 或其值不是布尔值时，SHALL 返回 HTTP 400。该操作 SHALL NOT 改变任何其他任务（包括上级和下级任务），SHALL NOT 产生可被「撤销上一次修改」回退的改动批次。

#### Scenario: 勾选完成

- **WHEN** 认证用户对自己一条 `status=1` 的日级任务发送 `{ "completed": true }`
- **THEN** 系统 SHALL 把该任务的 `status` 置为 2，返回的任务 `status` SHALL 为 2，任务的标题、日期、时间等其他字段 SHALL 保持不变

#### Scenario: 取消勾选

- **WHEN** 认证用户对自己一条 `status=2` 的日级任务发送 `{ "completed": false }`
- **THEN** 系统 SHALL 把该任务的 `status` 置为 1

#### Scenario: 重复提交相同的目标状态

- **WHEN** 认证用户对一条已经是 `status=2` 的日级任务再次发送 `{ "completed": true }`
- **THEN** 系统 SHALL 成功返回该任务，`status` 仍为 2

#### Scenario: 非日级任务被拒绝

- **WHEN** 认证用户对自己一条 level=2 的月任务发送 `{ "completed": true }`
- **THEN** 系统 SHALL 返回 HTTP 400 和中文原因，该任务的 `status` SHALL 保持不变

#### Scenario: 已取消的任务被拒绝

- **WHEN** 认证用户对自己一条 `status=3` 的日级任务发送 `{ "completed": true }` 或 `{ "completed": false }`
- **THEN** 系统 SHALL 返回 HTTP 400 和中文原因，该任务的 `status` SHALL 保持为 3

#### Scenario: 跨用户操作被拒绝

- **WHEN** 认证用户 A 对属于用户 B 的日级任务 ID 发送 `{ "completed": true }`
- **THEN** 系统 SHALL 返回 HTTP 404 和 `任务不存在`，用户 B 的任务 SHALL 保持不变

#### Scenario: 请求体不合法

- **WHEN** 认证用户对自己的日级任务发送缺少 `completed` 的请求体，或 `completed` 为字符串 `"yes"`
- **THEN** 系统 SHALL 返回 HTTP 400，任务 SHALL 保持不变

#### Scenario: 不影响上下级任务

- **WHEN** 一条日级任务有已完成或未完成的父周任务，用户勾选该日级任务完成
- **THEN** 只有这条日级任务的 `status` SHALL 变化，其父任务和其他日级任务 SHALL 保持不变

#### Scenario: 勾选不产生可撤销的改动批次

- **WHEN** 用户没有任何尚未撤销的聊天改动，勾选了一条日级任务完成，随后对助手说「撤销上一次修改」
- **THEN** 助手 SHALL 得到没有可撤销改动的结果，该任务 SHALL 保持已完成

#### Scenario: 勾选之后撤销同一任务的聊天改动

- **WHEN** 一轮聊天对话修改了某条日级任务的标题，用户随后勾选该任务完成，再对助手说「撤销上一次修改」
- **THEN** 该任务 SHALL 恢复为那一批改动之前的全部字段，包括未完成状态

### Requirement: 客户端在详情页和日历页勾选日级任务

客户端 SHALL 在任务详情页和日历页的任务卡片上，为未取消的日级任务提供勾选框，用户点击勾选框即设置该任务的完成状态：未勾选时点击为设为已完成，已勾选时点击为设为未完成。勾选框 SHALL 在用户点击后立即显示新状态，不等待服务端响应；服务端返回失败时，勾选框 SHALL 回到点击之前的状态，并 SHALL 向用户显示失败原因。年、月、周任务的详情页 SHALL NOT 显示勾选框；已取消的任务 SHALL NOT 显示勾选框，且 SHALL 显示为已取消状态。日历页任务卡片上，只有勾选框所在区域 SHALL 响应勾选，卡片其余部分 SHALL 仍然进入任务详情；勾选框的可点击范围 SHALL 明显大于其图形本身，避免误点进详情。任务的完成状态变化后，日历页当天的「x / y 项已完成」摘要和卡片的显示 SHALL 随之更新，从详情页返回日历页时 SHALL 与详情页一致。任务详情页底部的提示 SHALL 说明时间、标题等修改仍需通过聊天告知助手。

#### Scenario: 在日历页卡片上勾选

- **WHEN** 用户在日历页点击一条未完成日级任务卡片左侧的勾选框
- **THEN** 该卡片 SHALL 立即显示为已完成（勾选圈变为对勾、标题划线），当天摘要 SHALL 更新为多一项已完成，且 SHALL NOT 打开任务详情页

#### Scenario: 点击卡片其余部分进入详情

- **WHEN** 用户点击日历页任务卡片上勾选框以外的区域
- **THEN** 客户端 SHALL 打开该任务的详情页，任务的完成状态 SHALL 保持不变

#### Scenario: 在详情页取消勾选

- **WHEN** 用户打开一条已完成的日级任务详情页，点击勾选框
- **THEN** 勾选框 SHALL 立即变为未勾选，详情页的「状态」一行 SHALL 随之更新，服务端该任务 SHALL 变为 `status=1`

#### Scenario: 失败时回滚并提示

- **WHEN** 用户勾选一条任务时手机没有网络，请求失败
- **THEN** 勾选框 SHALL 回到未勾选，客户端 SHALL 提示网络连接失败，任务的完成状态 SHALL 保持不变

#### Scenario: 详情页勾选后返回日历页

- **WHEN** 用户从日历页点进一条日级任务详情，在详情页勾选完成，再返回日历页
- **THEN** 日历页该任务的卡片 SHALL 显示为已完成，当天的「x / y 项已完成」SHALL 包含这条任务，SHALL NOT 需要用户手动刷新

#### Scenario: 非日级任务没有勾选框

- **WHEN** 用户打开一条月任务的详情页
- **THEN** 详情页 SHALL NOT 显示勾选框，其余内容 SHALL 与改动前一致

#### Scenario: 已取消任务没有勾选框

- **WHEN** 日历页某天有一条已取消的日级任务
- **THEN** 该任务卡片 SHALL 显示为已取消状态，SHALL NOT 显示勾选框，用户 SHALL NOT 能通过点击卡片左侧改变它的状态

#### Scenario: 从通知进入详情页后勾选

- **WHEN** 用户点击任务提醒通知进入一条日级任务的详情页并勾选完成，随后手动打开日历页该任务所在的日期
- **THEN** 该任务 SHALL 显示为已完成
