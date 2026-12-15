## Purpose

为用户提供年/月/周/日四级任务体系：用户通过 AI 聊天创建和管理任务，客户端通过只读 REST 接口查询层级结构、日历打点和任务详情。每条任务属于且仅属于一个用户，聊天是唯一写入路径。

## Requirements

### Requirement: 四级任务层级模型

系统 SHALL 以 1=年、2=月、3=周、4=日 四个层级存储任务，每条任务通过 `parent_id` 外键可选挂载到上一级父任务；日级别任务 SHALL 额外存储 `start_time`、`end_time`（HH:MM 格式）和 `estimated_duration_min` 字段，非日级别任务这三个字段值为 null。

#### Scenario: 日级别任务含时间字段

- **WHEN** 一条 level=4 的任务被创建，同时传入 start_time 和 end_time
- **THEN** 系统 SHALL 将其持久化，`period_start` 与 `period_end` SHALL 相同，均为当天日期

#### Scenario: 高层级任务不含时间字段

- **WHEN** 一条 level=1/2/3 的任务被创建
- **THEN** 系统 SHALL 允许 `start_time`、`end_time`、`estimated_duration_min` 均为 null，`period_start` 与 `period_end` 表示该任务覆盖的起止日期

### Requirement: 聊天是唯一写入路径

系统 SHALL 只通过 AI 聊天工具（`create_task`、`decompose_task`、`update_task`、`delete_task`）创建和修改任务；`GET /tasks/**` REST 接口 SHALL 不提供任何 POST、PUT、PATCH、DELETE 端点，客户端无法绕过 AI 直接写入任务。

#### Scenario: REST 接口拒绝写操作

- **WHEN** 客户端向 `/tasks` 或 `/tasks/:id` 发送 POST/PUT/PATCH/DELETE 请求
- **THEN** 系统 SHALL 返回 HTTP 404 或 405，不创建也不修改任何任务

#### Scenario: AI 创建任务

- **WHEN** 用户通过聊天要求创建一条日级别任务
- **THEN** AI SHALL 调用 `create_task` 工具，系统 SHALL 以 `source=1` 保存该任务并返回新任务的 ID 和标题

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
