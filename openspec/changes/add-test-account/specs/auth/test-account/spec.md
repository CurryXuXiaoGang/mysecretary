## Purpose

定义作者自用的测试账户：它是什么样的账户、谁能切换过去、怎样切换、令牌和会话怎么处理，以及客户端怎样知道自己有没有入口。测试账户没有邮箱和密码，只能经切换进入；清空见 `user/test-account-reset`，客户端表现见 `user/test-account-mode`。

## ADDED Requirements

### Requirement: 测试账户是带标记的特殊账户，全库至多一个

系统 SHALL 在 `users` 表里用 `is_test` 标记测试账户，全库 SHALL 至多有一个 `is_test` 为真的账户。测试账户 SHALL NOT 有邮箱和密码摘要，`status` 为 `1`。它 SHALL 在第一次有人成功切换时自动创建：昵称为「测试账户」；时区和语言取自发起切换的用户；初始点数与新用户注册时的赠送相同。再次切换 SHALL 复用同一个账户。两个人同时第一次切换，也 SHALL 只产生一个测试账户。

#### Scenario: 第一次切换时创建

- **WHEN** 名单内的用户第一次调用 `POST /test-account/switch`，库里还没有测试账户
- **THEN** 系统 SHALL 创建一个 `is_test` 为真、邮箱为空、密码摘要为空、`status` 为 `1`、昵称为「测试账户」的账户，并给它与新用户注册相同的初始点数

#### Scenario: 再次切换复用同一个账户

- **WHEN** 测试账户已经存在，名单内的用户再次切换
- **THEN** 系统 SHALL 返回同一个测试账户的令牌，SHALL NOT 创建第二个，也 SHALL NOT 改动它里面已有的数据

#### Scenario: 同时第一次切换只创建一个

- **WHEN** 库里还没有测试账户，两个名单内用户的切换请求同时到达
- **THEN** 库里 SHALL 只有一个测试账户，两个请求都 SHALL 成功拿到它的令牌

### Requirement: 只有名单里的用户能切换到测试账户

系统 SHALL 提供 `POST /test-account/switch`。该接口 SHALL 要求有效的访问令牌，SHALL NOT 标记为公开。调用者的用户编号 SHALL 在配置项 `test_account.owner_user_ids` 里（编号写成字符串或数字都认），且调用者自己不是测试账户，才 SHALL 成功：返回 HTTP 200，响应体与登录响应同形（访问令牌、刷新令牌、用户资料，`isNew` 为 false），其中用户资料的 `isTestAccount` 为真。其余一律 SHALL 返回 HTTP 403，SHALL NOT 创建测试账户，也 SHALL NOT 签发任何令牌。该配置项没配或为空时，接口对所有人关闭。

#### Scenario: 名单内用户切换成功

- **WHEN** 用户编号在 `test_account.owner_user_ids` 里的用户，带着自己的有效令牌调用 `POST /test-account/switch`
- **THEN** 系统 SHALL 返回 HTTP 200 和测试账户的访问令牌、刷新令牌、用户资料

#### Scenario: 名单外的用户被拒绝

- **WHEN** 用户编号不在名单里的用户调用该接口
- **THEN** 系统 SHALL 返回 HTTP 403，库里 SHALL NOT 因此多出测试账户，响应里 SHALL NOT 有令牌

#### Scenario: 名单没配或为空

- **WHEN** `test_account.owner_user_ids` 没配置或是空列表，任何用户调用该接口
- **THEN** 系统 SHALL 返回 HTTP 403

#### Scenario: 测试账户不能再切换

- **WHEN** 测试账户自己的令牌调用该接口
- **THEN** 系统 SHALL 返回 HTTP 403，SHALL NOT 签发任何令牌

#### Scenario: 不带令牌

- **WHEN** 请求没有携带访问令牌
- **THEN** 系统 SHALL 返回 HTTP 401

### Requirement: 测试账户只能经切换进入

测试账户没有邮箱和密码，系统 SHALL NOT 提供任何别的方式让人得到它的令牌：密码登录、验证码注册、找回密码都 SHALL 对它无效。

#### Scenario: 无法用密码登录

- **WHEN** 有人用任意邮箱和任意密码调用 `POST /auth/login`
- **THEN** 系统 SHALL NOT 签发测试账户的令牌；测试账户没有邮箱，任何邮箱都不会匹配到它

### Requirement: 测试账户的令牌与普通账户同样有效期、同样可刷新

测试账户的访问令牌和刷新令牌 SHALL 与普通账户使用同样的有效期，刷新接口 SHALL 对它有效。测试账户没有邮箱 SHALL NOT 使它的令牌失效；`status` 不为 `1` 时仍 SHALL 失效。

#### Scenario: 测试账户的令牌可以访问接口

- **WHEN** 客户端用切换得到的访问令牌请求 `GET /users/me`
- **THEN** 系统 SHALL 返回 HTTP 200 和测试账户的资料，`isTestAccount` 为真

#### Scenario: 测试账户的令牌可以刷新

- **WHEN** 客户端用测试账户的刷新令牌调用 `POST /auth/refresh`
- **THEN** 系统 SHALL 返回新的令牌对，仍属于测试账户

### Requirement: 当前用户资料带出两个标记

`GET /users/me` 的响应 SHALL 增加两个布尔字段：`isTestAccount`（当前账户是不是测试账户）和 `canUseTestAccount`（当前用户在不在名单里且自己不是测试账户）。其他字段 SHALL 保持不变。`POST /auth/login` 响应里的用户资料 SHALL 带同样的两个字段，这样用户登录之后不用重启 App 就能看到入口。客户端 SHALL 只用这两个字段决定入口和横条是否显示，真正的权限 SHALL 由服务端在切换接口判断。

#### Scenario: 名单内的普通用户

- **WHEN** 名单内的普通用户请求 `GET /users/me`
- **THEN** `isTestAccount` SHALL 为 false，`canUseTestAccount` SHALL 为 true

#### Scenario: 名单外的普通用户

- **WHEN** 名单外的普通用户请求 `GET /users/me`
- **THEN** 两个字段 SHALL 都为 false

#### Scenario: 测试账户

- **WHEN** 测试账户请求 `GET /users/me`
- **THEN** `isTestAccount` SHALL 为 true，`canUseTestAccount` SHALL 为 false

#### Scenario: 登录响应也带标记

- **WHEN** 名单内的普通用户调用 `POST /auth/login` 登录成功
- **THEN** 响应里的用户资料 SHALL 带 `isTestAccount` 为 false、`canUseTestAccount` 为 true

### Requirement: 切换本身不改动任何账户的数据

调用 `POST /test-account/switch` SHALL NOT 清空或修改测试账户里已有的数据，也 SHALL NOT 修改发起切换的用户的任何数据。清空只由 `user/test-account-reset` 里的三种触发方式引起。

#### Scenario: 切换不清空

- **WHEN** 测试账户里有聊天消息和任务，名单内用户切换过去
- **THEN** 这些数据 SHALL 原样保留
