## Context

动机见 proposal.md，行为见两份增量规格。和做法有关的现状：

- `SessionService.resolve`（`backend/src/session/session.service.ts`）是 HTTP 守卫和语音握手唯一共用的会话解析：验令牌、没资料就建、查 `status`、再按 `X-Test-Account` 换成测试账户。返回值只有 `User`，令牌和声明丢掉了。
- 昵称只有四处写入：建资料、`UsersService.updateSettings`（`repo.update`，不看 `status`）、注销清理（置空）、测试账户创建和清空。
- 网页的请求用 Cookie 带令牌，守卫已经能从两处取出令牌。
- 秘书现在对登录服务只有一个出站请求：取公钥。
- 线上 1 个任务，发版时短暂 2 个（`MinimumHealthyPercent` 100、`MaximumPercent` 200）。
- 客户端什么时候重取资料：App 在启动、登录、回到前台时；网页在打开和标签页重新可见时。

约定里的登录服务部分（令牌的 `nickname_rev`、同步接口）还没上线。登录模块已确认：每个令牌都带 `nickname_rev`（没改过是 0，账号没昵称时不带 `nickname` 但照样带次数）；每次写成功次数加 1（新旧昵称相同也加）；昵称规则和秘书的一样；接口不限频率；400 的响应体是 `{"statusCode":400,"message":"…"}`，语言只看 `Accept-Language` 的第一个。

## Goals / Non-Goals

**Goals:** 旧令牌和并发请求不能让昵称回退；平常的请求不多一次查询和外部调用；测试账户在结构上拿不到可用于外调的令牌。

**Non-Goals:** 重试队列、批量对齐、跨任务的分布式锁、改客户端。

## Decisions

### D1 同步逻辑放在 `session` 模块的一个新文件里

`session/nickname-sync.ts` 一个类，负责调接口和三种条件写入；`SessionService` 和 `UsersController` 都用它（`SessionModule` 本来就是全局的）。登录服务地址沿用 `loginUrl(config)`，不加配置项。放弃放进 `users` 模块：会话解析要调它，`session` 反过来依赖 `users` 不合适。

`resolve` 改为返回 `{ user, account? }`，`account = { token, nicknameRev }` 只在**当前账户就是令牌本人**且令牌带合法 `nickname_rev` 时给出。换成测试账户时不给。守卫把它挂在请求上，语音握手只取 `user.id`。这样 `PATCH` 里「能不能外调」只看有没有 `account`，测试账户拿不到，不靠某个 `if` 记得判断。另外写入语句都带 `is_test = false`。

`nickname_rev` 只认 0 到 2147483647 的整数。**没有这一项和等于 0 是两回事**：没有表示登录服务还是旧版，整套功能关闭；把它当 0 会去调一个不存在的接口。

### D2 三种条件写入

都带 `status = 1 AND is_test = false`，注销清理和本功能谁先谁后都不会把昵称写回已注销的资料。

| 场景 | 附加条件 | 为什么 |
|---|---|---|
| 令牌次数更高 | `nickname_rev < 新值` | 只往大写，旧令牌和并发请求无效 |
| 保存登录服务返回值（`PATCH` 和对齐） | `nickname_rev < 返回值`（和上一行是同一个写入） | 对齐不等回复，它的回复可能晚于改名的回复；不更大就不存，`PATCH` 仍算成功（多半是新令牌已经先带过来了） |
| 秘书为空、直接取令牌 | `nickname_rev = 0 AND nickname IS NULL` | 不盖掉刚在别处填的 |

只有 `claim > 库里的值` 时才写，平常请求不多任何查询。写完（不管有没有改到行）重读一次资料：App 回到前台会同时发几个请求，没抢到写入的那个也要返回新昵称。

放弃用 `repo.save` 整行写回：会把并发修改的其他字段盖掉。

### D3 对齐放在会话解析里，发出去不等

放在查完 `status` 之后、换测试账户之前，作用于本人资料。调接口的那一支不 `await`，错误在内部吞掉只记日志（不记昵称和令牌）。原请求的延迟为 0，比「最多等 2 秒」更好；代价是本次响应里还是秘书原来的昵称，这正是要保留的值，只有 `applied: false` 时要下一次请求才看到账号的新值。「秘书为空、取令牌」只写本地，同步做。

重复外调：进程内一个 `Map<用户编号, 下次允许的时间>`，发出前同步写入（单线程，先查后写不会交错）。失败记 1 分钟后，400 记为永不。两个任务并存时（只在发版期间）最多各调一次，`ifRev: 0` 保证第二次是 `applied: false`、拿回同一个结果，无害，所以不做跨任务的锁。

400「不再重试」只存在内存里，重启后每人最多再试一次。放弃加一列或把次数记成 -1：前者为一个几乎不会发生的情况加字段；后者会让「令牌次数 0 大于库里 -1」成立，把账号昵称盖到秘书上，正好反了。

放弃用定时任务批量对齐：秘书没有用户的令牌。

### D4 `PATCH`：先调接口，成功了才写任何字段

```mermaid
sequenceDiagram
  participant C as App / 网页
  participant S as 秘书
  participant L as 登录服务
  participant D as 数据库
  C->>S: PATCH /users/me/settings {nickname}
  S->>D: 会话解析
  rect rgba(250, 204, 21, 0.3)
  alt 有 account（本人资料，令牌带 nickname_rev）
    S->>L: POST /api/auth/nickname/sync（Bearer 本人令牌，5 秒）
    alt 200
      L-->>S: {applied, nickname, nicknameRev}
      S->>D: 条件写昵称和次数，再写其他字段
      S-->>C: 200
    else 400
      S-->>C: 400（原样）
    else 超时或其他
      S-->>C: 503
    end
  else 测试账户或旧版登录服务
    S->>D: 只写本地
    S-->>C: 200
  end
  end
```

