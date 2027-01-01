## Purpose

为用户提供年/月/周/日四级任务体系：用户通过 AI 聊天创建和管理任务，客户端通过 REST 接口查询层级结构、日历打点和任务详情，并可直接勾选日级任务的完成状态、直接删除日级任务（删除记入撤销历史，可以用对话撤销）。每条任务属于且仅属于一个用户，任务内容的编辑只走聊天，包括日历页和任务详情页内嵌的聊天框。

## Requirements

### Requirement: 任务层级模型

系统 SHALL 以 1=年、5=季、2=月、3=周、4=日 五个层级存储任务（从大到小是年、季、月、周、日；列出目标时按这个顺序，不按编号），每条任务通过 `parent_id` 外键可选挂载到上级任务；日级别任务 SHALL 额外存储 `start_time`、`end_time`（HH:MM 格式）和 `estimated_duration_min` 字段，非日级别任务这三个字段值为 null。目标和更大目标的上下级 SHALL NOT 用 `parent_id` 记，规则见 `task/goal-levels`。季目标 SHALL 覆盖一个自然季（1–3 月、4–6 月、7–9 月、10–12 月），用户另说了起止日期的照用户说的。

#### Scenario: 日级别任务含时间字段

- **WHEN** 一条 level=4 的任务被创建，同时传入 start_time 和 end_time
- **THEN** 系统 SHALL 将其持久化，`period_start` 与 `period_end` SHALL 相同，均为当天日期

#### Scenario: 高层级任务不含时间字段

- **WHEN** 一条年、季、月、周目标被创建
- **THEN** 系统 SHALL 允许 `start_time`、`end_time`、`estimated_duration_min` 均为 null，`period_start` 与 `period_end` 表示该任务覆盖的起止日期

### Requirement: 任务内容的编辑只走聊天，页面上只能做少数几样操作

系统 SHALL 只通过 AI 聊天工具（`create_task`、`decompose_task`、`update_task`、`delete_task`）创建任务、修改任务内容（标题、日期、时间、层级、拆不拆）、删除任意层级的任务；这里的聊天包括聊天页，也包括日历页和任务详情页内嵌的聊天框（见 `chat/inline-chat`）。例外只有用户在客户端直接做的四件事：设置日级任务的完成状态、删除一条日级任务、记目标的结果（见 `task/goal-outcome`）、给日级任务选目标和给目标选上级（见 `task/goal-link`、`task/goal-levels`）。`/tasks/**` REST 接口 SHALL NOT 提供任何创建任务的端点，也 SHALL NOT 提供修改标题、日期、时间或层级的端点；删除端点只接受日级任务，客户端无法直接删除年、季、月、周目标。

#### Scenario: REST 接口拒绝写操作

- **WHEN** 客户端向 `/tasks` 发送 POST/PUT/PATCH/DELETE 请求，或向 `/tasks/:id` 发送 POST/PUT/PATCH 请求（`/tasks/:id` 的 DELETE 仅限日级任务，见「删除日级任务」）
- **THEN** 系统 SHALL 返回 HTTP 404 或 405，不创建也不修改任何任务

#### Scenario: AI 创建任务

- **WHEN** 用户通过聊天要求创建一条日级别任务
- **THEN** AI SHALL 调用 `create_task` 工具，系统 SHALL 以 `source=1` 保存该任务并返回新任务的 ID 和标题

#### Scenario: 页面内嵌的聊天框同样走聊天工具

- **WHEN** 用户在任务详情页的聊天框里说「把开会改到 16 点」
- **THEN** 助手 SHALL 调用 `update_task` 修改该任务，页面上 SHALL NOT 出现任何直接修改标题或时间的表单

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

### Requirement: 客户端在详情页和日历页勾选日级任务

