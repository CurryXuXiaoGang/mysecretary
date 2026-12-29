## Context

动机见 proposal.md，行为见增量规格。现状：

- App 取值顺序是本机选择、秘书记录、系统语言（`frontend/lib/providers/language_provider.dart`）。每次启动和登录，本机和服务端不一样就 `PATCH` 上去。网页同样（`web/src/session.ts`）。
- 一次请求的语言以 `Accept-Language` 为先，没有才用 `users.language`（`backend/src/i18n/language-context.ts`）。夜间排期用 `users.language`。
- `users.language` 是 `NOT NULL DEFAULT 'zh'`，分不清选过和默认。
- 昵称已经和账号共用：`session/nickname-sync.ts`、`Session.account`（测试账户里不给）。语言照这个形状做，但没有首次对齐。
- 测试账户有自己的一行，语言是创建时从主人复制的。

## Goals / Non-Goals

**Goals:** 账号选过时各处一致；旧令牌、并发请求、晚到的回复、旧版 App 都不能让语言回退；平常的请求不多一次外部调用。

**Non-Goals:** 首次对齐、补写队列、翻译历史内容、把令牌续期改得更勤。

## Decisions

### D1 秘书存账号语言的副本，用次数判断新旧

`users` 加 `language_rev int not null default 0`。会话解析时令牌次数更大才写（条件更新：`status = 1 AND is_test = false AND language_rev < 新值`），写完重读。放弃每次请求问登录服务：多一次外部调用，登录服务挂了秘书跟着挂。放弃只让客户端读令牌：夜间排期拿不到。

建资料时 `language_rev > 0` 用令牌的语言，否则用请求语言。没带 `language_rev`（旧版登录服务，或退回了旧版）时整套关闭：资料对外报 `languageRev` 0，客户端只用本地的；`accountLanguage` 只写秘书、不动次数（测试账户里连主人那行一起写，否则下一次请求又抄回去）。重新发布后次数没变，要用户再点一次才写回账号。

调 `language/sync` 后和昵称一样：返回的次数比库里大才存。

### D2 写账号走新字段 `accountLanguage`

后端分不出旧版 App 的"启动时自动同步"和用户点击，所以用字段名区分。旧字段 `language` 只写秘书，而且只在 `language_rev = 0` 时写、不记 `setting_changed`（分不出是点的还是启动同步）：账号选过以后副本必须和账号一致，否则旧版一发，库里成了中文、令牌次数又不比库里大，夜间排期会一直用错语言。放弃按 App 版本号判断：现在请求里没有可靠的版本号。

`accountLanguage` 与 `nickname` 不许同请求（400）：两个外部调用没法一起回滚，客户端也从不这么发。

### D3 会话里单独给语言用的账号凭据

`Session.account` 在测试账户里故意不给，保证测试账户碰不到账号昵称。语言要写主人账号，另加 `Session.languageAccount = { token, ownerId }`，两种账户下都给（令牌带合法 `language_rev` 时）。放弃放宽 `account`：昵称那条结构上的保证会丢。

进测试账户时，把主人那行的 `language`、`language_rev` 抄到测试账户那行（值不同才写）。写进库而不只改返回值，是因为插件可见性、夜间排期都读库。

### D4 客户端：账号赢，本机只是缓存

```mermaid
flowchart TD
  A["取到资料"]:::chg --> B{"languageRev > 0？"}:::add
  B -- 是 --> C{"正在保存，或次数比见过的小？"}:::add
  C -- 是 --> X["忽略服务端语言"]:::add
  C -- 否 --> D["用账号语言并记到本机"]:::add
  B -- 否 --> E["本机记的 → 秘书记录 → 系统语言"]:::chg
  F["用户点语言"]:::chg --> G["立即切换，记到本机"]:::same
  G --> H["PATCH accountLanguage，失败不补"]:::chg
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

- 客户端在内存里记见过的最大次数，换账户或退出时清掉。这样"先发后到"的旧资料盖不回来。
- 本机键沿用现有的（App `appLanguage`、网页 `lang`），不清。
- 网页设置页是下拉框，重选当前项不会触发。账号没选过、又想把当前语言记进账号时，切到另一种再切回来即可；不为此改控件。
- 使用统计：只有用户点选且值变了才记 `setting_changed: language`。

### D5 后端流程

```mermaid
sequenceDiagram
  participant C as App / 网页
  participant S as 秘书
  participant L as 登录服务
  participant D as 数据库
  C->>S: 任意请求（带访问令牌）
  rect rgba(250, 204, 21, 0.3)
  S->>D: 令牌次数更大则更新本人语言
  S->>D: 测试账户时抄主人的语言
  end
  C->>S: PATCH {accountLanguage}
  rect rgba(250, 204, 21, 0.3)
  S->>L: POST /api/auth/language/sync（本人令牌，5 秒）
  alt 200
    S->>D: 次数更大才写本人；测试账户同步抄过去
    S-->>C: 200
  else 400
    S-->>C: 400
  else 超时或其他
    S-->>C: 503，什么都不写
  end
  end
