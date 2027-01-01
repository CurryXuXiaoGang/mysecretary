## 背景

约定由 curryxu 仓库维护（`docs/contracts/owner-console.md` 第二部分），字段和口径照它，这里只记实现上的决定。

## 影响范围

```mermaid
flowchart LR
  login[登录服务] --> owner[owner 统计接口]
  login --> todo[plugins: 待办接口]
  owner --> guard[后台令牌守卫]
  todo --> guard
  guard --> session[session 校验]
  owner --> analytics[analytics: 算摘要]
  owner --> registry[plugins: 官方插件名]
  owner --> db[(usage_events / usage_daily / plugin_installations / users)]
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class owner,guard add
  class todo,analytics chg
  class login,session,registry,db same
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| `owner` | 三个统计接口、查询、句子 | 1.2、1.3 |
| 后台令牌守卫 | 从待办接口里挪出来共用 | 1.1 |
| 待办接口 | 改用守卫，行为不变 | 1.1 |
| `analytics` | 对外给「账号编号换摘要」，没配密钥时给空 | 1.2 |

## 决定

- **昨天的活跃数在汇总表和原始记录里取大的。** 汇总每天 03:30 才跑，只读汇总表的话，零点到 03:30 之间昨天是 0。取大的和汇总任务自己的写法一致。放弃：只读汇总表。
- **留存只算已经有 `_kept_7d` 行的日子**，分子分母同一批人；没汇总到的日子不进分母。
- **`usage` 的判断顺序**：账号不在、是测试账户、已注销 → `none`；开关关着 → `off`；180 天内一条记录都没有 → `none`；否则 `on`（近 30 天可能是 0）。`off` 时不再查别的表。
- **常用钟点**按「在这个钟点用过几天」排，其次按条数，再其次按钟点从小到大；避免一次连发很多消息就排第一。
- **句子只从固定词表里取**：字段值只用来查表，从不拼进句子（数字除外）；查不到就省掉那一部分。
- **插件名**只认代码里登记的官方插件；登记处里没有的编号（自建、外部服务、市场）一律算「另外 n 个」「一个插件」。
- **不拖慢聊天**：一个请求只占一个数据库连接，只读事务，`statement_timeout` 3 秒。超时按服务器错误回，登录服务显示「读不出来」。放弃：缓存和预计算（只有一个人看，数据量小）。
- **日志**：接口自己不写任何日志；数据库错误对象上的参数已由现有的清理去掉，语句全部用参数传值。

## 约定里要回头看的地方（照约定做了，不自己改）

- `days=7` 时 `retention7d` 永远是 `{0,0}`：首次使用要在范围内、第 7 天又要在昨天以前过完，两条凑不到一起。页面在 7 天档应写「看不了」而不是 0%。
- `review_viewed`、`voice_input`、`plugin_builder_step` 只有手机 App 记：网页上看复盘不算进「看复盘」。
- 夜间排期自动建的任务也记 `task_created`，在「每一步操作」里和用户自己建的看不出区别。
- `screen_view` 的引导、关于、插件提问页不在约定的页名里，写「看了一个页面」。