客户端 SHALL 在任务详情页和日历页的任务卡片上，为未取消的日级任务提供勾选框，用户点击勾选框即设置该任务的完成状态：未勾选时点击为设为已完成，已勾选时点击为设为未完成。勾选框 SHALL 在用户点击后立即显示新状态，不等待服务端响应；服务端返回失败时，勾选框 SHALL 回到点击之前的状态，并 SHALL 向用户显示失败原因。年、月、周任务的详情页 SHALL NOT 显示勾选框；已取消的任务 SHALL NOT 显示勾选框，且 SHALL 显示为已取消状态。日历页任务卡片上，只有勾选框所在区域 SHALL 响应勾选，卡片其余部分 SHALL 仍然进入任务详情；勾选框的可点击范围 SHALL 明显大于其图形本身，避免误点进详情。任务的完成状态变化后，日历页当天的「x / y 项已完成」摘要和卡片的显示 SHALL 随之更新，从详情页返回日历页时 SHALL 与详情页一致。任务详情页 SHALL NOT 再显示「时间、标题等修改请通过聊天告知助手」这条底部提示，因为页面底部已经有聊天输入条（见 `chat/inline-chat`）。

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
- **THEN** 详情页 SHALL NOT 显示勾选框，层级、时间、状态等其余内容 SHALL 照常显示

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

系统 SHALL 在事务中执行任务删除：被删目标的下级目标（级别更小的目标）不管结果 SHALL 都保留，连同它名下的任务，只是不再算在被删的目标里（见 `task/goal-levels`）；其余后代里，任意深度的已完成（status=2）后代 SHALL 保留并把 `parent_id` 置为 null，还算在别的目标里的按 `task/goal-link` 留下，剩下的（包括挂在已完成后代下面的）SHALL 删除；最后删除任务本身。

#### Scenario: 未完成子任务随父任务一起删除

- **WHEN** 用户通过 AI 删除一条月级别任务，该任务下有两条 status=1 的日级别子任务
- **THEN** 系统 SHALL 在同一事务内删除该月任务及两条子任务，`tasks` 表中这三条记录 SHALL 消失

#### Scenario: 已完成子任务保留并解挂

- **WHEN** 用户通过 AI 删除一条月级别任务，该任务下有一条 status=2 的日级别子任务
- **THEN** 系统 SHALL 删除月任务，但 SHALL 保留该日级别子任务并将其 `parent_id` 置为 null

#### Scenario: 下级目标留下

- **WHEN** 删除一个年目标，它下面挂着一个没做完的月目标，月目标名下有一条未打勾和一条已打勾的日任务
- **THEN** 月目标和两条任务 SHALL 都保留，月目标 SHALL 不再算在任何目标里；撤销后月目标 SHALL 重新算在年目标里

### Requirement: 按对话批次撤销任务改动

系统 SHALL 把同一条用户消息中对任务的新增、修改和删除（含级联删除及已完成子任务的解挂）记为该对话的一批改动，保存改动前的任务状态与受影响子树，供用户通过对话整批回退（工具与触发规则见 `chat/llm-tools`）。用户在日历页或任务详情页直接删除一条日级任务时（见「删除日级任务」），这次删除 SHALL 单独记为一批改动（只含这一次删除，没有对应的用户消息），与对话产生的批次一样可以被整批回退，规则相同。撤销 SHALL 在单个事务中完成，保留任务原有编号与字段，使任务状态与这批改动发生前一致；撤销新建的任务时 SHALL 对它的整棵子树按删除任务的规则处理（未完成子任务删除，已完成子任务保留并解除挂载），即使子树是改动之后由夜间排期等外部路径挂上的。撤销 SHALL 只作用于当前用户自己的数据。没有尚未撤销的改动时，撤销 SHALL 不改动任何数据。撤销本身 SHALL NOT 新增可撤销的改动批次。账号注销时 SHALL 清除该用户的全部撤销历史。

#### Scenario: 撤销修改和删除后恢复原字段与编号

