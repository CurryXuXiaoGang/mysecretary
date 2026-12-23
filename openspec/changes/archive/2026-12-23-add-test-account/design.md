## Context

动机和范围见 [proposal.md](proposal.md)，行为要求见 `specs/` 下的四份新规格和七份修改规格。这里只写做法。下面的现状都已对照代码核实：

- **没有角色或管理员。** 唯一"只给特定几个人"的先例是飞书笔记：`feishu_notes.allowed_user_ids` 写在配置里，`PluginRegistry.availableTo(userId)` 调到插件的 `isAvailableTo(userId)`，只拿到一个编号字符串（`backend/src/plugins/plugin-registry.ts`、`feishu-notes.provider.ts`）。
- **会话规则把无邮箱账户一律判为失效。** `isSessionRevoked`（`backend/src/auth/session.util.ts`）在 `JwtStrategy.validate` 和 `AuthService.refreshTokens` 里都被调用。
- **清空有现成的底子。** `AccountPurgeService`（`backend/src/users/account-purge.service.ts`）有一份按用户整表清理的表清单 `PERSONAL_TABLES`，04:00 有一个补扫定时任务；清单里**包含** `plugin_connections` 和 `plugin_feishu_notes_targets`。注销时还会把 `users` 置为已注销、抹掉资料，这两件事测试账户都不能做。
- **飞书连接和笔记表位置的生命周期。** 卸载插件会删连接和表位置（`PluginInstallationsService.uninstall` 加飞书的 `onUninstall`）；安装只是插入一行，和连接无关。所以清空如果用直接删行的方式、不走卸载，连接和表位置就能保留。
- **客户端令牌只有一对 key**（`access_token`、`refresh_token`，`FlutterSecureStorage`）。`ApiService.logout()` 是 `deleteAll()`，刷新令牌被拒绝时也会调它。
- **系统日历和本地通知是按手机算的，不按用户算。** 同步和调度的入口集中在 `CalendarNotifier`（`calendar_provider.dart` 的两个注入函数，调用点在 131 行和 259 行）和 `ReminderStatusNotifier`（`task_reminder_provider.dart:44`）。「任务提醒」开关存在 `SharedPreferences`，不上传服务端。
- **所有用户相关的 Provider 都是全局单例**（`main.dart` 里手工创建的 `ProviderContainer`），登出时不重置，靠各页面进入时刷新。聊天页确实在 `initState` 里 `loadHistory(refresh: true)`，日历、点数、插件没有这个保证。
- **路由**：`/chat`、`/calendar`、`/settings` 在 `ShellRoute` 的 `MainScaffold` 里；`/billing`、`/task/:id`、`/plugin*` 等是 `ShellRoute` 之外的路由。`MaterialApp.router` 已经有一个 `builder`（`PendingTaskOpener`）。
- **提示词有黄金文件测试**，系统提示词第 6 条写着「系统日历会自动同步」。

## Goals / Non-Goals

**Goals:**

- 测试账户进得去、出得来、清得掉，而且不给任何别的人留下进入它的路。
- 测试模式下，作者手机上真实的系统日历和本地通知不被动到。
- 清空尽量复用注销已有的清单，不另维护一份表名。

**Non-Goals:**

- 不在代码里区分「是谁清空的」「为什么清空的」，不记审计日志。
- 不支持多个测试账户、不支持按主人隔离。
- 不改插件框架的公共规格（它们还在进行中的变更里）。
- 不做测试数据的导入或预置脚本（比如一键生成示例任务）。

## Decisions

### D1：测试账户是 `users` 表里带 `is_test` 标记的一行

新增列 `is_test boolean NOT NULL DEFAULT false`，再建一个部分唯一索引（只在 `is_test` 为真时生效），数据库层面保证全库至多一行。第一次切换时创建，并发创建靠这个索引兜底：冲突方重新读取已有的那一行，不报错。

- **放弃：造一个假邮箱。** 找回密码会往不存在的地址发信，也会让「没有邮箱的账户一律失效」这条规则看起来没变，实际靠假邮箱绕过去，更难读。
- **放弃：独立的测试库或数据库 schema。** 要多一套连接和迁移，对一个人用的功能太重；而且「订单、点数、插件连接」这些表要么复制要么跨库。
- **放弃：按主人各建一个。** 现在名单里就一两个人，共用一个够了，真要分再加 `owner_id`。

