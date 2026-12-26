## ADDED Requirements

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
进入测试账户的唯一方式 SHALL 是：名单内用户带着自己的有效访问令牌，并在请求上带 `X-Test-Account: 1` 头，系统按测试账户处理这次请求（含语音转写握手）。名单外的人带这个头 SHALL 得到 403。登录服务的任何账号 SHALL NOT 直接对应到测试账户。

#### Scenario: 带头访问
- **WHEN** 名单内用户带 `X-Test-Account: 1` 请求 `GET /users/me`
- **THEN** 系统 SHALL 返回测试账户资料

#### Scenario: 名单外的人带头
- **WHEN** 名单外用户带该头请求任意接口
- **THEN** 系统 SHALL 返回 403，SHALL NOT 处理请求

#### Scenario: 不带头
- **WHEN** 名单内用户不带该头
- **THEN** 系统 SHALL 按本人账户处理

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

## REMOVED Requirements

### Requirement: 测试账户的令牌与普通账户同样有效期、同样可刷新
**Reason**: 秘书不再签发令牌，测试账户没有自己的令牌。
**Migration**: 用本人令牌加 `X-Test-Account: 1` 头进入。

### Requirement: 测试账户是带标记的特殊账户，全库至多一个
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「测试账户只存在于秘书且全库至多一个」取代。

### Requirement: 只有名单里的用户能切换到测试账户
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「切换测试账户只对名单开放且不发令牌」取代。

### Requirement: 测试账户只能经切换进入
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「测试账户只能用本人令牌加请求头进入」取代。

### Requirement: 当前用户资料带出两个标记
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「资料里带出测试账户标记」取代。