- **WHEN** 一条对话消息修改了任务标题和时间，并删除了带子任务的目标，随后该批改动被撤销
- **THEN** 被修改的任务 SHALL 恢复为改动前的标题和时间，被删除的目标和子任务 SHALL 以原编号和原字段恢复，父子关系 SHALL 还原

#### Scenario: 撤销不影响其他用户

- **WHEN** 用户 A 撤销自己最近一批任务改动，用户 B 也有任务和撤销历史
- **THEN** 用户 A 的任务恢复到该批改动前，用户 B 的任务和撤销历史 SHALL 保持不变

#### Scenario: 注销时清除撤销历史

- **WHEN** 拥有任务撤销历史的用户注销账号
- **THEN** 该用户的撤销批次和操作记录 SHALL 全部被删除

#### Scenario: 撤销页面上的删除

- **WHEN** 用户在日历页滑动删除了日级任务「开会」，随后对助手说「撤销上一次修改」
- **THEN** 「开会」SHALL 以原编号和原字段恢复，日历页在回复结束刷新后 SHALL 再次显示它

#### Scenario: 页面删除之后又有对话改动，逐批撤销

- **WHEN** 用户先在日历页删除了任务 A，随后对助手说「把开会改到 16 点」（一批改动），再连续两次对助手说「撤销上一次修改」
- **THEN** 第一次撤销 SHALL 只回退改时间的那一批，A 仍然处于已删除；第二次撤销 SHALL 恢复 A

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

系统 SHALL 通过 `GET /tasks/:id` 返回任务完整字段，同时附带从该任务向上递归查询得到的所有祖先任务列表（`ancestors` 字段），祖先先沿 `parent_id` 找到拆出它的那个目标，再沿那个目标的上级（见 `task/goal-levels`）一直往上（目标自己的详情同样列出它上面的），按年、季、月、周的顺序大的在前；取消了的上级按没挂处理，到那里为止；勾选归过去的目标 SHALL NOT 进这一串；若任务不存在或不属于当前用户，SHALL 返回 `{ "error": "任务不存在" }`。

#### Scenario: 返回日级别任务及其祖先

- **WHEN** 认证用户请求一条 level=4 任务的详情，该任务从一个周目标拆出来，周目标算在月目标里、月目标算在季目标里、季目标算在年目标里
- **THEN** 响应 SHALL 包含该任务所有字段，`ancestors` 数组 SHALL 依次包含年、季、月、周目标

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

### Requirement: 删除日级任务

系统 SHALL 通过 `DELETE /tasks/:id` 让用户直接删除一条日级任务。成功时 SHALL 返回 HTTP 200 和 `{ "success": true }`，该任务的记录 SHALL 被删除。任何状态（未完成、已完成、已取消）的日级任务都可以删除。任务不存在、不属于当前用户，或编号不是 1 到 18 位数字时，SHALL 返回 HTTP 404 和 `任务不存在`，响应体里 SHALL 带 `code: "task_not_found"`，让客户端能把「任务已经不在了」和别的 404（例如接口不存在）区分开；任务不是日级任务（`level` 不为 4）时，SHALL 返回 HTTP 400 和说明原因的文字（随请求语言），且 SHALL NOT 删除该任务及其下级任务。该操作 SHALL 只删除这一条任务，SHALL NOT 改变任何其他任务（包括它的上级任务和同一天的其他任务）。每次成功的删除 SHALL 单独记为一批可被「撤销上一次修改」回退的改动（见「按对话批次撤销任务改动」）。

#### Scenario: 删除未完成的日级任务

- **WHEN** 认证用户对自己一条 `status=1` 的日级任务发送 `DELETE /tasks/:id`
- **THEN** 系统 SHALL 返回 HTTP 200 和 `{ "success": true }`，该任务 SHALL 不再出现在当天任务列表、月历打点统计和 `GET /tasks/upcoming` 中，`GET /tasks/:id` SHALL 返回 `{ "error": "任务不存在" }`