### D2：入口名单放在配置里，不加数据库角色列

`test_account.owner_user_ids` 和飞书笔记的名单同形（用户编号，字符串或数字都认），改名单只需改线上配置并重启。

- **放弃：`users.is_owner` 列。** 要手工改库，库里的值也看不见谁加的；配置项能和其他运维动作一起走部署流程。
- **放弃：复用 `feishu_notes.allowed_user_ids`。** 两个名单管的是两件事，复用会让「能记飞书笔记」顺带获得「能进测试账户」。

### D3：会话例外写在判断函数里，按 `is_test` 放行

`isSessionRevoked` 里「无邮箱即失效」那一条加一个例外：`is_test` 为真的账户不适用。`status` 必须为 `1` 仍然检查。因为测试账户没有密码，`password_updated_at` 永远为空，第三条不会触发。登录接口按邮箱找人，测试账户没有邮箱，永远匹配不到。

这样测试账户的令牌就是普通的 JWT（`sub` 是它的编号），不需要特殊声明，也不需要新的守卫。

### D4：「数据只留一天」是整号清空，不是逐行过期

逐行按时间删，会让月、周计划比日任务先消失（它们更早创建），留下残缺的数据。整号清空的好处是总是回到一个一致的初始状态。

清空 = `PERSONAL_TABLES` 里的所有表，**减去** `plugin_connections` 和 `plugin_feishu_notes_targets`，再加一次资料恢复和点数恢复。把清单抽成共用的常量或函数，注销用全表，测试账户用「全表减保留项」，这样以后新增个人数据表，两处自动同步。

- **放弃：直接调 `purgeUser`。** 它会把账户置为已注销、抹昵称和头像，测试账户必须保持 `status=1`。
- **放弃：逐表单独写一份测试账户清单。** 新增表时容易只改一处，漏清测试账户的数据。

### D5：保留飞书连接和笔记表位置

清空如果把连接也删了，每天要重新走一遍飞书授权，重连后因为表位置没了又会在作者的飞书里新建一张笔记表，旧表留在原地，每天多一张孤儿表。所以保留这两张表。代价是测试账户的飞书笔记表会一直累积，作者偶尔在飞书里手动清；服务端的数据仍然是干净的。插件安装记录照清，这样「安装插件」的流程每天能重新测。

### D6：三种触发方式，按钮是设计时多加的

要求里只有「跟它说清理数据」。设计时发现一个死锁：测试账户的点数是真扣的，用完以后聊天在发送前就被点数检查拦住，这时再说「清理数据」根本到不了工具。所以多加了「我的」页的「清空测试数据」按钮和 `POST /test-account/reset`，它不经过聊天、不检查点数。聊天里说「清理数据」仍然是主要方式，如果你不想要按钮，删掉任务 5.5 里的那一行和 3.3 即可，规格里对应的两条要求一并删。

定时、聊天工具、按钮三条路最后都调用同一个清空服务，行为一致。

### D7：点数恢复到新用户的初始值，不绕过计费

测试账户的聊天走和所有人一样的点数检查和扣点，这样「余额不足」「点数不够」的界面也能测。清空时把余额设回初始值，记一条 `test_account_reset` 流水（差额可正可负，为零不记）。初始值抽成常量，注册赠点和这里共用，避免数字漂移。

### D8：令牌另存在客户端本地，切回不联网

切换成功后，客户端把 `access_token`、`refresh_token` 复制到 `owner_access_token`、`owner_refresh_token`（先写另存的，再覆盖当前的，中途崩溃不会丢我的令牌），再写入测试令牌。切回时反过来。所有读取令牌的地方（请求拦截器、语音 WebSocket、刷新）仍然只读 `access_token`、`refresh_token`，一处都不用改。

测试会话失效（刷新被拒）时，刷新失败分支不再无条件 `deleteAll()`：存在另存令牌时，先换回我的令牌，再通知界面回到我的账户。

- **放弃：服务端冒充令牌（令牌里带 `actor`，切回时服务端换发）。** 切回要联网，令牌多一个声明，规格里「令牌只有三个声明」要改。
- **放弃：测试令牌单独存一份，当前令牌不动。** 所有读令牌的地方都要先判断模式，漏一处就会用错账户。

