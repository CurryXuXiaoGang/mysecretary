## Context

飞书笔记现在用一个企业自建应用，只有本企业成员能授权。改成：每个用户在自己的飞书里一键建一个应用（两步：建应用、授权），之后和现在一样读写笔记表。

## 接口约定（网页和 App 照这一节做）

### 1. 插件详情多一个字段

`GET /api/plugins/:id` 返回里新增 `appConnect`。别的插件、以及仍用老办法连接的账户是 `null`（老办法照旧调 `connection/start`）。

```ts
appConnect: null | {
  notes: string[];         // 没连上时，按钮上方逐行显示
  buttonLabel: string;     // 主按钮文字
  disconnectNote: string;  // 断开确认框的正文，代替通用那一句
  uninstallNote: string | null; // 卸载确认框原来那句后面另起一段；还没为他建过应用是 null
  flow: Flow | null;       // 进行中或刚失败的连接；null 就只显示 notes 和按钮
}

type Flow = {
  state: 'waiting' | 'failed' | 'connected';
  step: 1 | 2;
  totalSteps: 1 | 2;          // 重新授权只有 1 步
  title: string;
  text: string;
  notice: string | null;      // 例如「上一个链接过期了，换了一个新的」
  link: string | null;        // https 且在 feishu.cn 下；给「打开飞书」和二维码用
  openLabel: string;          // 打开飞书
  checkLabel: string;         // 我做完了，查一下
  scanHint: string;           // 二维码下面的话
  expiresText: string | null; // 链接 10 分钟内有效
  retryLabel: string | null;  // 只有 failed 有
  reason: null | 'expired' | 'denied' | 'blocked' | 'approval' | 'lark' | 'scope' | 'unreachable' | 'setup';
  pollAfterMs: number | null; // 非 null：页面开着就过这么久调一次 check
}
```

所有给人看的字都由服务端按请求语言给出，两端不另写。

### 2. 两个接口

| 接口 | 做什么 | 返回 |
|---|---|---|
| `POST /api/plugins/:id/connection/app` | 用户点主按钮或 `retryLabel`。开始或接着上次的连接（链接没过期就原样返回） | `{ flow: Flow }` |
| `POST /api/plugins/:id/connection/app/check` | 轮询、回到前台、点「查一下」都调它。没有请求体 | `{ flow: Flow \| null }` |

- 没装插件返回 403（和现在一样，两端先安装再调第一个接口）；不可用或不是这种插件返回 404。
- 第一个接口按用户限频，超了返回 429。
- `check` 随便调：真正问飞书的频率由服务端按飞书给的间隔管。
- `DELETE /api/plugins/:id/connection` 照旧，进行中的连接也一起删。
- 旧接口 `POST …/connection/start` 对走新办法的账户返回 400（没连上和需要重新连接都一样），`message` 按请求语言是「请把 App 更新到最新版本，再连接飞书 / Update the app to the latest version, then connect Feishu.」。

### 3. 两端各种情况显示什么

| 情况 | 显示 |
|---|---|
| `appConnect` 为 null | 和现在完全一样 |
| 没连上，`flow` 为 null | `notes` + 主按钮 `buttonLabel`（需要重新连接时原来的警示语照旧） |
| `waiting` | 卡片：进度条（`totalSteps` 段，亮 `step` 段）、`title`、`text`、`notice`；有 `link` 时「打开飞书」按钮和 `expiresText`；次按钮 `checkLabel`。电脑网页另在卡片里放 `link` 的二维码和 `scanHint`；手机网页和 App 不放。不显示 `notes` 和主按钮 |
| `failed` | 卡片：`title`、`text`、按钮 `retryLabel`（调第一个接口） |
| `connected` | 重新取详情和列表，显示已连接的样子 |