#### Scenario: 删除已完成和已取消的日级任务

- **WHEN** 认证用户分别对自己一条 `status=2` 和一条 `status=3` 的日级任务发送 `DELETE /tasks/:id`
- **THEN** 两次请求 SHALL 都成功，两条任务 SHALL 都被删除

#### Scenario: 重复删除返回任务不存在

- **WHEN** 认证用户对已经删除的任务再次发送 `DELETE /tasks/:id`
- **THEN** 系统 SHALL 返回 HTTP 404 和 `任务不存在`，响应体里 SHALL 带 `code: "task_not_found"`

#### Scenario: 非日级任务被拒绝

- **WHEN** 认证用户对自己一条带两条日级子任务的月任务发送 `DELETE /tasks/:id`
- **THEN** 系统 SHALL 返回 HTTP 400 和说明原因的文字，该月任务和两条子任务 SHALL 全部保持不变

#### Scenario: 跨用户操作被拒绝

- **WHEN** 认证用户 A 对属于用户 B 的日级任务 ID 发送 `DELETE /tasks/:id`
- **THEN** 系统 SHALL 返回 HTTP 404 和 `任务不存在`，用户 B 的任务 SHALL 保持不变

#### Scenario: 编号格式不对

- **WHEN** 认证用户发送 `DELETE /tasks/abc`
- **THEN** 系统 SHALL 返回 HTTP 404 和 `任务不存在`

#### Scenario: 不影响其他任务

- **WHEN** 一条日级任务有父周任务，同一天还有另外两条任务，用户删除这条日级任务
- **THEN** 只有这一条任务 SHALL 被删除，父周任务和同一天的另外两条任务 SHALL 保持不变

#### Scenario: 删除之后可以撤销

- **WHEN** 用户删除了一条日级任务，随后对助手说「撤销上一次修改」
- **THEN** 助手 SHALL 调用 `undo_last_change`，该任务 SHALL 以原编号和原字段恢复

#### Scenario: 每次删除各算一批

- **WHEN** 用户先后删除了任务 A 和任务 B，然后对助手说一次「撤销上一次修改」
- **THEN** 只有后删除的 B SHALL 被恢复，A 仍然处于已删除

### Requirement: 日历页滑动删除，详情页点击删除

客户端 SHALL 在日历页的日级任务卡片上提供向左滑动删除：向左拖动时卡片露出红色底色，底色上有垃圾桶图标和「删除」字样；拖动超过卡片宽度的 40% 后松手 SHALL 立即删除该任务，不弹确认；不足 40% 松手时卡片 SHALL 弹回原位，任务保持不变。任何状态的日级任务卡片都可以滑动删除。松手删除后，卡片 SHALL 立即从列表里消失，不等待服务端响应；服务端返回失败时，卡片 SHALL 回到原来的位置，并 SHALL 向用户显示失败原因；服务端答复任务不存在（HTTP 404 且响应带 `code: "task_not_found"`）时，SHALL 当作已经删除，卡片保持消失，SHALL NOT 提示错误；不带这个 `code` 的 404（例如服务端还不支持删除接口）SHALL 当作失败处理。同一条任务上一次删除请求还在等待服务端响应时，再次删除 SHALL 被忽略，不发出第二个请求。删除成功后，日历页当天的「x / y 项已完成」摘要和任务数 SHALL 随之更新，月历上该日的圆点数量 SHALL 随之更新（当天最后一条被删除后圆点消失）。

客户端 SHALL 在日级任务的详情页顶部栏右侧显示删除按钮（垃圾桶图标，读屏标签为「删除任务」）；年、月、周任务的详情页和显示「任务不存在」的详情页 SHALL NOT 显示该按钮。用户点击按钮即删除该任务，不弹确认。点击后按钮 SHALL 立即不可再点，直到请求结束。成功时详情页 SHALL 回到上一页，上一页若是日历页，该任务 SHALL 已不在列表里，SHALL NOT 需要手动刷新；失败时 SHALL 停留在详情页并向用户显示失败原因，按钮恢复可点；服务端答复任务不存在（HTTP 404 且响应带 `code: "task_not_found"`）时，SHALL 当作已经删除，同样回到上一页。

