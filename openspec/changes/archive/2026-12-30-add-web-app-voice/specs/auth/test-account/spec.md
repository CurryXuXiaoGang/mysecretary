## MODIFIED Requirements

### Requirement: 测试账户只能用本人令牌加请求头进入
进入测试账户的唯一方式 SHALL 是：名单内用户带着自己的有效访问令牌，并在请求上带 `X-Test-Account: 1` 头，系统按测试账户处理这次请求（含语音转写握手）。浏览器不能给 WebSocket 握手加请求头，所以语音转写握手 SHALL 也接受地址参数 `test=1`，效果和这个头相同；其他接口 SHALL NOT 认这个参数。名单外的人这样做 SHALL 得到 403。登录服务的任何账号 SHALL NOT 直接对应到测试账户。

#### Scenario: 带头访问
- **WHEN** 名单内用户带 `X-Test-Account: 1` 请求 `GET /users/me`
- **THEN** 系统 SHALL 返回测试账户资料

#### Scenario: 名单外的人带头
- **WHEN** 名单外用户带该头请求任意接口
- **THEN** 系统 SHALL 返回 403，SHALL NOT 处理请求

#### Scenario: 不带头
- **WHEN** 名单内用户不带该头
- **THEN** 系统 SHALL 按本人账户处理

#### Scenario: 网页在测试模式下说话
- **WHEN** 名单内用户的网页带登录 Cookie 和 `test=1` 发起语音转写握手
- **THEN** 系统 SHALL 按测试账户建立连接

#### Scenario: 普通接口带地址参数
- **WHEN** 名单内用户请求 `GET /users/me?test=1`，不带测试账户头
- **THEN** 系统 SHALL 返回本人资料
