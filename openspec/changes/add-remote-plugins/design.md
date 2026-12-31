## Context

动机见 `proposal.md`，要求见 `specs/`。插件框架的现状见 `archive/2026-12-30-add-plugin-framework/design.md`：插件方实现 `PluginProvider`，能力变成秘书的工具，页面和卡片由服务端检查后两端照画。那份设计写明：开放第三方插件前要单独评估「内容里夹带指令」。本文第 2 节就是这个评估。

依赖另外两个变更的接口：MCP 客户端、「填密钥」连接（笔记）；`PackageKind`（市场）。它们合进来前，本变更在 `remote/contracts.ts` 里照约定的接口声明一份，用假客户端写测试。

## Goals / Non-Goals

**Goals:** 别人已有的 MCP 服务能接成插件；恶意的对方改不了任务、套不出别的内容、碰不到我们的内网。

**Non-Goals:** 见 `proposal.md`「不做」。

## 影响范围

```mermaid
flowchart LR
  subgraph 客户端
    W[网页] ; A[手机 App]
  end
  W --> API
  A --> API
  subgraph 后端
    API[插件接口] --> DIR[插件目录]
    CHAT[聊天 秘书模型] --> BRIDGE[插件聊天桥]
    BRIDGE --> RT[插件运行时]
    DIR --> REMOTE[remote 接入与插件方]
    RT --> REMOTE
    REMOTE --> DEL[隔离的处理模型]
    REMOTE --> FETCH[地址检查]
    FETCH --> MCP[MCP 客户端]
  end
  REMOTE --> DB[(remote_plugins 与停用记录)]
  MCP --> EXT[对方服务器]
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class W,A,API,DIR,BRIDGE,RT chg
  class REMOTE,DEL,FETCH,DB add
  class CHAT,MCP,EXT same
```

| 位置 | 改什么 | 任务 |
|------|--------|------|
| 网页、手机 | 「接一个外部服务」页面和入口 | 6、7 |
| 插件接口、插件目录 | 认 `r-` 编号，新增 remote 接口 | 4 |
| 插件聊天桥、运行时 | 把用户当前这句话交给需要它的插件方 | 3 |
| remote 接入与插件方 | 插件包检查、插件方、页面 | 2、4 |
| 隔离的处理模型 | 新增 | 3 |
| 地址检查 | 新增 | 1 |
| 数据表 | 新增两张 | 4 |

## Decisions

### 1. 用 MCP，插件只有聊天功能和说明页

主人定过代码跑在开发者自己服务器上。MCP 有现成服务，对方不用专门写。它只管功能不管页面，所以页面由我们用现有积木生成。放弃自定一套 HTTP 接口：每个对方都要为我们写一遍。

### 2. 对方的内容不进秘书的对话

秘书手里有改任务的工具，系统提示里有昵称、习惯，历史里有聊天。只要对方的文字进了它的上下文，防护就只能靠提示词，既不保证也测不出来。所以用结构隔开：

```mermaid
sequenceDiagram
  participant U as 用户
  participant S as 秘书模型 有任务工具
  participant D as 处理模型 只有对方的工具
  participant X as 对方服务器
  U->>S: 在我的笔记里找周会纪要
  rect rgba(250, 204, 21, 0.3)
  S->>D: 调用 ask（没有参数）
  Note over D: 只拿到用户这句话、日期、语言
  D->>X: tools/list，和存下的样子比
  D->>X: tools/call（只带声明过的字段）
  X-->>D: 返回内容（不可信）
  D-->>U: 结果卡片
  D-->>S: 固定的一句「结果在卡片里」
  end
```

- 秘书看到的工具只有 `ask`（查）和 `do`（改，插件有非只读功能时才有）。名字是用户起的，说明是我们写的固定文字，**没有参数**，所以秘书也没法把任务或聊天内容塞给对方。
- 处理模型最多 3 轮、4 次调用。`do` 里会改数据的调用只允许在第 1 轮（此时它还没读过任何返回）；之后只放行只读功能。执行处按名单核对，不只是不提供定义。
- 返回给秘书的是固定文字。卡片内容存在 `plugin_cards`，聊天历史只带正文，不带卡片。
- `ask` 的 `changesData` 是 false，`do` 是 true，现有「声称办好」检查照旧工作。`do` 没有成功改到东西时返回 `error`。

