## Purpose

定义客户端的测试模式：名单内的用户怎样一键切到测试账户、切回我的账户，测试模式下界面和手机本地行为有什么不同。核心约定是测试模式下不写系统日历、不排本地通知，作者真实的日历和提醒永远不受影响。服务端规则见 `auth/test-account` 和 `user/test-account-reset`。

## Requirements

### Requirement: 「我的」页只对名单内的用户显示切换入口

「我的」页的「账户」分组 SHALL 在 `GET /users/me` 返回 `canUseTestAccount` 为真、且当前不在测试模式时，显示一行「切换到测试账户」。其他情况 SHALL NOT 显示这一行。点击后客户端 SHALL 调用 `POST /test-account/switch`。

#### Scenario: 名单内的用户看到入口

- **WHEN** `canUseTestAccount` 为真的用户打开「我的」页
- **THEN** 「账户」分组里 SHALL 有「切换到测试账户」

#### Scenario: 名单外的用户看不到入口

- **WHEN** `canUseTestAccount` 为假、`isTestAccount` 也为假的用户打开「我的」页
- **THEN** 页面上 SHALL NOT 出现任何与测试账户有关的行

#### Scenario: 测试模式里不再显示切换入口

- **WHEN** 用户已经在测试账户里，打开「我的」页
- **THEN** SHALL NOT 显示「切换到测试账户」

### Requirement: 测试模式下每个页面顶部有常驻横条

测试模式下，客户端 SHALL 在登录后的每个页面顶部（包括标签页之外的二级页，如充值页、任务详情页、插件页）显示一条常驻横条：写明这是测试账户、数据每天 04:00 自动清空，右侧有「切回我的账户」。横条 SHALL NOT 遮挡页面内容，SHALL 避开手机状态栏。不在测试模式时 SHALL NOT 显示横条。

#### Scenario: 标签页上的横条

- **WHEN** 用户在测试模式下切到日历标签页
- **THEN** 页面顶部 SHALL 有横条，右侧有「切回我的账户」

#### Scenario: 二级页上的横条

- **WHEN** 用户在测试模式下打开充值页
- **THEN** 页面顶部 SHALL 同样有横条

#### Scenario: 横条上切回

- **WHEN** 用户点击横条上的「切回我的账户」
- **THEN** 效果 SHALL 与「我的」页的「切回我的账户」相同

### Requirement: 测试模式下「我的」页的变化
测试模式下「账户」分组 SHALL 显示「切回我的账户」和「清空测试数据」，SHALL NOT 显示「退出登录」「注销账户」。「清空测试数据」SHALL 先确认再调用 `POST /test-account/reset`。「系统日历权限」和「任务提醒」两行 SHALL 换成一行不可点击的说明「测试账户不写系统日历、不发通知」。其余行和普通账户一致。

#### Scenario: 账户分组
- **WHEN** 测试模式下打开「我的」页
- **THEN** SHALL 只有切回和清空，没有退出和注销

#### Scenario: 日历权限和任务提醒两行不显示
- **WHEN** 测试模式下打开「我的」页
- **THEN** SHALL 显示说明行代替这两行

#### Scenario: 用按钮清空
- **WHEN** 确认清空
- **THEN** 聊天、日历、点数、插件 SHALL 显示清空后的样子

#### Scenario: 取消清空
- **WHEN** 在确认框取消
- **THEN** SHALL NOT 发请求

### Requirement: 切换和清空之后，用户相关的界面状态整体重置

切换到测试账户、切回我的账户、以及清空成功之后（含聊天里 `reset_test_account` 工具成功的 `tool_result` 事件之后），客户端 SHALL 把聊天记录、日历、点数余额、插件列表和插件页按当前账户重新加载，SHALL NOT 出现上一个账户的数据，也 SHALL NOT 出现清空前的数据。

#### Scenario: 切换后看不到上一个账户的聊天

- **WHEN** 用户在我的账户里聊过天，切换到测试账户
- **THEN** 聊天页 SHALL 只显示测试账户的聊天记录

#### Scenario: 聊天里清空之后刷新