删除成功之后，客户端 SHALL 在后台同步系统日历并重新安排任务通知（见 `calendar/sync`、`notification/task-reminder`），SHALL NOT 让用户等待这一步；这一步失败 SHALL NOT 影响删除结果，也 SHALL NOT 提示删除失败。

#### Scenario: 向左滑过 40% 松手即删除

- **WHEN** 用户在日历页把一条未完成的日级任务卡片向左拖过卡片宽度的一半后松手
- **THEN** 卡片 SHALL 立即消失，服务端该任务 SHALL 被删除，当天摘要 SHALL 少一项，SHALL NOT 弹出确认

#### Scenario: 滑动距离不够时弹回

- **WHEN** 用户把任务卡片向左拖了卡片宽度的 20% 就松手
- **THEN** 卡片 SHALL 弹回原位，任务 SHALL 保持不变，客户端 SHALL NOT 发出删除请求

#### Scenario: 已完成和已取消的任务也能滑动删除

- **WHEN** 用户把一条已完成的任务卡片和一条已取消的任务卡片先后向左拖过 40% 松手
- **THEN** 两条任务 SHALL 都被删除

#### Scenario: 删除失败时卡片回到原位

- **WHEN** 用户滑动删除一条任务时手机没有网络，请求失败
- **THEN** 卡片 SHALL 回到列表里原来的位置，客户端 SHALL 提示网络连接失败，任务 SHALL 保持不变

#### Scenario: 任务其实已经不存在

- **WHEN** 用户滑动删除一条任务，服务端答复任务不存在（HTTP 404，带 `code: "task_not_found"`，例如刚被助手删掉）
- **THEN** 卡片 SHALL 保持消失，客户端 SHALL NOT 提示错误

#### Scenario: 接口不存在的 404 不算删除成功

- **WHEN** 用户滑动删除一条任务，服务端返回 HTTP 404 但响应里没有 `code: "task_not_found"`（例如服务端还没有升级到支持删除接口的版本）
- **THEN** 卡片 SHALL 回到原来的位置，客户端 SHALL 提示失败，任务 SHALL 保持不变

#### Scenario: 删除请求进行中再次删除

- **WHEN** 同一条任务的删除请求还没有收到服务端响应，用户又触发了一次删除
- **THEN** 第二次 SHALL 被忽略，客户端 SHALL NOT 发出第二个请求

#### Scenario: 当天最后一条被删除

- **WHEN** 某天只有一条日级任务，用户把它滑动删除
- **THEN** 该日的列表 SHALL 显示为空状态，月历上该日的圆点 SHALL 消失

#### Scenario: 在详情页点击删除

- **WHEN** 用户从日历页点进一条日级任务的详情页，点击右上角的删除按钮
- **THEN** 按钮 SHALL 立即不可再点，成功后详情页 SHALL 回到日历页，该任务 SHALL 已不在日历页列表里，也 SHALL NOT 弹出确认

#### Scenario: 在详情页删除失败

- **WHEN** 用户在详情页点击删除时手机没有网络，请求失败
- **THEN** 详情页 SHALL 保持打开并显示网络连接失败的提示，删除按钮 SHALL 恢复可点，任务 SHALL 保持不变

#### Scenario: 高层级任务的详情页没有删除按钮

- **WHEN** 用户打开一条月任务的详情页
- **THEN** 详情页 SHALL NOT 显示删除按钮

#### Scenario: 删除后同步失败不影响结果

- **WHEN** 用户删除了一条任务，随后的系统日历同步因为没有日历权限而失败
- **THEN** 任务 SHALL 保持已删除，客户端 SHALL NOT 提示删除失败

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

