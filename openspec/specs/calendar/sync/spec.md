## Purpose

在用户打开 App 或每次 AI 对话结束后，自动将今天起 30 天内有具体时间的日级别任务写入手机系统日历，使用户无需手动操作即可在系统日历、小组件等原生入口看到自己的 AI 排期。

## Requirements

### Requirement: 同步触发时机

除测试模式外（见 `user/test-account-mode`），客户端 SHALL 在以下五个时机自动触发日历同步：(1) 聊天页面打开时；(2) 每条 AI 对话完成（收到 `done` 流事件）后，无论这条消息是在聊天页，还是在日历页、任务详情页的聊天框里发出的；(3) 日历页面初始化时；(4) 用户在日历页或任务详情页成功删除一条日级任务之后；(5) App 到过后台再切回前台、而且已经登录时。第 (5) 个时机 SHALL 只在用户已经给过日历权限时写，没给过的 SHALL NOT 写，也 SHALL NOT 弹出权限请求；iPhone 不管是怎么装的（包括从 Xcode 直接运行装的），给过权限的都 SHALL 写。同步操作 SHALL 在后台静默执行，不阻塞界面交互。测试模式下，这五个时机 SHALL NOT 触发同步，系统日历 SHALL 保持原样。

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

#### Scenario: 在电脑上加了任务，再打开手机

- **WHEN** 手机 App 在后台，用户在网页上让秘书加了一条明天 15:00 的任务，再把手机 App 切回前台
- **THEN** 这条任务 SHALL 写进手机的系统日历，用户 SHALL NOT 需要切换标签或者说一句话

#### Scenario: 没给日历权限的切回来

- **WHEN** 用户以前拒绝了日历权限，把 App 从后台切回来
- **THEN** SHALL NOT 弹出日历权限请求，系统日历 SHALL 保持原样

#### Scenario: 测试模式下不同步

- **WHEN** 用户在测试模式下打开聊天页、完成一轮对话、初始化日历页、删除了一条日级任务，或把 App 从后台切回来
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

每次同步 SHALL 先读出系统日历里本 App 在同步时间窗口内写入的事件（按事件描述里的标记 `[mysecretary:<taskId>]` 识别），和要写的逐项比对标题、起止时间、描述和时区。完全一致时 SHALL NOT 改动系统日历；有任何不一致（多、少、改过）时 SHALL 删掉这些旧事件、写入当前全量任务事件。比对 SHALL 以系统日历里实际有的为准，SHALL NOT 依赖本机另存的记录。

#### Scenario: 重复同步不产生重复日历事件
- **WHEN** 同一组任务被同步两次
- **THEN** 系统日历中该时间窗口内 SHALL 仅存在一份任务事件，第二次 SHALL NOT 删除或写入任何事件

#### Scenario: 任务删除后同步清理日历
- **WHEN** 一条已同步到日历的任务被 AI 删除，随后触发一次同步
- **THEN** 该任务对应的日历事件 SHALL 从系统日历中消失

#### Scenario: 改了一条
- **WHEN** 一条任务改了标题或时间，随后触发同步
- **THEN** 系统日历 SHALL 是改后的内容，仍然每条任务一份

#### Scenario: 专属日历被删掉了
- **WHEN** 用户在系统日历里删掉了本 App 写的日程或整个专属日历，任务没变，随后触发同步
- **THEN** 事件 SHALL 重新写回

#### Scenario: 换账号
- **WHEN** 同一台手机换另一个账号登录后同步
- **THEN** 窗口内带标记的事件 SHALL 只有新账号的任务

### Requirement: iOS 日历写入机制

在 iOS 上，客户端 SHALL 通过 EventKit 框架（EKEventStore）操作系统日历：自动查找或创建名为"我的秘书"的 EKCalendar；事件 SHALL 写入该专属日历，描述字段格式为 `<任务描述>\n[mysecretary:<taskId>]`；删除旧事件时 SHALL 只匹配该专属日历里描述带 `[mysecretary:` 标记的事件，SHALL NOT 触碰其他日历和其他事件。

日历授权：同步需要读取并删除本 App 此前写入的事件，所以 iOS 上 SHALL 申请完整访问权限，而不是「仅添加」权限。用户尚未决定时，同步 SHALL 弹出系统权限请求；iOS 17 及以上申请完整访问，iOS 16 及以下申请日历访问。当前授权只是「仅添加」时，同步 SHALL 再申请一次完整访问；用户仍不给完整访问的，同步 SHALL 按拒绝处理，SHALL NOT 在只能写入、不能删除的状态下继续写入，否则每次同步都会留下重复事件。

专属日历：创建时 SHALL 依次尝试当前默认日历所在的账户、设备本地账户，以第一个创建成功的为准。都创建失败时，同步 SHALL 以失败结束且不写入任何事件，SHALL NOT 返回成功。单条事件写入失败的，SHALL NOT 计入本次写入的事件数。

#### Scenario: 首次使用自动创建专属日历

