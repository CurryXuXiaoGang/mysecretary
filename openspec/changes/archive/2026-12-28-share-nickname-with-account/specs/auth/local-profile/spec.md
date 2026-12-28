## MODIFIED Requirements

### Requirement: 第一次访问时建秘书资料
收到有效访问令牌、而秘书库里还没有令牌里那个用户编号的资料时，系统 SHALL 先建资料再处理请求：编号等于令牌里的用户编号；昵称取令牌里的昵称，没有则为空；昵称修改次数取令牌里的 `nickname_rev`，没有则为 0；语言取本次请求的语言；时区和作息用默认值。建资料 SHALL 与新用户赠点在同一个事务里完成，同一个人的并发首次请求 SHALL 只建一份资料、只赠一次点。已经存在的资料 SHALL NOT 被令牌里的值覆盖，昵称和昵称修改次数按「昵称跟着账号更新」和「上线后第一次对齐昵称」处理的除外。

#### Scenario: 新账号第一次打开秘书
- **WHEN** 在 curryxu.com 刚注册的用户第一次请求 `GET /users/me`
- **THEN** 系统 SHALL 返回 200，`id` 等于令牌里的用户编号，点数余额为新用户赠送数

#### Scenario: 账号没有昵称
- **WHEN** 访问令牌里没有 `nickname` 的账号第一次访问
- **THEN** 系统 SHALL 照常建资料，昵称为空

#### Scenario: 首次打开时多个请求同时到达
- **WHEN** 一个新账号的多个请求同时到达
- **THEN** 库里 SHALL 只有一份资料和一次赠点

#### Scenario: 改过昵称后
- **WHEN** 用户在秘书里改了昵称，之后带着含旧昵称的令牌访问
- **THEN** 秘书里的昵称 SHALL 保持改过的值

#### Scenario: 从没进过秘书的账号
- **WHEN** 一个账号只用过博客
- **THEN** 秘书库 SHALL NOT 有它的资料，夜间排期 SHALL NOT 处理它

#### Scenario: 建资料时记下修改次数
- **WHEN** 令牌里 `nickname_rev` 为 3 的账号第一次访问
- **THEN** 资料的昵称修改次数 SHALL 为 3

## ADDED Requirements

### Requirement: 昵称跟着账号更新
每次解析会话（HTTP 请求和语音握手）时，账号正常、访问令牌带 `nickname_rev` 且大于资料里记的次数、并且令牌带合格的 `nickname`，系统 SHALL 把资料的昵称和次数更新为令牌里的值，本次请求 SHALL 看到更新后的昵称。次数小于或等于资料里记的、令牌没有 `nickname_rev` 或它不是非负整数、令牌没有昵称或昵称不符合「昵称和秘书名字的规则」时，系统 SHALL NOT 改动昵称和次数。同时到达的多个请求 SHALL NOT 让次数变小。这条只作用于令牌本人的资料，测试账户和已注销的资料 SHALL NOT 被写入。

#### Scenario: 在账号页改了昵称
- **WHEN** 资料次数为 1，用户带 `nickname_rev` 为 2、昵称「小红」的令牌请求 `GET /users/me`
- **THEN** 响应里的 `nickname` SHALL 为「小红」，库里次数 SHALL 为 2

#### Scenario: 旧令牌不让昵称回退
- **WHEN** 资料次数为 2、昵称「小红」，之后带次数为 1、昵称「小明」的令牌访问
- **THEN** 昵称 SHALL 仍是「小红」，次数 SHALL 仍是 2

#### Scenario: 语音握手
- **WHEN** 语音转写握手带次数更高的令牌
- **THEN** 资料的昵称和次数 SHALL 同样更新

#### Scenario: 旧版登录服务
- **WHEN** 令牌没有 `nickname_rev`
- **THEN** 昵称 SHALL 保持不变，秘书 SHALL NOT 为昵称向登录服务发请求

#### Scenario: 名单内用户带测试账户头
- **WHEN** 名单内用户带 `X-Test-Account: 1`，令牌次数高于本人资料
- **THEN** 本人资料 SHALL 更新，测试账户的昵称 SHALL 不变

#### Scenario: 已注销的资料
- **WHEN** 账号已注销，它没过期的令牌带更高次数访问
- **THEN** 系统 SHALL 返回 401，昵称 SHALL 保持为空

### Requirement: 上线后第一次对齐昵称
资料里的昵称修改次数是 0、且令牌的 `nickname_rev` 也是 0（令牌里没有这一项不算 0）时，系统 SHALL 对齐令牌本人的昵称：

- 秘书昵称非空、且与令牌里的不同（包括令牌没有昵称）：带 `ifRev: 0` 请求登录服务 `POST /api/auth/nickname/sync`，成功后只在返回的次数大于资料里记的次数时保存返回的昵称和次数（`applied` 为 false 表示账号那边已经改过，同样按这条保存），晚到的回复 SHALL NOT 盖掉次数更高的昵称；返回 400 时保留秘书的昵称，不再重试。
- 秘书昵称为空、令牌有合格昵称：直接保存令牌里的昵称，不请求登录服务。
- 两边相同：什么都不做。

对齐 SHALL NOT 让原请求等待登录服务，也 SHALL NOT 改变原请求的结果；单次请求 SHALL 最多等 2 秒；失败后同一个人 1 分钟内 SHALL NOT 重试。测试账户和已注销的资料 SHALL NOT 参与对齐。返回 400 后的「不再重试」以服务进程为界，进程重启后 MAY 再试一次。

#### Scenario: 两边不一样以秘书为准
- **WHEN** 秘书昵称「阿明」、账号昵称「小明」、两边次数都是 0，用户访问秘书
- **THEN** 秘书 SHALL 请求登录服务把账号昵称改为「阿明」（带 `ifRev: 0`），并保存返回的昵称和次数

#### Scenario: 账号那边已经先改过
- **WHEN** 对齐请求返回 `applied: false`、昵称「小红」、次数 1
- **THEN** 秘书昵称 SHALL 为「小红」，次数 SHALL 为 1

#### Scenario: 对齐的回复比改名的回复晚到
- **WHEN** 对齐请求发出后，用户改名已经按次数 2 保存，之后对齐的回复带次数 1 和旧昵称到达
- **THEN** 秘书昵称和次数 SHALL 保持改名后的值

#### Scenario: 秘书没有昵称
- **WHEN** 秘书昵称为空、令牌昵称「小明」、两边次数都是 0
- **THEN** 秘书昵称 SHALL 为「小明」，SHALL NOT 请求登录服务

#### Scenario: 登录服务超时
- **WHEN** 对齐请求超时或返回 5xx
- **THEN** 原请求 SHALL 照常成功，秘书昵称和次数 SHALL 不变，1 分钟内的下一次请求 SHALL NOT 再发对齐请求

#### Scenario: 昵称不被账号接受
- **WHEN** 对齐请求返回 400
- **THEN** 秘书昵称 SHALL 保留，同一进程内 SHALL NOT 再为这个人发对齐请求

#### Scenario: 对齐途中注销
- **WHEN** 对齐请求发出后、返回前账号被注销
- **THEN** 返回结果 SHALL NOT 被写进资料
