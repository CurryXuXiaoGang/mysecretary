# auth/local-profile Specification

## Purpose
规定账号在登录服务里建好之后，秘书这边什么时候、怎样给这个人建自己的资料和点数账户，以及第一次进入要做什么。

## Requirements

### Requirement: 第一次访问时建秘书资料
收到有效访问令牌、而秘书库里还没有令牌里那个用户编号的资料时，系统 SHALL 先建资料再处理请求：编号等于令牌里的用户编号；昵称取令牌里的昵称，没有则为空；昵称修改次数取令牌里的 `nickname_rev`，没有则为 0；语言修改次数取令牌里的 `language_rev`，没有则为 0；次数大于 0 时语言取令牌里的 `language`，否则取本次请求的语言；时区和作息用默认值。建资料 SHALL 与新用户赠点在同一个事务里完成，同一个人的并发首次请求 SHALL 只建一份资料、只赠一次点。已经存在的资料 SHALL NOT 被令牌里的值覆盖，昵称和昵称修改次数按「昵称跟着账号更新」和「上线后第一次对齐昵称」处理的除外，语言和语言修改次数按「语言跟着账号更新」处理的除外。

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

### Requirement: 第一次进入先做基础设置
资料里还没有记过基础设置完成时，`GET /users/me` SHALL 返回 `needsOnboarding` 为 true，网页和 App SHALL 先显示基础设置页；设置保存成功后 SHALL 记为完成，之后 SHALL NOT 再显示。本变更上线前已有的账号 SHALL 视为已完成。

#### Scenario: 新账号
- **WHEN** 新账号第一次在网页或 App 进入秘书
- **THEN** SHALL 先显示基础设置页，完成后进入主页

#### Scenario: 老账号
- **WHEN** 本变更上线前就有的账号重新登录
- **THEN** SHALL 直接进入主页

### Requirement: 秘书库不保存登录身份数据
秘书库 SHALL NOT 保存邮箱、密码摘要、登录失败计数和锁定时间、第三方登录编号、协议同意记录、验证码和协议文本。用户编号 SHALL 只来自访问令牌，数据库 SHALL NOT 自动分配。删除这些旧数据的迁移 SHALL 可以重复执行，且 SHALL NOT 改动秘书资料和用户的其他数据。

#### Scenario: 迁移后检查表结构
- **WHEN** 在切换过的秘书库上执行迁移
- **THEN** `users` 表 SHALL 没有上述字段和编号默认值，库里 SHALL 没有验证码表和协议表，已有资料的其余字段 SHALL 不变

#### Scenario: 重复执行迁移
- **WHEN** 同一个迁移再执行一次
- **THEN** SHALL 成功且不改变任何数据

#### Scenario: 不带编号插入资料
- **WHEN** 向 `users` 插入一行而不给编号
- **THEN** 数据库 SHALL 拒绝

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

### Requirement: 语言跟着账号更新
每次解析会话（HTTP 请求和语音握手）时，账号正常、访问令牌的 `language_rev` 大于资料里记的次数、并且 `language` 是 `zh` 或 `en`，系统 SHALL 把资料的语言和次数更新为令牌里的值，本次请求里按用户记录取语言的地方 SHALL 看到新值。其他情况（次数不更大、次数为 0（不管带没带 `language`）、没有 `language_rev` 或不是非负整数、语言缺失或不合格）SHALL NOT 改动。同时到达的多个请求 SHALL NOT 让次数变小。系统 SHALL NOT 在会话解析里向登录服务写语言（语言没有昵称那样的首次对齐）。这条只写令牌本人的资料，已注销的资料 SHALL NOT 被写入；跟随账号得来的变化 SHALL NOT 记作用户改设置的使用事件。

#### Scenario: 在主页改了语言
- **WHEN** 资料次数为 0、语言 `zh`，用户带 `language` 为 `en`、`language_rev` 为 1 的令牌请求
- **THEN** 资料 SHALL 变为 `en`、次数 1

#### Scenario: 旧令牌不让语言回退
- **WHEN** 资料次数为 2、语言 `en`，之后带次数 1、语言 `zh` 的令牌访问
- **THEN** 语言 SHALL 仍是 `en`，次数 SHALL 仍是 2

#### Scenario: 账号没选过
- **WHEN** 令牌的 `language_rev` 为 0 且不带 `language`，资料语言是 `zh`
- **THEN** 资料 SHALL 不变，秘书 SHALL NOT 为语言向登录服务发请求