```
secure storage            我的账户（平时）     测试模式          切回之后
access_token / refresh     我的令牌            测试令牌          我的令牌
owner_access / owner_refresh   （没有）        我的令牌          （删除）
```

### D9：测试模式用一个内存里的开关关掉三个出口

在 `ApiService` 旁边放一个测试模式的内存布尔，由登录态变化时写入（`GET /users/me` 的 `isTestAccount` 为准，切换和切回时也同步写）。三个出口各问一次：

1. `CalendarNotifier` 里写系统日历的那次调用（`calendar_provider.dart:131`）；
2. `CalendarNotifier` 里重排通知的那次调用（`calendar_provider.dart:259`）；
3. `ReminderStatusNotifier` 的开关路径（`task_reminder_provider.dart:44`），以及「我的」页对应两行直接不渲染。

三个出口是最小面：不改 `CalendarService` 和 `TaskReminderScheduler` 本身，也就不会影响它们的测试。切换动作自己不调用清除通知的 `clearAll`，这是和「退出登录」的区别。

- **放弃：切换时清通知、切回后重新同步。** 这是你选的另一条路的反面：真实提醒在测试期间会丢。

### D10：`sync_calendar` 工具按账户类型如实回答，不改提示词

提示词第 6 条会让模型在用户问起日历同步时调用 `sync_calendar`。保持提示词逐字不变，只让工具对测试账户返回「测试账户不写系统日历、不发通知」，模型看到工具结果就会如实转述。模型没调工具、主动说「已同步」的情况拦不住，概率低，接受。

- **放弃：为测试账户追加提示词小节。** 页面上下文的小节就是这样做的，但这里要改的只有一句话，不值得多一套提示词拼接和黄金文件。

### D11：插件可见性按主人名单派生，不手填测试账户编号

测试账户能看到的插件 = 主人名单里至少有一个人能看到的插件。做法是 `PluginRegistry.availableTo` 多收一个「是不是测试账户」，是的话对每个有 `isAvailableTo` 的插件，在主人名单里逐个问一遍，任一个为真就放行。`PluginUserContext` 同时带上 `isTestAccount`，给飞书写入用。

- **放弃：把测试账户的编号手填进飞书名单。** 编号要先建出账户才知道，要改线上配置、重启，一个环节出错就看不到插件；重建账户后编号还会变。
- **放弃：测试账户对所有按名单的插件无条件放行。** 飞书笔记在没配名单（对所有人关闭）时，测试账户也会看到一个用不了的插件，和「没配就关闭」的约定冲突。

### D12：飞书笔记前缀加在标题上，在写入的汇合点加

聊天的 `add_note` 和插件页的添加都走同一个 `writeNote`。在 `writeNote` 入口根据 `isTestAccount` 给 `title` 加「【测试账户添加】」，两条路径一次覆盖；返回的卡片用的是加前缀之后的标题，所以聊天卡片和飞书里一致。内容、标签、来源不动。前缀是写进数据的固定中文，不走多语言。

- **放弃：前缀加在内容里。** 标题是飞书表里最显眼的一列，搜索结果和列表都先显示它。
- **放弃：测试账户用另一张表名。** 作者没有提这个要求，而且建表逻辑在进行中的变更里。

### D13：横条放在 `MaterialApp.router` 的 `builder` 里

现有的 `builder` 已经包了一层 `PendingTaskOpener`，在它外面再包一层：`Column[横条, Expanded(child)]`，横条自己处理状态栏的顶部安全区，下面的页面用 `MediaQuery.removePadding(removeTop: true)` 去掉重复的顶部内边距。这样横条同时覆盖 `ShellRoute` 内外的所有页面，包括充值页、任务详情页。

- **放弃：放在 `MainScaffold`。** 它只包三个标签页，二级页看不到横条，忘了自己在测试账户里的风险就是这个功能要防的。

### D14：切换和清空之后用失效 Provider 的方式重置状态

切换、切回、清空成功之后，对聊天、日历、点数、插件列表这几个 Provider 调用失效，下次读取时按新账户重新构建；插件页是 `autoDispose` 的家族，不用管。具体失效哪几个，实现时对 `frontend/lib/providers/` 下所有 `StateNotifierProvider` 逐个判断（语言和提醒状态是设备级的，不重置），判断结果写进任务 5.3 的测试里。