- **WHEN** 测试账户的助手成功调用 `reset_test_account`
- **THEN** 客户端 SHALL 重新加载点数、日历和插件列表，点数 SHALL 显示初始值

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

### Requirement: 点开属于我的任务的通知，在测试账户里不会出错

测试模式下，用户点击一条切换前就已安排的、属于我的任务的通知时，测试账户查不到这条任务，客户端 SHALL 显示任务不存在的提示，SHALL NOT 崩溃，SHALL NOT 自动切回我的账户。

#### Scenario: 点开我的任务的通知

- **WHEN** 用户在测试模式下点击一条属于我的账户的任务通知
- **THEN** 客户端 SHALL 显示任务不存在的提示，当前账户 SHALL 仍是测试账户

### Requirement: 测试账户里的其余功能与普通账户一致

聊天、插件、充值、反馈、语言、关于等其余功能在测试账户里 SHALL 与普通账户走同样的真实流程，SHALL NOT 被模拟或拦截。充值产生真实订单，反馈会像普通反馈一样同步成 Issue。

#### Scenario: 在测试账户里充值

- **WHEN** 用户在测试模式下完成一次真实的支付宝充值
- **THEN** 系统 SHALL 按普通订单入账并保留订单记录，清空时订单 SHALL 保留，点数 SHALL 回到初始值

### Requirement: 用请求头记号进出测试模式
切换成功后，客户端 SHALL 在本机记下「测试模式」，此后每个发给秘书的请求（含发送聊天消息）带 `X-Test-Account: 1`；发给登录服务的请求 SHALL NOT 带。令牌 SHALL 保持不变。切回时 SHALL 清掉记号，不需要联网，随后重新加载本人资料。切换请求失败时 SHALL 不记记号并提示切换失败。退出登录或换账号登录时 SHALL 清掉记号。

#### Scenario: 切换
- **WHEN** 名单内用户点「切换到测试账户」且服务端成功
- **THEN** 界面 SHALL 进入测试模式并显示测试账户的数据

#### Scenario: 切回
- **WHEN** 点「切回我的账户」
- **THEN** SHALL 显示本人数据，不需要重新登录

#### Scenario: 切换失败
- **WHEN** 切换请求失败
- **THEN** SHALL 仍在本人账户并提示

#### Scenario: 重启后仍在测试模式
- **WHEN** 测试模式下重开 App
- **THEN** SHALL 仍在测试模式，横条仍显示

#### Scenario: 在测试账户里聊天
- **WHEN** 用户在手机上切到测试账户，对秘书说「明天三点开会」
- **THEN** 消息和任务 SHALL 都在测试账户里，本人账户的聊天、任务和点数 SHALL NOT 有任何变化

#### Scenario: 消息还没发出去就换了账户
- **WHEN** 用户发消息时令牌已过期，App 还在续期，用户这时切换了账户
- **THEN** 这条消息 SHALL NOT 发到切换后的账户

### Requirement: 测试账户被拒绝时退回本人账户
测试模式下请求返回 403 且响应体带 `code: "test_account_forbidden"`（已不在名单里）时，客户端 SHALL 清掉测试记号、回到本人账户，SHALL NOT 到登录页；其他 403（例如插件没安装）SHALL NOT 改变当前账户。令牌本身续期被拒时按普通的会话失效处理并清掉记号。

#### Scenario: 被移出名单
- **WHEN** 测试模式下用户已不在名单里，发起请求得到带这个代码的 403
- **THEN** 客户端 SHALL 回到本人账户

#### Scenario: 登录过期
- **WHEN** 测试模式下续期被拒
- **THEN** 客户端 SHALL 到登录页，重新登录后在本人账户

#### Scenario: 插件在别处卸载了
- **WHEN** 测试模式下打开一个已经在网页上卸载的插件，请求得到 403
- **THEN** 客户端 SHALL 显示要先安装的提示，SHALL 仍在测试账户

#### Scenario: 聊天时才发现不在名单里
- **WHEN** 用户被移出名单后，在测试模式下发一条聊天消息
- **THEN** 客户端 SHALL 回到本人账户，这条消息 SHALL NOT 写进任何账户
