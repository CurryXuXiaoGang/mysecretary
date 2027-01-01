# ops/owner-console Specification

## Purpose

规定站长后台经登录服务向秘书取数的接口：认什么令牌、给哪些字段、哪些绝不给。页面和权限判断在登录服务，不在这里规定。

## Requirements

### Requirement: 只认登录服务签给秘书后台的令牌
`GET /api/internal/owner/todo` SHALL 只认 `Authorization: Bearer` 里由登录服务签名的 RS256 令牌：签发方为配置里登录服务的地址、受众为 `mysecretary-owner`、带 `exp` 且未过期（最多容忍 30 秒误差）、`type` 为 `owner.query`。任一不对或没有令牌 SHALL 返回 401；`sub` 不在插件审核人名单里、名单没配置、或 `sub` 是测试账户编号 SHALL 返回 403；取不到公钥 SHALL 返回 503。系统 SHALL NOT 读 Cookie。响应 SHALL 带 `Cache-Control: no-store`。这种令牌 SHALL NOT 能访问普通接口和注销通知接口。

#### Scenario: 正确的令牌
- **WHEN** 令牌各项都对，`sub` 在审核人名单里
- **THEN** 系统 SHALL 返回 200

#### Scenario: 别的令牌
- **WHEN** 请求带访问令牌、注销通知令牌、受众或类型不对的令牌、过期或没有 `exp` 的令牌
- **THEN** 系统 SHALL 返回 401

#### Scenario: 不是站长
- **WHEN** 令牌都对但 `sub` 不在审核人名单里
- **THEN** 系统 SHALL 返回 403

#### Scenario: 只带 Cookie
- **WHEN** 请求只带登录 Cookie
- **THEN** 系统 SHALL 返回 401

#### Scenario: 后台令牌用到别处
- **WHEN** 用后台取数令牌访问普通接口或注销通知接口
- **THEN** 系统 SHALL 返回 401，数据不变

### Requirement: 给出等处理的插件
200 响应 SHALL 只有 `plugins`、`pluginsTotal`、`reports`、`reportsTotal` 四个字段，口径与插件审核页一致，只有一个例外：测试账户的反映这里不算，审核页照旧算。`plugins` 是等审核的插件，提交早的在前，最多 50 条，每条只有 `name`、`authorName`（可为 `null`）、`submittedAt`、`isUpdate`（市场里正有上一版时为 `true`）。`reports` 是有人反映问题、还没清掉的插件，最近一条反映晚的在前，最多 50 条，每条只有 `name`、`count`、`latestAt`。两个总数是截断前的数。时刻为 ISO 8601 UTC 字符串。测试账户的反映 SHALL NOT 计入 `reports`、`count`、`latestAt` 和 `reportsTotal`。响应 SHALL NOT 带账号编号、插件编号、反映的内容或反映人；系统 SHALL NOT 把请求头和响应内容写进日志。

#### Scenario: 两份清单
- **WHEN** 有一个新交的插件、一个已上架又交了新版的插件、一个被两个人反映过问题的插件
- **THEN** `plugins` SHALL 按提交先后列出前两个且 `isUpdate` 分别为 `false`、`true`，`reports` SHALL 列出第三个且 `count` 为 2

#### Scenario: 超过上限
- **WHEN** 等审核的插件有 51 个
- **THEN** `plugins` SHALL 有 50 条，`pluginsTotal` SHALL 为 51

#### Scenario: 清掉以后
- **WHEN** 审核人清掉了某个插件的问题
- **THEN** 它 SHALL NOT 再出现在 `reports` 里

#### Scenario: 只有测试账户反映过
- **WHEN** 某个插件只有测试账户反映过问题
- **THEN** 它 SHALL NOT 出现在 `reports` 里，审核页的「有人反映问题」SHALL 照旧列出它

### Requirement: 统计接口的认证与待办接口相同
`GET /api/internal/owner/overview`、`POST /api/internal/owner/users`、`POST /api/internal/owner/user` SHALL 按「只认登录服务签给秘书后台的令牌」同样的规则认证：缺令牌或令牌任一项不对返回 401，`sub` 不是审核账户返回 403，取不到公钥返回 503，不读 Cookie。成功响应 SHALL 返回 200 并带 `Cache-Control: no-store`。系统 SHALL NOT 把账号编号、请求体和查询结果写进日志。

#### Scenario: 用访问令牌调
- **WHEN** 用访问令牌调任一统计接口
- **THEN** 系统 SHALL 返回 401

#### Scenario: 不是站长
- **WHEN** 令牌都对但 `sub` 不在审核人名单里
- **THEN** 系统 SHALL 返回 403