- **放弃：销毁并重建整个 `ProviderContainer`。** 容器是在 `main()` 里手工创建的，连着 `ApiService` 的会话失效回调和通知初始化，重建要把这些接线全部重做一遍。

## 影响范围（后端）

黄色 = 修改，绿色 = 新增，灰色 = 相关但不改。

```mermaid
flowchart LR
  App["Flutter App"] --> ALB["ALB"] --> API
  subgraph API["NestJS 后端"]
    ta["test-account<br/>切换 / 清空 / 04:00 定时 / 工具所用服务"]:::add
    auth["auth<br/>会话判断：测试账户无邮箱放行"]:::chg
    users["users<br/>/users/me 两个标记；注销拒绝；清单共用"]:::chg
    chat["chat<br/>reset_test_account 工具；sync_calendar 实话；声称办好检查"]:::chg
    batch["batch-compute<br/>跳过测试账户"]:::chg
    billing["billing<br/>初始点数常量；test_account_reset 流水"]:::chg
    plugins["plugins<br/>可见性；上下文带 isTestAccount；飞书标题前缀"]:::chg
    tasks["tasks"]:::same
    legal["legal"]:::same
    feedback["feedback"]:::same
  end
  API --> DB[("PostgreSQL<br/>users.is_test + 唯一索引")]:::chg
  ta --> auth
  ta --> users
  ta --> billing
  chat --> ta
  plugins --> ta
  batch --> DB
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

`ta → auth` 是借用签发令牌；`ta → users` 是借用共用的个人数据表清单；`ta → billing` 是恢复点数；`chat → ta` 是工具调用清空；`plugins → ta` 是读主人名单。没有反向依赖，不会形成环。

### 时序：切换到测试账户

```mermaid
sequenceDiagram
  participant App as Flutter App
  participant TA as test-account
  participant Auth as auth
  participant DB as PostgreSQL
  App->>TA: POST /test-account/switch（我的令牌）
  rect rgba(250, 204, 21, 0.3)
    TA->>TA: 调用者在 test_account.owner_user_ids 里，且自己不是测试账户
    TA->>DB: 取 is_test 行，没有就创建并给初始点数（唯一索引兜底）
    TA->>Auth: 签发测试账户的访问令牌和刷新令牌
    TA-->>App: 200 令牌 + 用户资料（isTestAccount: true）
  end
  rect rgba(250, 204, 21, 0.3)
    Note over App: 先另存我的令牌，再换上测试令牌，失效聊天/日历/点数/插件状态，进入 /chat
  end
  App->>Auth: 之后的请求带测试令牌
  rect rgba(250, 204, 21, 0.3)
    Auth->>DB: 校验：is_test 且 status=1 → 放行（无邮箱例外）
  end
```

### 流程：清空

```mermaid
flowchart TD
  T1["每天 04:00 定时"]:::add --> R
  T2["聊天里 reset_test_account 工具"]:::add --> R
  T3["POST /test-account/reset（仅测试账户）"]:::add --> R
  R["同一个事务"]:::add --> A["删除个人数据表里该账户的行<br/>（共用清单减去保留项）"]:::add
  A --> B["恢复资料：昵称、秘书名字、头像、习惯、问候和作息时段、朗读开关"]:::add
  B --> C["点数恢复到初始值，差额不为零则记 test_account_reset 流水"]:::add
  C --> K["保留：飞书连接、笔记表位置、订单、已有点数流水、时区、语言、协议同意记录"]:::same
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

聊天里触发时，清空发生在一轮回复的中间：本轮用户消息和之前的聊天一起被删，随后保存的助手回复成为聊天里唯一的一条。实现要核对这之后保存回复、记点数不会因为消息已被删而报错，见任务 3.7。

### 改动点清单（后端）