- 字段校验在前（现有的 `ValidationPipe`），秘书认为不合格的昵称不会发出去。
- 转发当前请求的 `Accept-Language`，400 的文案才是用户的语言。
- 200 但响应体看不懂（昵称不合格、次数不是非负整数）按失败处理。
- 503 带中英文文案（`i18n/messages.ts`）。网页会显示它，App 显示自己固定的「保存失败，请稍后重试」。
- 登录服务返回 401 也按「其他失败」给 503。放弃转成 401 让客户端续期：只在令牌过期不足 30 秒的缝里会遇到，再点一次就好。
- 现有的本地写昵称也改走带 `status = 1` 的条件写入：加了最多 5 秒的外部调用后，「解析之后、写入之前被注销」的窗口变大了。

### D5 对齐和 `PATCH` 撞在一起

不做互斥。登录服务那边靠 `ifRev: 0` 决定谁生效；秘书这边两次回复到达的顺序不定，靠「次数更大才存」保证晚到的旧回复盖不掉新昵称。

## 影响范围

```mermaid
flowchart LR
  App["Flutter App"] --> API
  Browser["网页"] --> API
  subgraph API["NestJS 后端"]
    Guard["common 守卫"]:::chg
    Voice["voice"]:::chg
    Session["session"]:::chg
    Sync["session/nickname-sync"]:::add
    Users["users"]:::chg
    TA["test-account"]:::same
  end
  Guard --> Session
  Voice --> Session
  Session --> Sync
  Users --> Sync
  Sync -- "POST /api/auth/nickname/sync" --> Login["curryxu.com 登录服务"]:::same
  Sync --> DB[("users.nickname_rev")]:::add
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

会话解析里改动的步骤：

```mermaid
flowchart TD
  A[验令牌] --> B{有资料?}
  B -- 没有 --> C[建资料, 一并存 nickname_rev]:::chg
  B -- 有 --> D{status = 1?}
  C --> D
  D -- 否 --> E[401]
  D -- 是 --> F{令牌带 nickname_rev?}
  F -- 否 --> I{带测试头?}
  F -- 是 --> G{比库里大, 且有昵称?}:::add
  G -- 是 --> H[条件更新后重读]:::add
  G -- 否 --> J{两边都是 0?}:::add
  J -- 是 --> K[对齐: 写本地, 或后台调接口]:::add
  J -- 否 --> I
  H --> I
  K --> I
  I -- 是 --> L[换成测试账户, 不给 account]:::chg
  I -- 否 --> M[返回本人资料和 account]:::chg
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| `users.nickname_rev`、迁移（绿） | 加列 | 1.1 |
| `session/nickname-sync`（绿） | 调接口、条件写入、节流 | 1.2 |
| `session`（黄） | 建资料存次数、跟随令牌、对齐、返回 `account` | 2.1、2.2 |
| `common` 守卫、`voice`（黄） | 适配新返回值 | 2.1 |
| `users`（黄） | 保存昵称先经过登录服务 | 3.1 |

无需界面图：网页和 App 不改。

## Risks / Trade-offs

- [调接口超时，但登录服务其实改成功了] → 秘书返回 503、本地不改；账号那边已改，用户下一个新令牌（最多约 15 分钟）让秘书跟上。「失败时两边都不变」只能保证秘书这一边，两边最终一致。
- [登录服务成功、秘书写库失败] → 同上，靠下一个令牌自愈。
- [对齐是惰性的] → 登录服务上线后，用户没打开过秘书之前账号页显示账号原来的昵称；这期间在账号页改过，就以账号的为准。
- [App 一直停在前台] → 不重取资料，切回前台或重开后才看到新昵称。
- [两边昵称规则不一致] → 账号允许而秘书不允许的昵称，秘书一直忽略。靠登录服务用同一套规则（去首尾空白后 1 到 20 个字符、无控制字符和行段分隔符）。
- [登录服务退回后再上线] → 退回期间在秘书里改的昵称只存本地；重新上线后两边次数相同（大于 0 时）不会自动对齐，要等用户再改一次。登录模块确认退回不动它的数据库，秘书的列和次数也保留。
- [新旧令牌并存] → 登录服务上线后约 15 分钟内，旧令牌（没有 `nickname_rev`）和新令牌同时在用；这期间从旧令牌客户端改的名只存在秘书（或被途中的对齐回复盖掉），两边可能一直不一致，直到下一次改名。

## Migration Plan

1. 合并后流水线先执行 `2026-12-29-nickname-rev.sql`（`ADD COLUMN IF NOT EXISTS ... NOT NULL DEFAULT 0`，旧代码不受影响），再发新镜像。
2. 此时令牌不带 `nickname_rev`，行为和现在一样，可以先观察。
3. 之后依次上线 curryxu 网页、登录服务；登录服务上线后功能自动生效。

退回：先退登录服务，再退秘书；登录服务没退时不单独退秘书。列保留不删。

## Open Questions

无（需要登录模块确认的几点不改变做法，列在汇报里；若对方答复与约定不同，回来改本文和规格）。
