## MODIFIED Requirements

### Requirement: 测试模式下不写系统日历、不安排本地通知，也不动已有的

测试模式下，客户端 SHALL NOT 触发日历同步（`calendar/sync` 的每个时机，包括从后台切回来），SHALL NOT 调度本地通知（`notification/task-reminder` 的每个时机，以及 `notification/plugin-reminder` 取回插件列表之后的安排），也 SHALL NOT 在「任务提醒」开关被改动时重排通知（该开关在测试模式下不可达）。切换到测试账户和切回我的账户这两个动作本身 SHALL NOT 清除已安排的通知，也 SHALL NOT 重写系统日历。作者此前安排好的通知（包括插件提醒）SHALL 在测试期间照常到点弹出，系统日历里的事件 SHALL 原样保留。

#### Scenario: 测试账户里新建带时间的任务

- **WHEN** 用户在测试模式下让助手新建一条今天稍后开始的带时间任务，回复完成
- **THEN** 系统日历 SHALL NOT 新增事件，手机 SHALL NOT 为这条任务安排通知

#### Scenario: 切换前已安排的通知照常响

- **WHEN** 用户切换前已有一条今天 15:00 的任务通知待发，14:00 切到测试账户，15:00 到了
- **THEN** 这条通知 SHALL 照常弹出

#### Scenario: 切换动作不动通知和日历

- **WHEN** 用户切到测试账户，再切回
- **THEN** 这期间 SHALL NOT 清除过通知、SHALL NOT 重写过系统日历；系统日历和待发通知 SHALL 与切换前一致

#### Scenario: 测试账户里的插件提醒

- **WHEN** 用户的账户有一个每天 21:00 提醒的体重插件；切到测试账户后，在那里新建了一个每天 20:00 提醒的插件
- **THEN** 手机 SHALL NOT 在 20:00 响，21:00 用户自己的体重插件 SHALL 照常响，新建时设提醒的那一步和那个插件的详情页 SHALL 写明测试账户不发通知，SHALL NOT 申请通知权限