| 位置 | 改什么 | 任务 |
|---|---|---|
| `backend/migrations/2026-12-22-test-account.sql`、`users` 实体 | 加 `is_test` 列和部分唯一索引（新增） | 1.1、1.2 |
| 配置 `test_account.owner_user_ids` 及读取 | 新增名单读取，数字和字符串都认（新增） | 1.3 |
| `billing` 的新用户赠点 | 抽成常量，清空共用（修改） | 1.4 |
| `test-account` 模块 | 新模块：懒创建、切换接口、清空服务、定时、聊天工具所用的服务（新增） | 2.1、2.2、3.2、3.3、3.4 |
| `auth` 的会话判断 | 测试账户无邮箱放行；刷新同样（修改） | 2.3 |
| `users` 的 `/users/me`、注销 | 多两个字段；注销对测试账户 403（修改） | 2.4 |
| `users` 的个人数据表清单 | 抽成共用，注销和测试账户清空各自取用（修改） | 3.1 |
| `chat` 的工具目录 | 测试账户多 `reset_test_account`；`sync_calendar` 返回按账户类型区分（修改） | 3.5 |
| `chat` 的声称办好检查 | 认「已清理」等说法，`reset_test_account` 算修改类工具（修改） | 3.6 |
| `batch-compute` 的用户选择 | 排除 `is_test`（修改） | 4.1 |
| `plugins` 的注册表和上下文 | 可见性按主人名单派生；上下文带 `isTestAccount`（修改） | 4.2 |
| 飞书笔记写入 | 标题加前缀（修改） | 4.3 |
| 回归与集成测试 | 登录无法进入；清空后飞书保留；聊天中途清空 | 2.5、3.7、4.4 |

灰色的 `tasks`、`legal`、`feedback` 不改。

## 界面（前端）

### 线框：「我的」页（小改，对应 `mockups/settings.html`）

<table>
<tr><th>改前（名单内用户）</th><th>改后（名单内用户）</th></tr>
<tr><td>
<pre>
+-- 系统
| 语言                  简体中文 >
| 系统日历权限              >
| 任务提醒                 [开关]
+-- 账户
| 退出登录                  >
| 注销账户                  >
</pre>
</td><td>
<pre>
+-- 系统
| 语言                  简体中文 >
| 系统日历权限              >
| 任务提醒                 [开关]
+-- 账户
| [1 切换到测试账户          >]
| 退出登录                  >
| 注销账户                  >
</pre>
</td></tr>
</table>

<table>
<tr><th>改前（测试模式，标出要拿掉的行）</th><th>改后（测试模式）</th></tr>
<tr><td>
<pre>
+-- 系统
| 语言                  简体中文 >
| [5 系统日历权限            >]
| [5 任务提醒               开关]
+-- 账户
| [4 退出登录                >]
| [4 注销账户                >]
</pre>
</td><td>
<pre>
+-- [2 测试账户 · 每天 04:00 自动清空   切回我的账户]
+-- 系统
| 语言                  简体中文 >
| [6 测试账户不写系统日历、不发通知]
+-- 账户
| [3 切回我的账户            >]
| [3 清空测试数据            >]
</pre>
</td></tr>
</table>

1. 新增：「账户」分组最上面一行「切换到测试账户」，只有 `canUseTestAccount` 为真、且不在测试模式时显示。
2. 新增：测试模式下的顶部常驻横条，所有登录后的页面都有（见下一张线框）。
3. 新增：测试模式下「账户」分组换成「切回我的账户」和「清空测试数据」，后者先弹确认对话框。
4. 删除：测试模式下不显示「退出登录」「注销账户」（画在改前）。
5. 删除：测试模式下不显示「系统日历权限」「任务提醒」（画在改前）。
6. 新增：替代那两行的一行说明，不可点击。

### 线框：顶部横条（其他页面相同，以聊天页为例）

<table>
<tr><th>改前</th><th>改后（测试模式）</th></tr>
<tr><td>
<pre>
+-- 状态栏
| [头像] 小白  随时为您服务
|
| 聊天内容……
|
+-- 输入栏
+-- 聊天 | 日历 | 我的
</pre>
</td><td>
<pre>
+-- 状态栏
+-- [7 ! 测试账户 · 每天 04:00 自动清空  切回我的账户]
| [头像] 小白  随时为您服务
|
| 聊天内容……
|
+-- 输入栏
+-- 聊天 | 日历 | 我的
</pre>
</td></tr>
</table>

7. 新增：横条在状态栏下面、页面自己的顶栏上面，覆盖所有登录后的页面。底色 `warningSoft`，文字 `textPrimary`，图标 `warning`，右侧链接 `primary`，下边一条 1px `border`。

### 原型

`mockups/settings.html`：一个页面一个文件，上半是名单内用户的入口（编号 1），下半是测试模式（编号 2 到 6，其中 4、5 画在改前）。编号和上面线框一致，颜色、字号、圆角只用令牌表里的值，可以在页面上切到深色对照。