### Requirement: 全体概况
`overview` 的 `days` SHALL 只接受 7、30、90，缺省 30，其他值返回 400；范围是到昨天为止的 N 个北京日历日。响应 SHALL 只有 `from`、`to`、`activeYesterday`、`active7d`、`retention7d`（`kept`、`cohort`）、`daily`（范围内每天一条 `date`、`users`，没人是 0）、`actions`（`label`、`users`：范围内做过这件事的人数，只给大于 0 的，从多到少，最多 8 条）、`hours`（`weekday` 1 到 7 周一起、`hour` 0 到 23、`users`，只给大于 0 的格子，只算有会话的事件）。活跃和留存的口径 SHALL 与运维报表一致；昨天还没汇总时 SHALL 按原始记录算。留存的 `cohort` 是范围内首次使用且第 7 天已经过完并汇总了的人。测试账户 SHALL NOT 计入任何数字。

#### Scenario: 汇总还没跑
- **WHEN** 昨天有两个账号用过，每日汇总里还没有昨天
- **THEN** `activeYesterday` SHALL 为 2，`daily` 的最后一条 SHALL 为 2

#### Scenario: 时段按星期分
- **WHEN** 一个账号在周一和周二的 9 点各用过一次
- **THEN** `hours` SHALL 有两个格子，`weekday` 分别为 1 和 2，`hour` 都是 9

#### Scenario: 不认识的范围
- **WHEN** `days` 为 14
- **THEN** 系统 SHALL 返回 400

### Requirement: 关掉使用统计的账号只说关了
`users` 和 `user` 对关掉了「使用数据统计」的账号 SHALL 只给 `{"usage":"off"}`，不带任何别的字段，包括装了哪些插件。账号在秘书里不存在、是测试账户、已注销或没有任何使用记录时 SHALL 给 `{"usage":"none"}`。没配置使用统计密钥时两个接口 SHALL 返回 503。

#### Scenario: 关掉了开关
- **WHEN** 账号关掉了使用统计，装着两个插件
- **THEN** 两个接口对它 SHALL 都只给 `{"usage":"off"}`

#### Scenario: 测试账户
- **WHEN** 查编号 0
- **THEN** SHALL 给 `{"usage":"none"}`

### Requirement: 一批账号的用量
`users` 的请求体 SHALL 是 `{"ids": […]}`，1 到 50 个账号编号字符串，否则返回 400。响应 SHALL 是 `{"users": {编号: 值}}`，请求里的每个编号一项；有记录时值为 `{"usage":"on","activeDays","messages"}`：近 30 天（含今天，北京时间）有使用的天数和发出的消息条数。

#### Scenario: 超过 50 个
- **WHEN** 请求带 51 个编号
- **THEN** 系统 SHALL 返回 400

### Requirement: 一个账号的详情
`user` 的请求体 SHALL 是 `{"id": "…"}`，否则返回 400。有记录时响应 SHALL 只有 `usage`、`actions`（`label`、`count`，近 30 天次数，最多 8 条）、`commonHours`（最多 3 个钟点）、`platforms`（`android`、`ios`、`web` 各多少个会话）、`inputs`（`text`、`voice` 各多少条消息）、`daysPerWeek`（近 30 天有使用的天数 × 7 ÷ 30 四舍五入）、`plugins`（`builtin` 是装着的官方插件名，`others` 是其余插件的个数）、`steps`、`stepsTruncated`。

`steps` SHALL 是近 7 天（含今天）的使用记录，新的在前，最多 200 条，超过时 `stepsTruncated` 为 `true`；每条只有 `at` 和 `text`。`text` SHALL 是按事件拼好的中文句子，只含固定词和数量；SHALL NOT 含事件名、原始字段、用户写的内容、自建或市场插件的名字。字段缺失或不认识时省掉那一部分；不认识的事件写「做了一个新的操作」；`app_background`、`credits_charged` 不列。夜间排期建的任务 SHALL 写「秘书在夜里排了 n 个任务」，同一个北京日期的合成一条（时刻取最后一条），合并在截到 200 条之前；系统自动挪过期任务 SHALL 写「秘书把 n 个过期任务挪后了」。

#### Scenario: 一步操作
- **WHEN** 近 7 天有一条「语音发了一条 30 字消息」的记录
- **THEN** 对应的 `text` SHALL 为「发了一条消息（语音，21 到 100 个字）」

#### Scenario: 自建插件
- **WHEN** 账号装了一个官方插件和两个自建插件
- **THEN** `builtin` SHALL 只有官方插件的名字，`others` SHALL 为 2

#### Scenario: 超过 200 条
- **WHEN** 近 7 天有 201 条要列的记录
- **THEN** `steps` SHALL 有 200 条，`stepsTruncated` SHALL 为 `true`

#### Scenario: 一晚排了好几个
- **WHEN** 某天夜间排期建了 3 个任务
- **THEN** `steps` 里 SHALL 只有一条「秘书在夜里排了 3 个任务」
