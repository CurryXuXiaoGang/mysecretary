## Purpose

为用户提供年/月/周/日四级任务体系：用户通过 AI 聊天创建和管理任务，客户端通过 REST 接口查询层级结构、日历打点和任务详情，并可直接勾选日级任务的完成状态。每条任务属于且仅属于一个用户，任务内容的编辑只走聊天。

## Requirements

### Requirement: 四级任务层级模型

系统 SHALL 以 1=年、2=月、3=周、4=日 四个层级存储任务，每条任务通过 `parent_id` 外键可选挂载到上一级父任务；日级别任务 SHALL 额外存储 `start_time`、`end_time`（HH:MM 格式）和 `estimated_duration_min` 字段，非日级别任务这三个字段值为 null。

#### Scenario: 日级别任务含时间字段

- **WHEN** 一条 level=4 的任务被创建，同时传入 start_time 和 end_time
- **THEN** 系统 SHALL 将其持久化，`period_start` 与 `period_end` SHALL 相同，均为当天日期

#### Scenario: 高层级任务不含时间字段

- **WHEN** 一条 level=1/2/3 的任务被创建
- **THEN** 系统 SHALL 允许 `start_time`、`end_time`、`estimated_duration_min` 均为 null，`period_start` 与 `period_end` 表示该任务覆盖的起止日期

### Requirement: 任务编辑只走聊天，勾选完成除外

系统 SHALL 只通过 AI 聊天工具（`create_task`、`decompose_task`、`update_task`、`delete_task`）创建、修改和删除任务；唯一的例外是用户在客户端直接设置日级任务的完成状态（见「手动设置日级任务完成状态」）。`/tasks/**` REST 接口 SHALL 不提供任何创建任务、删除任务的端点，也 SHALL 不提供修改标题、日期、时间或层级关系的端点，客户端无法绕过 AI 直接写入这些内容。

#### Scenario: REST 接口拒绝写操作

- **WHEN** 客户端向 `/tasks` 或 `/tasks/:id` 发送 POST/PUT/PATCH/DELETE 请求
- **THEN** 系统 SHALL 返回 HTTP 404 或 405，不创建也不修改任何任务

#### Scenario: AI 创建任务

- **WHEN** 用户通过聊天要求创建一条日级别任务
- **THEN** AI SHALL 调用 `create_task` 工具，系统 SHALL 以 `source=1` 保存该任务并返回新任务的 ID 和标题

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

### Requirement: source 字段标识任务来源

系统 SHALL 在每条任务上记录 `source` 字段，值为 1 表示由用户聊天直接创建（包括 `create_task` 和 `decompose_task`），值为 3 表示由夜间批量排期系统生成；该字段在下游排期和保护逻辑中被读取，SHALL 在任务创建时写入且后续不被系统自动覆盖。

#### Scenario: 聊天创建的任务 source=1

- **WHEN** AI 调用 `create_task` 或 `decompose_task` 写入任务
- **THEN** 新任务的 `source` SHALL 为 1

#### Scenario: 批量排期生成的任务 source=3

- **WHEN** 夜间批量排期任务写入一条新的日级别任务
- **THEN** 该任务的 `source` SHALL 为 3

### Requirement: 级联删除保留已完成后代

系统 SHALL 在事务中执行任务删除：首先将被删任务的所有已完成（status=2）后代的 `parent_id` 置为 null（保留为历史记录），然后递归删除所有未完成后代，最后删除任务本身。

#### Scenario: 未完成子任务随父任务一起删除

- **WHEN** 用户通过 AI 删除一条月级别任务，该任务下有两条 status=1 的日级别子任务
- **THEN** 系统 SHALL 在同一事务内删除该月任务及两条子任务，`tasks` 表中这三条记录 SHALL 消失

#### Scenario: 已完成子任务保留并解挂

- **WHEN** 用户通过 AI 删除一条月级别任务，该任务下有一条 status=2 的日级别子任务
- **THEN** 系统 SHALL 删除月任务，但 SHALL 保留该日级别子任务并将其 `parent_id` 置为 null

### Requirement: 按对话批次撤销任务改动