### Requirement: 任务详情页的备注链接

任务详情页显示备注时，备注里以 `https://` 开头的地址 SHALL 显示为可以点击的链接，点击后 SHALL 用系统浏览器打开；打不开时 SHALL 提示打不开，SHALL NOT 让 App 卡住。备注里其他文字 SHALL 原样显示；以 `http://` 开头或其他形式的地址 SHALL 按普通文字显示，SHALL NOT 可以点击。

#### Scenario: 点开方案里的参考链接

- **WHEN** 用户打开一条按《表达力 12 周》生成的任务的详情页，备注里有 `https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen`
- **THEN** 这个地址 SHALL 显示为链接，点击后 SHALL 在系统浏览器里打开这个地址

#### Scenario: http 地址不可点

- **WHEN** 一条任务的备注里有 `http://example.com`
- **THEN** 这个地址 SHALL 按普通文字显示，点击 SHALL 没有反应

### Requirement: 日历页取不到任务时说明原因
手机日历页 SHALL 区分「还在取」「没取到」和「这天真的没有安排」。选中的那天还没取回来时 SHALL 显示正在加载；没取到时 SHALL 写出原因（沿用统一的错误提示）和「重试」，SHALL NOT 显示「暂无安排」；点「重试」SHALL 重新取这天的任务和这个月的圆点。只有服务端答复这天没有任务时，才 SHALL 显示「暂无安排」。以前取到过这天的，再取失败时原来的任务 SHALL 留着，原因写在列表上面；从后台切回来、回复结束后自动重取失败的，SHALL NOT 提示。圆点没取到 SHALL NOT 影响任务列表照常显示。勾选、删除还没办完时取回来的旧内容 SHALL NOT 把它们盖回去；没勾上、没删成的 SHALL 回到服务端的样子。

#### Scenario: 没网时打开日历
- **WHEN** 手机没有网，用户切到日历页，今天的任务以前没取过
- **THEN** SHALL 写「网络连接失败，请检查网络后重试」和「重试」，SHALL NOT 出现「暂无安排」

#### Scenario: 连上以后重试
- **WHEN** 上面的情形里用户连上网，点「重试」
- **THEN** SHALL 显示今天的任务，圆点 SHALL 出现，原因 SHALL 消失

#### Scenario: 真的没有安排
- **WHEN** 有网，这天一条任务也没有
- **THEN** SHALL 显示「暂无安排」

#### Scenario: 点另一天时断了网
- **WHEN** 用户看着今天的任务，断网后点了明天，明天的任务没取过
- **THEN** 明天 SHALL 写出原因和「重试」；再点回今天，今天的任务 SHALL 还在

### Requirement: 手机上的日期和时间跟着界面语言写
手机日历页的月份和星期 SHALL 用界面语言：中文写「2026年12月」「周一」，英文写「December 2026」「Mon」；星期那一行在窄屏、系统字号调大时 SHALL 仍是完整的一行。任务的开始和结束时间在日历页、任务详情页 SHALL 写到分（`09:00 - 10:00`），SHALL NOT 带秒。任务详情页的来源链路 SHALL 列出「任务详情与祖先链路」给的祖先，从大到小排，最后是这条任务。

#### Scenario: 中文界面
- **WHEN** 界面是中文，用户打开日历页看 2026 年 12 月
- **THEN** 月历上方 SHALL 写「2026年12月」，星期 SHALL 是「周日」到「周六」

#### Scenario: 有时间的任务
- **WHEN** 一条任务是 9 点到 10 点
- **THEN** 日历的卡片和任务详情 SHALL 写「09:00 - 10:00」

#### Scenario: 有上级目标的任务
- **WHEN** 一条日级任务从某个周目标拆出来，这个周目标算在月目标里、月目标算在年目标里，用户打开任务详情
- **THEN** 来源链路 SHALL 依次是年目标、月目标、周目标、这条任务
