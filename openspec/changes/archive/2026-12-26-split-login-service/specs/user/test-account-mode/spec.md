## ADDED Requirements

### Requirement: 用请求头记号进出测试模式
切换成功后，客户端 SHALL 在本机记下「测试模式」，此后每个发给秘书的请求带 `X-Test-Account: 1`；发给登录服务的请求 SHALL NOT 带。令牌 SHALL 保持不变。切回时 SHALL 清掉记号，不需要联网，随后重新加载本人资料。切换请求失败时 SHALL 不记记号并提示切换失败。退出登录或换账号登录时 SHALL 清掉记号。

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

### Requirement: 测试账户被拒绝时退回本人账户
测试模式下请求返回 403（已不在名单里）时，客户端 SHALL 清掉测试记号、回到本人账户，SHALL NOT 到登录页。令牌本身续期被拒时按普通的会话失效处理并清掉记号。

#### Scenario: 被移出名单
- **WHEN** 测试模式下用户已不在名单里，发起请求得到 403
- **THEN** 客户端 SHALL 回到本人账户

#### Scenario: 登录过期
- **WHEN** 测试模式下续期被拒
- **THEN** 客户端 SHALL 到登录页，重新登录后在本人账户

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: 切换时另存我的令牌，切回时本地换回
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「用请求头记号进出测试模式」取代。

### Requirement: 测试账户的会话失效时退回我的账户，不是退出登录
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「测试账户被拒绝时退回本人账户」取代。