- 打开飞书：网页用新标签页（`<a target="_blank">`），App 用系统浏览器或飞书（`externalApplication`）。打开前两端都再核对一次是 https 且主机名是 feishu.cn 或它的子域名。
- 轮询：进详情页时 `flow.pollAfterMs` 非 null 就开始；页面不可见或 App 在后台时停；回到前台立即调一次；离开页面停。`check` 请求失败（没网、5xx）保留当前卡片，过 5 秒再试。
- 断开确认框正文用 `disconnectNote`（有它时）。
- 卸载确认框：`uninstallNote` 非 null 时在原来的话后面另起一段显示。没连上、但第 1 步已经建好应用的，照样给。

### 4. 文字

主按钮：「同意并连接飞书 / Agree and connect Feishu」；重新授权时「重新授权飞书 / Reauthorize Feishu」。

`notes`（首次连接）：

1. 接下来会在你自己的飞书里建一个只给你用的应用，在飞书里点两次确认。我们加密保存这个应用的密钥。 / This creates an app in your own Feishu, just for you; you confirm twice in Feishu. We store the app's secret encrypted.
2. 以后断开连接，我们会删掉密钥；飞书里的那个应用要你自己删。 / If you disconnect later, we delete the secret. You delete the app in Feishu yourself.
3. 飞书的授权页会写可以读写全部多维表格，我们只用自己建的那张笔记表。 / Feishu will say the app can read and write all your Bases. We only use the notes Base we create.
4. 豆包账号、开了应用审批的公司账号，可能连不上。 / Doubao accounts, and companies that review apps, may not be able to connect.

`notes`（重新授权）只有第 3 条。

`disconnectNote`：断开后秘书不能再读写你的飞书笔记，记下的笔记不会删。我们会删掉保存的密钥，并通知飞书取消授权，偶尔可能通知不到。飞书里为你建的应用「我的秘书」，要你自己去删。 / After disconnecting, your assistant can no longer read or write your Feishu notes. Your notes stay. We delete the saved secret and tell Feishu to revoke access, which occasionally may not get through. Delete the app we created for you in Feishu yourself.

`uninstallNote`：已经拿到应用编号时「飞书里为你建的应用「我的秘书」不会跟着删，要你自己去删。 / The app we created for you in Feishu isn't removed. Delete it there yourself.」；还在第 1 步时「如果你已经在飞书里点过确认，那里会有一个应用「我的秘书」，要你自己去删。 / If you already confirmed in Feishu, there is an app we created there. Delete it yourself.」

按钮和提示：再试一次 / Try again（`setup`、`unreachable` 两种失败用它，不用「重新开始」）；打开飞书 / Open Feishu；我做完了，查一下 / I'm done, check now；用手机飞书扫一扫 / Scan with Feishu on your phone；链接 {n} 分钟内有效 / Link valid for {n} minutes；重新开始 / Start over；已经批准了，继续 / Approved, continue。

`waiting` 的标题和说明：

| 情况 | title | text |
|---|---|---|
| 第 1 步 | 第 1 步：在飞书里创建应用 / Step 1: Create the app in Feishu | 打开飞书点确认，什么都不用填。做完切回这里。 / Open Feishu and confirm. Nothing to fill in. Then come back here. |
| 第 2 步 | 第 2 步：允许读写笔记表 / Step 2: Allow access to your notes | 应用建好了。再打开飞书，点一次同意。 / The app is ready. Open Feishu once more and agree. |
| 重新授权 | 重新授权飞书 / Reauthorize Feishu | 打开飞书，点一次同意。做完切回这里。 / Open Feishu and agree once. Then come back here. |

`notice`：上一个链接过期了，换了一个新的 / The last link expired, so here is a new one；原来的应用在飞书里找不到了，要重新建一个 / The old app is gone from Feishu, so we need a new one。

`failed`：