系统 SHALL 把同一条用户消息中对任务的新增、修改和删除（含级联删除及已完成子任务的解挂）记为该对话的一批改动，保存改动前的任务状态与受影响子树，供用户通过对话整批回退（工具与触发规则见 `chat/llm-tools`）。撤销 SHALL 在单个事务中完成，保留任务原有编号与字段，使任务状态与这批改动发生前一致；撤销新建的任务时 SHALL 对它的整棵子树按删除任务的规则处理（未完成子任务删除，已完成子任务保留并解除挂载），即使子树是改动之后由夜间排期等外部路径挂上的。撤销 SHALL 只作用于当前用户自己的数据。没有尚未撤销的改动时，撤销 SHALL 不改动任何数据。撤销本身 SHALL NOT 新增可撤销的改动批次。账号注销时 SHALL 清除该用户的全部撤销历史。

#### Scenario: 撤销修改和删除后恢复原字段与编号

- **WHEN** 一条对话消息修改了任务标题和时间，并删除了带子任务的目标，随后该批改动被撤销
- **THEN** 被修改的任务 SHALL 恢复为改动前的标题和时间，被删除的目标和子任务 SHALL 以原编号和原字段恢复，父子关系 SHALL 还原

#### Scenario: 撤销不影响其他用户

- **WHEN** 用户 A 撤销自己最近一批任务改动，用户 B 也有任务和撤销历史
- **THEN** 用户 A 的任务恢复到该批改动前，用户 B 的任务和撤销历史 SHALL 保持不变

#### Scenario: 注销时清除撤销历史

- **WHEN** 拥有任务撤销历史的用户注销账号
- **THEN** 该用户的撤销批次和操作记录 SHALL 全部被删除

---

### Requirement: 层级结构查询

系统 SHALL 通过 `GET /tasks/hierarchy?year=YYYY` 返回指定年份内所有 level 1、2、3 的任务（不含日级别），按层级升序、`period_start` 升序排列；该接口仅返回当前认证用户的数据。

#### Scenario: 查询指定年份的高层级任务

- **WHEN** 认证用户请求 `GET /tasks/hierarchy?year=2026`
- **THEN** 系统 SHALL 返回该用户 `period_start` 在 2026-01-01 至 2026-12-31 之间且 level 为 1、2 或 3 的所有任务，日级别任务 SHALL 不出现在结果中

### Requirement: 日历月视图打点查询

系统 SHALL 通过 `GET /tasks/calendar-marks?month=YYYY-MM` 返回一个日期到任务数的映射，统计该月内每天的 level=4 任务数量；已取消（status=3）的任务 SHALL 被排除在统计之外。

#### Scenario: 有任务的日期出现打点

- **WHEN** 认证用户请求 2026-08 月份打点，该月 2026-08-15 有 3 条 level=4 且 status=1 的任务
- **THEN** 响应中 SHALL 包含 `"2026-08-15": 3`

#### Scenario: 已取消任务不计入打点

- **WHEN** 某天的 level=4 任务全部为 status=3（已取消）
- **THEN** 该日期 SHALL 不出现在打点结果中

### Requirement: 今日与 30 天待办查询

系统 SHALL 通过 `GET /tasks/today` 返回当前认证用户在用户时区下"今日"的所有 level=4 任务，按 `start_time` 升序排列；`GET /tasks/upcoming` SHALL 返回今天起 30 天内（含今天）的所有 level=4 未取消（status!=3）任务，按 `period_start`、`start_time` 升序排列，供日历同步使用。

#### Scenario: today 接口按用户时区确定今日

- **WHEN** 认证用户的 `timezone` 为 `Asia/Shanghai`，当前 UTC 时间为某日 16:30
- **THEN** `GET /tasks/today` SHALL 返回该用户该日（北京时间）的所有 level=4 任务

#### Scenario: upcoming 接口排除已取消任务

- **WHEN** 窗口内某条 level=4 任务 status=3
- **THEN** 该任务 SHALL 不出现在 `GET /tasks/upcoming` 的响应中

### Requirement: 任务详情与祖先链路

系统 SHALL 通过 `GET /tasks/:id` 返回任务完整字段，同时附带从该任务向上递归查询得到的所有祖先任务列表（`ancestors` 字段），祖先按 level 升序排列；若任务不存在或不属于当前用户，SHALL 返回 `{ "error": "任务不存在" }`。

#### Scenario: 返回日级别任务及其祖先