```

```mermaid
flowchart LR
  APP["App / 网页"]:::chg --> USERS["users"]:::chg
  GUARD["守卫 / 语音握手"]:::same --> SESSION["session"]:::chg
  SESSION --> SYNC["语言同步"]:::add
  USERS --> SYNC
  SYNC --> LOGIN["登录服务 language/sync"]:::same
  SESSION --> DB[("users.language_rev")]:::add
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| `users.language_rev`（绿） | 新列 | 1.1 |
| 语言同步（绿） | 调登录服务、条件写入；放 `session/`，和昵称同步并列 | 1.2 |
| `session`（黄） | 跟随账号、建资料、测试账户抄主人、`languageAccount` | 2.1、2.2 |
| `users`（黄） | `accountLanguage`、旧字段条件写、返回 `languageRev` | 3.1 |
| App / 网页（黄） | 取值顺序、缓存、写入时机 | 4.1、5.1 |

界面的控件、布局、文案都不变，不画线框。

## 退出登录后显示什么语言（主人定了 A）

| | A. App 保留最后一次的语言（建议） | B. 回到系统语言（和主页一致） |
|---|---|---|
| 看到什么 | 退出后登录页语言不变 | 系统是中文、账号是 English 时，退出后登录页变回中文 |
| 理由 | 手机是个人设备，退出多半还是本人再登；现有规格写明"选过之后不再随系统变化"；不用改代码 | 主页是浏览器，可能是别人的电脑，退出不该留下上一个人的设置；各站行为一致 |
| 代价 | 和主页不一样；同一台手机换账号、且新账号没选过时，看到上一个账号的语言 | 要清本机缓存，还得区分"账号带来的"和"自己在这台手机上点的"，否则账号没选过的人每次退出都丢掉选择 |

主人 2026-12-29 定为 A（App 保留最后一次的语言），秘书网页版同样。同时确认：账号选过语言后，旧字段 `language` 直接忽略（D2）。

## 已定的待定项

| 项 | 结论 |
|---|---|
| 测试账户 | 跟主人的语言，写到主人账号（主页侧同意，约定里写明和昵称不同） |
| 旧版 App 保护 | 做（D2） |
| 断网时点的切换 | 不补写，和主页一致 |

## Risks / Trade-offs

- [账号赢以后，断网时的选择会丢] → 接受；补写会用几天前的点击盖掉后来在主页的选择。
- [主页改了、当晚没打开过秘书，夜间排期仍用旧语言] → 接受，和昵称一样。
- [App 最多晚约 15 分钟跟上] → 接受。
- [旧版 App 本机点过语言的，界面永远是它自己的] → 账号不受影响；发版当天把手机上的两个安装都换掉。
- [与旧文档不一致] `user/language` 现在写本机优先、启动时不一致就同步；本变更推翻。`auth/test-account` 写测试账户语言只在创建时取自发起者；之后改为一直跟着。

## Migration Plan

1. 登录服务和约定先上线（含迁移、隐私政策措辞）。
2. 秘书合并部署：迁移、后端、网页。
3. App 发新版，主人换掉手机上的旧版。
4. 账号没选过的话，主人在任一处选一次。

退回：后端和网页回退即可，`language_rev` 列留着无害；回退后账号语言不再被读写。

## Open Questions

无。
