## MODIFIED Requirements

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
