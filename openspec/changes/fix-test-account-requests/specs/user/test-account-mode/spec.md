## MODIFIED Requirements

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
