## ADDED Requirements

### Requirement: 保存昵称以账号为准
`PATCH /users/me/settings` 带合格的 `nickname`、当前账户是本人的真实资料、且访问令牌带 `nickname_rev` 时，系统 SHALL 先用这个访问令牌请求登录服务 `POST /api/auth/nickname/sync`（不带 `ifRev`，最多等 5 秒），成功后只在返回的次数大于资料里记的次数时保存返回的昵称和次数；不大于时 SHALL NOT 改昵称和次数，这次请求仍然算成功。同一请求里的其他字段照常保存。登录服务的请求 SHALL 带上用户本次请求的语言。登录服务返回 400 时，系统 SHALL 以 400 把它的错误响应返回给客户端；超时、连不上、其他状态码或看不懂的响应 SHALL 返回 503。返回 400 或 503 时，这次请求里的任何字段 SHALL NOT 被保存。令牌没有 `nickname_rev` 时 SHALL 只保存在秘书。测试账户改昵称 SHALL 只保存在秘书，SHALL NOT 用任何人的令牌请求登录服务。已注销的资料 SHALL NOT 被写入昵称。

#### Scenario: 两边一起改
- **WHEN** 令牌带 `nickname_rev` 的用户把昵称改成「小红」，登录服务返回成功、次数 2
- **THEN** 响应里的昵称 SHALL 为「小红」，库里次数 SHALL 为 2

#### Scenario: 返回的次数不比库里大
- **WHEN** 资料次数已经是 3，登录服务对这次改名返回次数 2
- **THEN** 系统 SHALL 返回 200，昵称和次数 SHALL 保持库里的值，同一请求的其他字段 SHALL 照常保存

#### Scenario: 改完后旧令牌访问
- **WHEN** 上一场景之后，用户仍带次数 1、昵称「小明」的令牌访问
- **THEN** 昵称 SHALL 仍是「小红」

#### Scenario: 网页用 Cookie 改昵称
- **WHEN** 网页用登录 Cookie 改昵称
- **THEN** 系统 SHALL 用 Cookie 里的访问令牌以 `Authorization: Bearer` 请求登录服务

#### Scenario: 登录服务超时
- **WHEN** 请求带 `{ nickname: "小红", workStartTime: "10:00" }`，登录服务超过 5 秒没有响应
- **THEN** 系统 SHALL 返回 503，秘书里的昵称和 `workStartTime` SHALL 都不变

#### Scenario: 账号那边认为昵称不合规
- **WHEN** 登录服务返回 400
- **THEN** 系统 SHALL 返回 400，秘书里的昵称 SHALL 不变

#### Scenario: 秘书的规则先挡住
- **WHEN** 昵称不符合「昵称和秘书名字的规则」
- **THEN** 系统 SHALL 返回 400，SHALL NOT 请求登录服务

#### Scenario: 旧版登录服务
- **WHEN** 令牌没有 `nickname_rev` 的用户改昵称
- **THEN** 系统 SHALL 只保存在秘书，SHALL NOT 请求登录服务

#### Scenario: 测试账户改昵称
- **WHEN** 名单内用户带 `X-Test-Account: 1` 改昵称
- **THEN** 只有测试账户的昵称 SHALL 改变，SHALL NOT 向登录服务发任何请求

#### Scenario: 不改昵称的保存
- **WHEN** 请求不带 `nickname`
- **THEN** SHALL NOT 因保存设置请求登录服务，登录服务不可用时其他设置 SHALL 照常保存
