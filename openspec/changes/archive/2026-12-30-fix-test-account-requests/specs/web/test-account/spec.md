## MODIFIED Requirements

### Requirement: 测试会话失效时退回自己的账户
测试模式下请求返回 403 且响应体带 `code: "test_account_forbidden"` 时，网页 SHALL 回到自己的账户，SHALL NOT 跳登录页；其他 403 SHALL NOT 改变当前账户。

#### Scenario: 自动退回
- **WHEN** 用户被移出名单后在测试模式操作
- **THEN** SHALL 显示自己账户的主页

#### Scenario: 打开没安装的插件
- **WHEN** 测试模式下打开一个没安装的插件自己的页面
- **THEN** SHALL 转到这个插件的详情页，顶部横条 SHALL 还在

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
