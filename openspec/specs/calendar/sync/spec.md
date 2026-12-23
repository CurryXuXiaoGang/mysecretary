## Purpose

在用户打开 App 或每次 AI 对话结束后，自动将今天起 30 天内有具体时间的日级别任务写入手机系统日历，使用户无需手动操作即可在系统日历、小组件等原生入口看到自己的 AI 排期。

## Requirements

### Requirement: 同步触发时机

除测试模式外（见 `user/test-account-mode`），客户端 SHALL 在以下四个时机自动触发日历同步：(1) 聊天页面打开时；(2) 每条 AI 对话完成（收到 `done` 流事件）后，无论这条消息是在聊天页，还是在日历页、任务详情页的聊天框里发出的；(3) 日历页面初始化时；(4) 用户在日历页或任务详情页成功删除一条日级任务之后。同步操作 SHALL 在后台静默执行，不阻塞界面交互。测试模式下，这四个时机 SHALL NOT 触发同步，系统日历 SHALL 保持原样。

#### Scenario: AI 对话完成后自动同步

- **WHEN** 用户向 AI 发送一条消息并收到完整回复（`type: 'done'` 流事件）
- **THEN** 客户端 SHALL 在回复渲染完成后自动调用日历同步流程，不需要用户额外操作

#### Scenario: App 打开时触发同步

- **WHEN** 用户打开 App 并进入聊天页面
- **THEN** 客户端 SHALL 在加载历史消息完成后触发一次日历同步

#### Scenario: 日历页聊天框里的对话完成后同步

- **WHEN** 用户在日历页的聊天框里让助手新建了一条带时间的任务，回复完成
- **THEN** 客户端 SHALL 自动触发日历同步，新任务 SHALL 出现在系统日历里

#### Scenario: 页面上删除任务后自动同步

- **WHEN** 用户在日历页滑动删除了一条已经同步到系统日历的任务，服务端确认删除成功
- **THEN** 客户端 SHALL 自动触发日历同步，该任务对应的系统日历事件 SHALL 消失，不需要用户额外操作

#### Scenario: 删除失败时不触发同步

- **WHEN** 用户在详情页点击删除，请求因没有网络而失败
- **THEN** 客户端 SHALL NOT 因这次失败的删除触发日历同步

#### Scenario: 测试模式下不同步

- **WHEN** 用户在测试模式下打开聊天页、完成一轮对话、初始化日历页，或删除了一条日级任务
- **THEN** 客户端 SHALL NOT 触发日历同步，系统日历里的事件 SHALL 与进入测试模式前一致

### Requirement: 同步范围与任务资格条件

同步范围 SHALL 为从"今天"（设备本地时间）起的 30 天内，服务端通过 `GET /tasks/upcoming` 返回符合条件的任务。参与同步的任务 MUST 满足全部以下条件：(1) level=4（日级别）；(2) `start_time` 和 `end_time` 均不为 null；(3) `status != 3`（未取消）；(4) `period_start` 在今天到今天 +30 天的日期范围内。

#### Scenario: 无时间的任务不写入系统日历

- **WHEN** 一条 level=4 任务只有标题和日期，`start_time` 为 null
- **THEN** 该任务 SHALL NOT 出现在系统日历的写入事件中

#### Scenario: 已取消任务不写入系统日历

- **WHEN** 一条 level=4 任务的 `status` 为 3（已取消）
- **THEN** 服务端 SHALL 不将其返回给客户端，该任务 SHALL NOT 写入系统日历

### Requirement: 幂等性——删旧写新

每次同步 SHALL 以"删旧写新"方式保证幂等性：先删除系统日历中由本 App 在同步时间窗口内写入的所有旧事件，再插入当前全量任务事件；App 写入的事件通过事件描述中的标记 `[mysecretary:<taskId>]` 识别。

#### Scenario: 重复同步不产生重复日历事件

- **WHEN** 同一组任务被同步两次
- **THEN** 系统日历中该时间窗口内 SHALL 仅存在一份任务事件，不出现重复条目

#### Scenario: 任务删除后同步清理日历

- **WHEN** 一条已同步到日历的任务被 AI 删除，随后触发一次同步
- **THEN** 该任务对应的日历事件 SHALL 从系统日历中消失

### Requirement: iOS 日历写入机制

在 iOS 上，客户端 SHALL 通过 EventKit 框架（EKEventStore）操作系统日历：自动查找或创建名为"我的秘书"的 EKCalendar；若用户未授权日历访问，SHALL 弹出系统权限请求弹窗；事件 SHALL 写入该专属日历，描述字段格式为 `<任务描述>\n[mysecretary:<taskId>]`。

#### Scenario: 首次使用自动创建专属日历

- **WHEN** iOS 设备上从未同步过，系统日历中不存在名为"我的秘书"的日历
- **THEN** 同步流程 SHALL 自动创建该日历并将事件写入其中

#### Scenario: iOS 权限被拒绝时同步终止

- **WHEN** 用户在 iOS 上拒绝日历访问权限
- **THEN** 客户端 SHALL 收到 `PERMISSION_DENIED` 错误，同步 SHALL 返回失败，不写入任何事件

### Requirement: Android 日历写入机制

在 Android 上，客户端 SHALL 通过 CalendarContract ContentProvider 操作系统日历；若未持有 `READ_CALENDAR` 和 `WRITE_CALENDAR` 权限，SHALL 在首次同步时动态申请；删除旧事件时 SHALL 按 `DESCRIPTION LIKE '%[mysecretary:%'` 且 `DTSTART` 在窗口范围内的条件精确匹配，仅删除本 App 写入的记录。授权通过后继续执行的同步 MUST 使用与申请权限之前同一次同步的时间窗口，SHALL NOT 清理窗口之外的事件。

#### Scenario: Android 权限申请后继续同步

- **WHEN** Android 用户首次触发同步，系统弹出权限请求并用户授权
- **THEN** 授权完成后 SHALL 自动继续执行挂起的同步操作，将事件写入系统日历

#### Scenario: 授权后继续的同步只清理窗口内的旧事件

- **WHEN** 日历里有本 App 写入的、日期在同步窗口之外的旧事件，用户首次同步时授权了日历权限
- **THEN** 授权后继续的同步 SHALL 只删除窗口内的旧事件，窗口之外的事件 SHALL 保持不变

#### Scenario: 权限被拒绝

- **WHEN** 用户在权限弹窗里拒绝了日历权限
- **THEN** 同步 SHALL 以 `PERMISSION_DENIED` 失败，不删除也不写入任何事件

### Requirement: 确认回调端点

客户端在同步成功后 SHALL 向 `POST /calendar-sync/ack` 上报本次同步结果，请求体包含：`syncDate`（当天日期，YYYY-MM-DD）、`taskCount`（本次同步的含时间任务数）、`status`（1=成功）；服务端 SHALL 将每条确认记录插入 `calendar_sync_acks` 表，用于运营核查；若同步失败（权限被拒等），客户端 SHALL NOT 发送确认回调。

#### Scenario: 同步成功后服务端记录 ack

- **WHEN** 客户端成功将 5 条任务写入系统日历
- **THEN** `POST /calendar-sync/ack` SHALL 返回 `{ "success": true }`，`calendar_sync_acks` 表中 SHALL 新增一条 status=1、taskCount=5 的记录

#### Scenario: 同步失败不发送 ack

- **WHEN** 权限被拒绝导致同步失败
- **THEN** 客户端 SHALL NOT 调用 `/calendar-sync/ack`，`calendar_sync_acks` 表中 SHALL NOT 新增记录