| reason | title | text | retryLabel |
|---|---|---|---|
| expired | 链接过期了 / The link expired | 没有等到你在飞书里确认。重新开始就会给新链接。 / We didn't get your confirmation in time. Start over for a new link. | 重新开始 |
| denied | 你点了拒绝 / You declined | 没有连接。想连的话重新开始，在飞书里点同意。 / Nothing was connected. Start over and agree in Feishu. | 重新开始 |
| blocked | 飞书不让这个账号用 / Feishu blocks this account | 飞书的安全策略拦住了这个账号（豆包账号常见）。换一个飞书账号，或者在飞书里免费建一个团队、切到那个团队后再试。 / Feishu's security policy blocks this account (common with Doubao accounts). Use another Feishu account, or create a free team in Feishu, switch to it and try again. | 重新开始 |
| approval | 等公司管理员批准 / Waiting for your admin | 你们公司要审批新应用。请管理员批准「我的秘书」，批准后回来接着走。 / Your company reviews new apps. Ask an admin to approve the new app, then come back and continue. | 已经批准了，继续 |
| lark | 暂不支持 Lark 国际版 / Lark isn't supported yet | 请用飞书账号连接。 / Please connect with a Feishu account. | 重新开始 |
| scope | 没有拿到需要的权限 / Missing permission | 需要「读写多维表格」和保持登录两项权限。重新开始，在飞书里全部同意。 / We need access to Bases and to stay signed in. Start over and agree to both. | 重新开始 |
| unreachable | 现在连不上飞书 / Can't reach Feishu | 是网络问题，过一会儿再试。 / This is a network problem. Try again shortly. | 重新开始 |
| setup | 没建成笔记表 / Couldn't create the notes Base | 授权成功了，但在飞书里建笔记表失败。过几分钟再试，不用重新建应用。 / Authorized, but creating the notes Base failed. Try again in a few minutes. You won't need a new app. | 重新开始 |

插件说明同时改：「它会」加「在你的飞书里建一个只给你用的应用」；「它碰不到」里「你飞书里的其他文档和表格」改为「你飞书里多维表格以外的文档、消息和日历」。这些都来自详情接口，两端不用改。

### 5. 假飞书

`backend/src/plugins/testing/fake-feishu.ts`，走查用法在文件开头。链接仍是 feishu.cn 的样子，走查时用它的控制接口让某一步通过或失败。

## Decisions

### 后端改到哪

```mermaid
flowchart LR
  web[网页] --> api
  app[手机 App] --> api
  subgraph plugins[插件模块]
    api[插件接口]:::chg --> flow[两步连接与夜里续期]:::add
    api --> conn[账号连接：续期、断开]:::chg
    notes[飞书笔记插件]:::chg --> conn
    flow --> fc[设备码与令牌请求]:::add
  end
  flow --> db[(数据库：进行中的连接表、连接表两列)]:::add
  fc --> feishu[飞书]:::same
  users[注销、清空测试数据]:::chg --> db
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

```mermaid
sequenceDiagram
  participant P as 页面
  participant S as 后端
  participant F as 飞书
  rect rgba(250, 204, 21, 0.3)
  P->>S: 开始连接
  S->>F: 开始建应用
  P->>S: check（轮询）
  S->>F: 问第 1 步结果
  F-->>S: 应用编号和密钥
  S->>F: 要第 2 步链接
  S-->>P: 第 2 步
  P->>S: check
  S->>F: 问授权结果
  F-->>S: 令牌
  S->>F: 建笔记表
  S-->>P: 已连接
  end
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| 插件接口 | 详情加 `appConnect`；两个新接口；旧接口让旧 App 提示更新 | 2.1 |
| 两步连接与夜里续期 | 状态机、限频、每天续快到期的、清没连完的 | 2.2、2.4 |
| 设备码与令牌请求 | 按实测过的格式发请求，归类错误 | 2.3 |
| 账号连接 | 续期带用户自己的应用；网络错不清令牌；断开撤销 | 2.4、2.5 |
| 飞书笔记插件 | 名单支持 `"*"`；只要有 `plugins.token_keys` 就登记；说明改准 | 2.6 |
| 数据库、注销、清空 | 新表、两列；清理范围 | 2.7 |

