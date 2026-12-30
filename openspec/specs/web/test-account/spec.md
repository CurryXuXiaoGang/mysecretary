# web/test-account Specification

## Purpose

规定名单内用户在网页上怎样切到测试账户、切回和清空，以及测试模式下界面有什么不同。服务端规则见 `auth/test-account` 和 `user/test-account-reset`。

## Requirements

### Requirement: 切换和切回
资料里 `canUseTestAccount` 为真时设置页 SHALL 显示「切换到测试账户」。切换成功后 SHALL 记下测试模式并回主页，此后发给秘书的请求带测试账户头；失败 SHALL 保持原账户并提示。切回 SHALL 不需要联网换令牌。关闭浏览器再打开 SHALL 仍在测试模式。

#### Scenario: 切换
- **WHEN** 名单内用户点切换
- **THEN** 主页 SHALL 显示测试账户的聊天和日历

#### Scenario: 切回
- **WHEN** 点「切回我的账户」
- **THEN** SHALL 看到自己的数据，不需要输入密码

#### Scenario: 切换失败
- **WHEN** 切换请求失败
- **THEN** 仍是原账户并提示

### Requirement: 测试模式的界面
测试模式下每个登录后的页面顶部 SHALL 有横条，写明是测试账户、每天 04:00 清空，并带「切回我的账户」。设置页 SHALL 显示「切回我的账户」和「清空测试数据」，SHALL NOT 显示退出和注销。

#### Scenario: 任务详情页
- **WHEN** 测试模式下打开任务详情
- **THEN** 顶部 SHALL 有横条

### Requirement: 账户之间不串数据
切换、切回、清空（含聊天里说清理数据）之后，聊天、日历、点数、未发送的草稿 SHALL 按当前账户重新加载，SHALL NOT 显示上一个账户或清空前的内容。同一浏览器的其他标签页 SHALL 跟着换到当前账户。主动问候的当天记录 SHALL 按账户分开。请求等续期的时候换了账户，SHALL NOT 发到切换后的账户。

#### Scenario: 另一个标签页
- **WHEN** 开着两个标签页，在一个里切到测试账户
- **THEN** 另一个 SHALL 也显示测试账户和横条

#### Scenario: 聊天里清空
- **WHEN** 测试账户里说「清理数据」且秘书执行了清空
- **THEN** 聊天和日历 SHALL 显示清空后的样子

#### Scenario: 消息还没发出去就切回
- **WHEN** 用户在测试账户发消息时登录已过期，网页还在续期，用户点了「切回我的账户」
- **THEN** 这条消息 SHALL NOT 发进自己的账户

### Requirement: 测试会话失效时退回自己的账户
测试模式下请求返回 403 且响应体带 `code: "test_account_forbidden"` 时，网页 SHALL 回到自己的账户，SHALL NOT 跳登录页；其他 403 SHALL NOT 改变当前账户。

#### Scenario: 自动退回
- **WHEN** 用户被移出名单后在测试模式操作
- **THEN** SHALL 显示自己账户的主页

#### Scenario: 打开没安装的插件
- **WHEN** 测试模式下打开一个没安装的插件自己的页面
- **THEN** SHALL 转到这个插件的详情页，顶部横条 SHALL 还在

### Requirement: 清空测试数据
「清空测试数据」SHALL 先确认再执行，成功后刷新，失败提示。

#### Scenario: 取消
- **WHEN** 在确认框点取消
- **THEN** SHALL NOT 发任何请求
