## ADDED Requirements

### Requirement: 记录初定日期、延期次数和完成时间

系统 SHALL 为每条任务记录初定日期、延期次数和完成时间，并在返回任务数据的接口里带上这三项。新建的任务以及本要求上线前已有的任务，初定日期和完成时间 SHALL 为空、延期次数 SHALL 为 0，SHALL NOT 回填。

- **延期**：日级任务的 `period_start` 改到更晚的日期时，延期次数 SHALL 加 1，不论是用户在聊天里改的还是系统挪的；初定日期为空时 SHALL 记下改动前的日期，之后 SHALL NOT 再改。日期不变或提前 SHALL NOT 计数。年、月、周任务 SHALL NOT 记延期。
- **完成时间**：任意层级的任务从其他状态变为已完成时 SHALL 记下当时的时刻；已经是已完成时再次标记 SHALL 保留原时刻；变为未完成或已取消时 SHALL 清空。
- **撤销**：「撤销上一次修改」SHALL 把这三项还原为那一批改动之前的值。本要求上线前记录的改动批次 SHALL 仍能正常撤销。

#### Scenario: 推后一天记一次延期

- **WHEN** 一条 2026-12-26 的日级任务被改到 2026-12-27
- **THEN** 初定日期 SHALL 为 2026-12-26，延期次数 SHALL 为 1

#### Scenario: 再次推后保留初定日期

- **WHEN** 上述任务再从 2026-12-27 改到 2026-12-29
- **THEN** 初定日期 SHALL 仍为 2026-12-26，延期次数 SHALL 为 2

#### Scenario: 提前或只改钟点不计数

- **WHEN** 一条日级任务被改到更早的日期，或只改了开始时间
- **THEN** 延期次数和初定日期 SHALL 保持不变

#### Scenario: 目标改日期不记延期

- **WHEN** 一条月任务的起始日期被改到更晚
- **THEN** 它的延期次数 SHALL 仍为 0，初定日期 SHALL 仍为空

#### Scenario: 勾选和取消勾选

- **WHEN** 用户勾选一条未完成的日级任务，之后又取消勾选
- **THEN** 勾选后完成时间 SHALL 为勾选的时刻，取消后 SHALL 为空

#### Scenario: 重复标记完成保留原时刻

- **WHEN** 一条已完成的任务再次被勾选完成，或在聊天里再次标记已完成
- **THEN** 完成时间 SHALL 保持第一次的时刻

#### Scenario: 聊天里标记目标完成

- **WHEN** 用户在聊天里说一个月目标完成了，秘书把它改为已完成
- **THEN** 该月任务的完成时间 SHALL 为改动的时刻

#### Scenario: 撤销一次推后

- **WHEN** 一轮聊天把一条没延期过的任务推后一天，用户随后说「撤销上一次修改」
- **THEN** 任务日期 SHALL 还原，延期次数 SHALL 为 0，初定日期 SHALL 为空

#### Scenario: 撤销上线前的改动

- **WHEN** 用户撤销一批本要求上线前记录的改动
- **THEN** 撤销 SHALL 成功，还原出的任务延期次数 SHALL 为 0

## MODIFIED Requirements

### Requirement: 手动设置日级任务完成状态

系统 SHALL 通过 `PATCH /tasks/:id/completion` 让用户直接设置一条日级任务的完成状态，请求体为 `{ "completed": true }` 或 `{ "completed": false }`，给出的是目标状态而不是「切换」：`true` 把任务设为已完成（`status=2`），`false` 设为未完成（`status=1`）。该接口只允许在未完成和已完成之间转换，SHALL 只修改任务的 `status`，以及随之维护的完成时间（见「记录初定日期、延期次数和完成时间」），不修改其他任何字段，成功时 SHALL 返回更新后的任务。目标状态与任务当前状态相同时 SHALL 同样成功返回，不报错、不改变其他字段。任务不存在或不属于当前用户时，SHALL 返回 HTTP 404 和 `任务不存在`；任务不是日级任务（`level` 不为 4）或已取消（`status=3`）时，SHALL 返回 HTTP 400 和中文原因，且 SHALL NOT 修改任务；请求体缺少 `completed` 或其值不是布尔值时，SHALL 返回 HTTP 400。该操作 SHALL NOT 改变任何其他任务（包括上级和下级任务），SHALL NOT 产生可被「撤销上一次修改」回退的改动批次。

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