- **WHEN** 认证用户请求一条 level=4 任务的详情，该任务的父链为 月→周→日
- **THEN** 响应 SHALL 包含该任务所有字段，`ancestors` 数组 SHALL 包含对应的月任务（level=2）和周任务（level=3）

#### Scenario: 跨用户访问被拒绝

- **WHEN** 认证用户 A 请求属于用户 B 的任务 ID
- **THEN** 系统 SHALL 返回 `{ "error": "任务不存在" }` 且 SHALL NOT 返回用户 B 的任务数据

### Requirement: 任务详情页区分取回失败与任务不存在

任务详情页取回任务详情失败时，客户端 SHALL 区分「取回失败」和「任务确实不存在」。取回失败（没有网络、超时、服务端出错等）时，详情页 SHALL 显示失败原因和一个「重试」按钮，失败原因沿用统一的错误提示（例如「网络连接失败，请检查网络后重试」；没有具体原因时为「加载失败，请稍后重试」），SHALL NOT 显示「任务不存在」；用户点击「重试」后，详情页 SHALL 重新取回，成功时显示任务详情并去掉失败提示。只有服务端明确答复任务不存在（见「任务详情与祖先链路」，对已删除的任务返回 `{ "error": "任务不存在" }`）时，详情页才 SHALL 显示「任务不存在」，此时 SHALL NOT 崩溃，也 SHALL NOT 显示「重试」。

#### Scenario: 断网时打开详情页

- **WHEN** 手机没有网络，用户打开一条任务的详情页
- **THEN** 详情页 SHALL 显示「网络连接失败，请检查网络后重试」和「重试」按钮，SHALL NOT 显示「任务不存在」

#### Scenario: 网络恢复后点击重试

- **WHEN** 详情页因断网显示了失败提示，网络恢复后用户点击「重试」
- **THEN** 详情页 SHALL 重新取回并显示该任务的详情，失败提示和「重试」按钮 SHALL 消失

#### Scenario: 任务已被删除

- **WHEN** 用户打开一条已被删除的任务的详情页（例如点击了一条任务提醒通知，而该任务在通知弹出后被删除），服务端答复任务不存在
- **THEN** 详情页 SHALL 显示「任务不存在」，App SHALL NOT 崩溃，页面上 SHALL NOT 出现「重试」按钮

### Requirement: 勾选后的通知重排不阻塞再次点击

用户勾选或取消勾选日级任务、服务端确认成功之后，客户端 SHALL 在后台重新取回任务并重排通知，SHALL NOT 让用户等待这一步结束：勾选框 SHALL 保持新状态，并且 SHALL 能立即再次点击。重排通知失败或很慢 SHALL NOT 影响勾选结果，也 SHALL NOT 让勾选框变得不可点击。同一任务的上一次勾选请求还在等待服务端响应时，再次点击 SHALL 被忽略，不发出第二个请求。

#### Scenario: 通知重排还在进行时再次点击

- **WHEN** 用户在详情页勾选一条日级任务完成，服务端已确认，通知重排因为网络慢还没有结束，用户立即再次点击勾选框
- **THEN** 勾选框 SHALL 立即变回未勾选，客户端 SHALL 向服务端发出取消勾选的请求，SHALL NOT 要求用户等通知重排结束

#### Scenario: 服务端请求还在进行时再次点击

- **WHEN** 用户勾选一条日级任务完成，服务端还没有响应，用户再次点击同一个勾选框
- **THEN** 这次点击 SHALL 被忽略，客户端 SHALL NOT 发出第二个请求

### Requirement: 勾选圈的读屏标签随状态变化

日历页任务卡片上勾选圈的读屏标签 SHALL 如实反映任务当前状态：任务未完成时读「标记『标题』为已完成」，已完成时读「『标题』已完成，点击取消」；标签 SHALL 随勾选状态的变化立即更新，SHALL NOT 在已完成的任务上仍读「标记为已完成」。

#### Scenario: 未完成的任务

- **WHEN** 用户用读屏软件浏览一条未完成的日级任务卡片
- **THEN** 勾选圈 SHALL 被读作「标记『开会』为已完成」，并带有未勾选的状态

#### Scenario: 勾选之后

- **WHEN** 用户勾选了这条任务，卡片显示为已完成
- **THEN** 勾选圈 SHALL 被读作「『开会』已完成，点击取消」，并带有已勾选的状态，SHALL NOT 再读作「标记『开会』为已完成」