横条是所有页面共用的，画在「我的」页上代表；聊天页、日历页、二级页的横条完全相同，不另画原型。

## Risks / Trade-offs

- **[测试令牌泄露等于拿到一条飞书写入通道]** 测试账户保留了飞书连接，拿到它的令牌就能往作者的飞书里写笔记。→ 令牌和作者自己的令牌存放在同一个 secure storage，保护级别一样；前缀让这些笔记一眼能认出来；刷新令牌有效期和普通账户相同，需要时作者可以在飞书里撤销授权。
- **[测试账户的反馈会开成公开 Issue]** `feedback` 模块不区分账户类型，测试账户提交的反馈同样同步成公开仓库的 Issue（脱敏）。→ 不拦截，作者自己知道；以后要拦，在 `feedback` 里加一行判断。
- **[模型误调用 `reset_test_account`]** 用户只是说「清理一下明天」时可能被误判。→ 工具说明里写明只在明确要求清理、清空或重置数据时调用；它只存在于测试账户里；损失的只是测试数据，当天可以重新来过。
- **[Provider 重置漏掉一个]** 切换后某个全局 Provider 还显示上一个账户的数据。→ 任务 5.3 要逐个核对 `providers/` 下的 Provider 并为结论写测试；切换后默认落在聊天页，聊天页本来就刷新。
- **[未来新增的批处理或统计忘记排除测试账户]** → `User` 实体有 `isTest` 字段，规格里「夜间排期不处理测试账户」是这类规则的先例；新增批处理时按这个先例办。
- **[清空发生在聊天一轮中间]** 本轮用户消息被删，随后保存助手回复和记点数可能因为消息引用不存在而失败。→ 任务 3.7 专门写集成测试，必要时让工具在本轮结束之后才真正清空。
- **[两个 Fargate 任务同时在 04:00 清空]** → 清空是幂等的，事务串行化，后到的一个什么也没清到，无害。
- **[迁移先于新代码上线，回滚到旧代码]** → `is_test` 有默认值，旧代码不读它；已经创建的测试账户行在旧代码下会因无邮箱被判失效，不会出错；需要时手工删除那一行及其数据。
- **[依赖进行中的两个变更]** `plugins` 和飞书笔记的最终代码还会动。→ 任务里写明：做 4.2、4.3、3.1 前先对一遍这两个变更合并后的代码。

## Migration Plan

1. 合并 PR；流水线先执行 `2026-12-22-test-account.sql`（只加列和索引，可重复执行），再部署新镜像。云端不改 `deploy/cfn/`，没有 IAM 变化，不会触发那个 AccessDenied 的坑。
2. 在上线前，先把作者的用户编号查出来（用只读的一次性任务查库，不读库密码），再把 `test_account.owner_user_ids` 写进线上配置：先拉线上真值再改，上传命令带 `cd` 到本仓库绝对路径，避免传错旧文件丢掉其他配置项；上传后重启任务。名单没配之前，切换接口对所有人 403，入口也不显示，等于功能关闭。
3. 手机上按任务 7.2 的清单验收。
4. 回滚：回滚镜像即可。测试账户行和 `is_test` 列留着无害。

## Open Questions

- 点开属于我的任务的通知，现在设计成显示「任务不存在」。如果用起来觉得别扭，可以改成提示「这是我的账户的任务，要切回吗？」，只改客户端，不影响规格和任务拆分。

## 与旧文档或旧设计不一致的地方

- `auth/session-guard` 和 `auth/password-login` 里「没有邮箱的账户一律失效」，现在有一个例外（测试账户）。
- `notification/task-reminder` 里「同一台手机换另一个账号登录后，待发通知只属于新账号」仍然成立，但切换到测试账户不是退出再登录，不适用；测试模式下通知既不清也不排。
- `PluginRegistry.availableTo(userId)` 的签名要多一个入参，`PluginUserContext` 多一个字段。这两处在进行中的变更 `add-plugin-framework`、`add-feishu-notes-plugin` 的代码里，规格里没有写，所以不构成对规格的修改。
- 基线 `openspec/prd.md`、`openspec/arch.md`、`openspec/design.md` 要同步，见 proposal 的 Impact 和任务 6.1 到 6.3。
