## MODIFIED Requirements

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

## ADDED Requirements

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