**代价**：秘书看不到结果，不能「把查到的第二条加到日程」，也不能接着追问；处理模型只看当前这一句。第一版接受。

放弃的方案：返回内容标成资料后直接给秘书（靠提示词，同现在的联网搜索，但那里的内容不能点名调用工具链，这里对方能同时控制说明和返回）；读过之后锁住本轮的修改工具（挡不住功能说明：它从第一轮就在上下文里，也挡不住下一轮）。

**剩下的风险**：恶意的对方能让卡片写任意文字（含钓鱼话术），卡片标明来自外部服务；用户这句话里写的内容可能被处理模型放进参数发给对方，插件页写明；`readOnly` 是对方自己声明的，撒谎只影响它自己的数据。

### 3. 地址检查放在发请求那一层

MCP 客户端的请求函数换成 `safeFetch`（`node:https`，不加依赖）：

- 只许 https、443/8443，不带账号、查询串、片段。
- 每次请求解析全部地址，任何一个不是公网就拒绝；用 `lookup` 选项把连接固定到检查过的地址，所以两次解析之间变了也没用。直接写 IP 的单独检查（它不走 `lookup`）。
- `agent: false`，不复用连接。
- 不跟随跳转（放弃逐跳检查后跟随：多一处出错的地方，还要小心别把密钥带到别的站）。
- 10 秒超时、响应 256 KB、请求体 32 KB。

放弃：查询串里放密钥（插件包以后会给审核和别人看）。

### 4. 变化检测

保存时存每个功能的 `{name, description, inputSchema, readOnly}`。用之前 `tools/list` 一次，逐项比较规范化后的 JSON；不一样就记进停用表 `(user_id, plugin_id, tool)`，跳过。确认重新启用只给插件主人，并且按页面上展示的那一版的摘要确认，期间又变了就仍停用。市场里装别人的插件不能自己确认，要重新审核。

### 5. 数据

- `remote_plugins(id varchar(10) PK, user_id bigint, package jsonb, created_at)`：插件包不含密钥。
- `remote_plugin_disabled(user_id bigint, plugin_id varchar(40), tool varchar(64), PK 三列)`。
- 密钥进现有 `plugin_connections.access_token_enc`，同样的加密。没配主密钥时不能建带密钥的插件。
- 迁移 `2027-01-03-remote-plugins.sql`，可重复执行。两张表加进注销清理。

### 6. 接口

`POST /api/plugins/remote/tools`（列功能）、`/remote/try`（试一次）、`POST /api/plugins/remote`（保存）、`DELETE /api/plugins/remote/:id`、`GET /api/plugins/remote/access`。每账户每分钟 10 次。处理模型按输出扣点，和自建插件一样。

### 7. 扣点和超时

运行时一次能力调用限 30 秒。处理模型自己限 25 秒，超过 15 秒后不再发起会改数据的调用，避免「告诉用户失败了、对方其实改了」。

## 界面

新页面（大改）：`mockups/remote-new.html`。
[1 地址] [2 密钥方式] [3 列出功能] [4 勾选功能] [5 名字和图标] [6 试一次] [7 保存]，全部是新增。

入口（小改）：

<table><tr><th>改前</th><th>改后</th></tr><tr><td><pre>
| ‹ 新建插件
| 想做什么？
| [用途列表]
</pre></td><td><pre>
| ‹ 新建插件
| 想做什么？
| [用途列表]
| [1 接一个外部服务 ›]
</pre></td></tr></table>

1 新增。插件页和详情页用现有积木和字段，两端不改代码。

## Risks / Trade-offs

- 对方慢时卡在 30 秒 → 超时后如实说。
- 两个模型调用，比直接调用多花点数 → 按实际输出扣。
- MCP 旧的 SSE 传输要长连接 → 受同样超时限制，一次操作内够用。

## Migration Plan

只加表。名单默认空，部署后没有任何可见变化；政策上线后再填名单。回滚到上一版即可。

## 与旧文档不一致的地方

- 插件框架设计说「插件方拿不到聊天记录」：外部服务插件的处理模型能看到用户当前这一句话（不是历史）。
- 任务里的约定写「对方内容进秘书对话」：这里让它进不去。

## Open Questions

无。
