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