### 存什么

- 进行中的连接单独一张表 `plugin_app_flows`（每人每插件一行），连上后删掉这一行；`plugin_connections` 只加 `app_id`、`app_secret_enc` 两列。放弃把进行状态塞进连接表：没连上时连接表里没有行，抽屉和列表的状态不用改。
- `app_id` 非空表示走新办法；`app_id` 非空而 `app_secret_enc` 为空表示这个应用不能再用，下次要重新建，但仍知道飞书里留着一个应用。
- open_id、租户信息不存。设备码、应用密钥、令牌用现有 `TokenCrypto` 加密。链接 10 到 60 分钟过期，明文存。

### 轮询与并发

- 开始和查询用同一种认领：一条带条件的更新把 `next_poll_at` 推后 60 秒，认领到的才发请求，办完放回一个轮询间隔；不在发请求时占着数据库锁。建表这 7 秒多里别人插不进来。
- 每开始一次换一个 `run_id`。迟到的回答对不上就什么都不写；授权回答到手才发现已经断开的，撤销掉。
- 授权拿到令牌后先落库再建表，中途断了下一次 `check` 接着建。落连接时确认进行中的行还在，用户已经断开的就不写。
- 续期沿用现有的行锁事务，夜里续期和用时续期走同一段；锁内再判断一次还要不要续，所以两个实例只续一次。飞书返回 5xx、超时、连不上都不改状态。

### 老连接

`app_id` 为空且状态是已连接的，一切照旧（全局应用、原接口）。它一旦需要重新连接或被断开，就走两步；笔记表位置还在，新应用能访问原表就接着用。放弃「失效后仍走全局应用」：那个应用只对一个企业有效，留两条重新连接的路没有好处。

### 夜里续期

每天 03:00（上海时间）一次，不在启动时补跑。只挑：已安装、状态已连接、账户未注销、续期凭证剩不到 4 天的。20 个一批，批间停 1 秒，总共最多跑 15 分钟，逐个续，失败和没轮到的第二天还会挑到。多个实例同时跑时，行锁里看到别人刚续过就跳过。

**开放前要做**：现在续期在行锁事务里等飞书（最多 10 秒），占着一个数据库连接。只有几个用户时没问题，开放给很多人之前改成先认领、事务外请求、再落库。

### 撤销授权

断开和卸载都尽力撤销一次（卸载在事务提交之后），失败不影响操作。注销账号和清空测试账户只删我们存的东西，不通知飞书。

### 发布窗口

迁移只加可空列和新表，旧镜像照常读写。发布那几分钟里新镜像建出来的连接，旧镜像碰不到续期（访问凭证有 2 小时）。

### 建表失败不建第二个应用、尽量不建第二张表

- 应用和令牌留在进行中的行里，重新开始直接建表；令牌过期才回到授权。
- 多维表格建成、数据表没建成：记下多维表格编号，重试只补数据表（先查有没有同名的）。
- **取舍**：建多维表格的请求超时或 5xx 时，无法知道飞书那边建没建（我们的权限不能按名字查云空间）。5 分钟内不再建；之后再建，用户飞书里可能留一张空的同名表格。

### 换了飞书账号

走新应用连接、且还记着旧的笔记表时，先查一次旧表还能不能访问；不存在或没权限就新建，否则接着用。

## Risks / Trade-offs

- 「等管理员批准」飞书返回什么没有实测过，按应用没启用、无使用权限和「审批/审核」字样归类。
- 一键建应用的接口不在公开文档目录里，以后可能变。

## Migration Plan

发布流水线先执行 `backend/migrations/2027-01-06-feishu-own-app.sql`（只建表加列）。老连接不动。回退到旧镜像时，走新办法连上的账户会续期失败并提示重新连接。
