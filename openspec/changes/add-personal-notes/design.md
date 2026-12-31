## Context

动机见 proposal.md。现状：账号连接只有授权跳转一种（飞书）；插件能力、页面积木、安装卸载、连接状态、两端页面组件都现成。

对方接口（2026-12-31 查到）：

| 项 | 有道云笔记 | 印象笔记 |
|---|---|---|
| 接入 | 官方 MCP，旧式 SSE `https://open.mail.163.com/api/ynote/mcp/sse`，请求头 `x-api-key`（mopen.163.com/doc） | 官方 Skill 仓库 yinxiang-team/yinxiangnote-skill v1.0.4 的 references/api-commands.md：`https://app.yinxiang.com/third/...` 的 POST 接口，请求头 `auth` |
| 密钥哪里拿 | mopen.163.com 用手机号登录后自建；只能访问该手机号下的笔记 | app.yinxiang.com/third/skills-oauth/，需要会员 |
| 有效期 | 查不到 | 官方没写；第三方项目 DYluke97/TradeLoom 写的是 1 年 |
| 次数限制 | 查不到 | 查不到 |
| 使用条款：是否允许本产品这样的第三方服务代用户调用 | 查不到 | 查不到（官方仓库是 MIT，面向各种 AI 助手；请求体要带 `source`，照文档传 `skill`） |
| 海外连通 | GitHub CI（美国）返回 401 `authentication failed` | 返回 200，`status.code 8403 Invalid authToken` |

新加坡没有单独试过。

## Goals / Non-Goals

目标：用户能用自己的账号记、搜、看、读。非目标见 proposal.md。

## Decisions

1. **MCP 用官方 `@modelcontextprotocol/sdk` 1.x**。放弃自己写协议。外面包一层：超时 20 秒、响应上限 1 MB、不跟跳转（请求头里有密钥）、失败归两类。发请求的 `fetch` 可替换，第三方接入功能在那里加地址检查。每次调用连一次，不留长连接。
2. **印象不走 MCP**：官方给的就是普通 HTTPS 接口。自己发请求，同样的超时、上限、不跟跳转。
3. **两家共用一个插件实现**，各写一个「对方适配器」（记、搜、最近、读、核对）。放弃照抄飞书插件各写一遍。
4. **密钥存 `plugin_connections.access_token_enc`**，`access_expires_at` 为空，取用时不看到期时间。不改表。
5. **有道的工具名按列表匹配**：公开文档只写中文功能名，公开代码见过 `createNote`、`searchNotes`、`getNoteTextContent`、`getRecentFavoriteNotes`。调用前取工具列表，按名字匹配，找不到算对方用不了。连接时把工具名和参数名、类型记进日志。
6. **记到哪**：能力说明里写各家名字；装了两个以上笔记插件时，系统提示的插件一节多一段规则。放弃存一个「默认笔记」设置。
7. **名单**：`youdao_notes.allowed_user_ids`、`yinxiang_notes.allowed_user_ids`，做法同飞书笔记；都要 `plugins.token_keys`。
8. **使用统计**：只把两个编号和工具名加进现有取值。插件页只有 `add_note` 这一个已有动作。
9. **连接页的位置**：填密钥的区块放在三块说明下面，手机 App 也一样（现在 App 的按钮在说明上面）。

## 界面

插件详情页多一个大区块，原型：`mockups/plugin-detail.html`（手机 App）、`mockups/plugin-detail-web.html`（网页）。编号：1 分步说明和链接（新增），2 密钥输入框（新增），3「只在这一页填」提示（新增），4「同意并连接」按钮移到区块末尾（修改）。

插件页全部用现有积木（输入框、按日期的卡片列表、提示、按钮），两端代码不改。

## 影响范围

```mermaid
flowchart LR
  web[网页版]:::chg --> api[插件接口]:::chg
  app[手机 App]:::chg --> api
  chat[聊天]:::same --> bridge[插件与聊天的桥]:::chg
  bridge --> notes[有道、印象插件]:::add
  api --> conn[账号连接]:::chg
  api --> notes
  conn --> db[(plugin_connections)]:::same
  notes --> mcp[MCP 客户端]:::add
  mcp --> youdao[有道 MCP]:::add
  notes --> yx[印象接口]:::add
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

```mermaid
sequenceDiagram
  participant U as 网页/App
  participant S as 后端
  participant T as 有道/印象
  U->>S: POST /plugins/:id/connection/key
  rect rgba(250, 204, 21, 0.3)
  S->>T: 带密钥调一次
  T-->>S: 通过 / 拒绝 / 连不上
  S-->>U: 200 / 400 密钥不对 / 502 连不上
  end
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| 网页版、手机 App | 填密钥区块 | 3.1、3.2 |
| 插件接口、账号连接 | 填密钥接口和存取 | 1.2 |
| 插件与聊天的桥 | 多个笔记插件的规则 | 2.4 |
| MCP 客户端 | 新增 | 1.1 |
| 有道、印象插件 | 新增 | 2.1 到 2.3 |

## Risks / Trade-offs

- [新加坡连不上] → 上线后最先验；连不上换方案。
- [有道工具名、返回格式和公开代码不一样] → 解析从宽，连接时记下工具列表，主人试过按日志改。
- [有道「最近收藏」可能不含刚记的笔记] → 连接页和回复里叫「最近收藏」，主人试了再定。
- [印象的接口是给 AI 助手 Skill 用的，条款查不到] → 名单内试用；对外放开前由主人决定。
- [笔记里藏指令] → 长度上限、注明是资料；没有删改能力。

## Migration Plan

不改表。上线后在云端配置里填两份名单。回滚：清空名单即对所有人不可见。
