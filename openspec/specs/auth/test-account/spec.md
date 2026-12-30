## Purpose

定义作者自用的测试账户：它是什么样的账户、谁能切换过去、怎样切换、令牌和会话怎么处理，以及客户端怎样知道自己有没有入口。测试账户没有邮箱和密码，只能经切换进入；清空见 `user/test-account-reset`，客户端表现见 `user/test-account-mode`。

## Requirements

### Requirement: 切换本身不改动任何账户的数据

调用 `POST /test-account/switch` SHALL NOT 清空或修改测试账户里已有的数据，也 SHALL NOT 修改发起切换的用户的任何数据。清空只由 `user/test-account-reset` 里的三种触发方式引起。

#### Scenario: 切换不清空

- **WHEN** 测试账户里有聊天消息和任务，名单内用户切换过去
- **THEN** 这些数据 SHALL 原样保留

### Requirement: 测试账户只存在于秘书且全库至多一个
系统 SHALL 在秘书资料表里用 `is_test` 标记测试账户，全库至多一个。它只存在于秘书，登录服务里没有对应账号；它的编号 SHALL 是登录服务永远不会分配的保留值。它 SHALL 在第一次有人成功切换时自动创建：昵称「测试账户」，时区和语言取自发起者，初始点数与新用户赠送相同。再次切换 SHALL 复用；同时第一次切换也 SHALL 只产生一个。

#### Scenario: 第一次切换时创建
- **WHEN** 名单内用户第一次调用 `POST /test-account/switch`
- **THEN** 系统 SHALL 创建测试账户并赠点

#### Scenario: 同时第一次切换
- **WHEN** 两个名单内用户同时第一次切换
- **THEN** 库里 SHALL 只有一个测试账户，两个请求都成功

#### Scenario: 不与真实账号撞号
- **WHEN** 测试账户已存在，登录服务注册了任意多个新账号
- **THEN** 没有任何新账号的编号 SHALL 等于测试账户的编号

#### Scenario: 再次切换复用
- **WHEN** 测试账户已存在时再次切换
- **THEN** 系统 SHALL 复用它且不改动已有数据

### Requirement: 切换测试账户只对名单开放且不发令牌
系统 SHALL 提供 `POST /test-account/switch`，要求有效的访问令牌。调用者编号在 `test_account.owner_user_ids` 里时 SHALL 返回 200 和测试账户的资料，SHALL NOT 签发任何令牌；否则返回 403 且不创建测试账户。名单没配或为空时对所有人关闭。

#### Scenario: 名单内用户
- **WHEN** 名单内用户调用
- **THEN** 系统 SHALL 返回测试账户资料，响应里 SHALL NOT 有令牌

#### Scenario: 名单外用户
- **WHEN** 名单外用户调用
- **THEN** 系统 SHALL 返回 403

#### Scenario: 不带令牌
- **WHEN** 请求没有访问令牌
- **THEN** 系统 SHALL 返回 401

#### Scenario: 名单没配或为空
- **WHEN** 任何用户调用切换接口
- **THEN** 系统 SHALL 返回 403

#### Scenario: 已在测试账户
- **WHEN** 带测试账户头调用切换接口
- **THEN** 系统 SHALL 返回 403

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

### Requirement: 资料里带出测试账户标记
`GET /users/me` 的响应 SHALL 带 `isTestAccount`（当前处理的是不是测试账户）和 `canUseTestAccount`（当前用户在名单里且当前不是测试账户）。客户端 SHALL 只用它们决定入口和横条，权限 SHALL 由服务端判断。

#### Scenario: 名单内普通访问
- **WHEN** 名单内用户不带测试头请求
- **THEN** `isTestAccount` 为 false，`canUseTestAccount` 为 true

#### Scenario: 测试账户
- **WHEN** 带测试头请求
- **THEN** `isTestAccount` 为 true，`canUseTestAccount` 为 false

#### Scenario: 名单外用户
- **WHEN** 名单外用户请求 `GET /users/me`
- **THEN** 两个字段 SHALL 都为 false

### Requirement: 测试账户的语言跟主人的账号
语言算"这个人的"，不算测试账户的。进入测试账户的每次请求，系统 SHALL 让测试账户的语言和修改次数等于发起人本人的；`GET /users/me` SHALL 返回这两个值。在测试账户里做语言选择（`accountLanguage`）SHALL 用发起人本人的访问令牌写到发起人的账号，成功后本人和测试账户的资料 SHALL 一起更新。这一点和昵称不同：测试账户的昵称 SHALL NOT 读写账号，测试账户的其他资料和数据照旧和主人分开。清空测试账户 SHALL NOT 改变语言。

#### Scenario: 切进测试账户语言不跳
- **WHEN** 主人账号选了 English，测试账户里存的还是中文，主人切到测试账户
- **THEN** 返回的 `language` SHALL 为 `en`

#### Scenario: 在测试账户里切语言
- **WHEN** 主人在测试账户里选中文
- **THEN** 主人的账号语言 SHALL 变为 `zh`，切回本人账户 SHALL 是中文

#### Scenario: 测试账户昵称仍不碰账号
- **WHEN** 主人在测试账户里改昵称
- **THEN** 主人账号的昵称 SHALL 不变

### Requirement: 被拒绝进入测试账户时带专门的代码
带测试账户头请求 HTTP 接口，因为不在名单里或测试账户还没建过而得到 403 时，响应体 SHALL 带 `code: "test_account_forbidden"`，让客户端把它和别的 403 分开。其他原因的 403（例如插件没安装）SHALL NOT 带这个代码。

#### Scenario: 已经不在名单里
- **WHEN** 被移出名单的用户带测试账户头请求 `GET /users/me`
- **THEN** 系统 SHALL 返回 403，响应体带 `code: "test_account_forbidden"`

#### Scenario: 插件没安装
- **WHEN** 测试账户请求一个没安装的插件的页面
- **THEN** 系统 SHALL 返回 403，响应体 SHALL NOT 带这个代码