- **WHEN** iOS 设备上从未同步过，系统日历中不存在名为"我的秘书"的日历，用户已授予完整访问
- **THEN** 同步流程 SHALL 自动创建该日历并将事件写入其中

#### Scenario: iOS 17 首次同步弹出完整访问请求

- **WHEN** iOS 17 及以上设备上用户尚未决定日历授权，首次触发同步
- **THEN** SHALL 弹出日历权限请求；用户允许完整访问后，同步 SHALL 继续并把事件写入专属日历

#### Scenario: iOS 权限被拒绝时同步终止

- **WHEN** 用户在 iOS 上拒绝日历访问权限
- **THEN** 客户端 SHALL 收到 `PERMISSION_DENIED` 错误，同步 SHALL 返回失败，不写入任何事件

#### Scenario: 授权只是仅添加时不写入

- **WHEN** iOS 17 及以上设备上当前授权是「仅添加」，同步时再次申请完整访问，用户仍然拒绝
- **THEN** 同步 SHALL 以 `PERMISSION_DENIED` 失败，SHALL NOT 写入任何事件

#### Scenario: 连续同步两次不产生重复事件

- **WHEN** iOS 上同一组任务被连续同步两次
- **THEN** 专属日历里该时间窗口内 SHALL 只有一份任务事件

#### Scenario: 没有可用的日历账户

- **WHEN** iOS 设备上默认日历账户和本地账户都创建不出专属日历（例如设备上没有可写的日历账户）
- **THEN** 同步 SHALL 以失败结束，SHALL NOT 写入任何事件，SHALL NOT 返回成功

### Requirement: Android 日历写入机制

在 Android 上，客户端 SHALL 通过 CalendarContract ContentProvider 操作系统日历；`READ_CALENDAR` 和 `WRITE_CALENDAR` 有任何一项没给时，SHALL 在首次同步时两项一起动态申请（从后台切回来的那一次除外，见「同步触发时机」）；引导页申请日历权限时 SHALL 同样两项一起申请，因为同步要先读出本 App 写过的旧事件；删除旧事件时 SHALL 按 `DESCRIPTION LIKE '%[mysecretary:%'` 且 `DTSTART` 在窗口范围内的条件精确匹配，仅删除本 App 写入的记录。授权通过后继续执行的同步 MUST 使用与申请权限之前同一次同步的时间窗口，SHALL NOT 清理窗口之外的事件。

#### Scenario: Android 权限申请后继续同步

- **WHEN** Android 用户首次触发同步，系统弹出权限请求并用户授权
- **THEN** 授权完成后 SHALL 自动继续执行挂起的同步操作，将事件写入系统日历

#### Scenario: 在引导页给了日历权限

- **WHEN** Android 用户在引导页点「允许」给了日历权限，然后让秘书加了一条明天 10:00 的任务
- **THEN** 这条任务 SHALL 写进系统日历，SHALL NOT 因为只给了写、没给读而失败

#### Scenario: 以前的版本只给过写的权限

- **WHEN** 用户在旧版的引导页给过日历权限（旧版只申请了写），装上新版后打开聊天页
- **THEN** App SHALL 把读的权限补上并写进系统日历，SHALL NOT 要求用户重新操作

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

### Requirement: 引导页的日历授权在 iOS 上申请完整访问

在 iOS 上，引导页权限步骤里的日历授权入口 SHALL 申请完整访问权限，与同步所需的权限一致，SHALL NOT 申请「仅添加」权限。用户拒绝或跳过时，引导 SHALL 照常完成，同步 SHALL 在之后触发时再次按需申请授权。

#### Scenario: 引导页授权后同步不再弹窗

- **WHEN** iOS 新用户在引导页点击「授权日历权限」并允许完整访问，随后触发第一次同步
- **THEN** 同步 SHALL 直接写入事件，SHALL NOT 再弹出日历权限请求

#### Scenario: 引导页跳过日历授权

- **WHEN** iOS 新用户在引导页没有授权日历就完成了引导，之后触发第一次同步
- **THEN** 同步 SHALL 弹出日历权限请求，不因为引导页跳过而直接失败

### Requirement: 同步不卡界面

读写系统日历 SHALL 在界面线程以外进行；权限申请 SHALL 仍在界面线程。多次同步挨得很近时 SHALL 一个做完再做下一个，结束后系统日历 SHALL 是最后一次的内容，每条任务一份。用户自己的日程（不带标记的）SHALL NOT 被改动。日历页 SHALL 先取回并显示这一页的内容，再开始同步。

#### Scenario: 打开日历页就滑动
- **WHEN** 有 150 条要同步的日程，用户打开日历页
- **THEN** 页面 SHALL 在同步进行时照常滑动

#### Scenario: 两次同步挨得很近
- **WHEN** 聊天回复完成和页面删除几乎同时触发同步
- **THEN** 系统日历里 SHALL 没有重复、没有缺少，用户自己的日程 SHALL 原样
