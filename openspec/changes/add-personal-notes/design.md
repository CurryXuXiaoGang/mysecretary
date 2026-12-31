## Context

动机见 proposal.md。现状：账号连接只有授权跳转一种（飞书）；插件能力、页面积木、安装卸载、连接状态、两端页面组件都现成。

有道的接口（2026-12-31 查到）：

| 项 | 有道云笔记 |
|---|---|
| 接入 | 官方 MCP，旧式 SSE `https://open.mail.163.com/api/ynote/mcp/sse`，请求头 `x-api-key`（mopen.163.com/doc） |
| 密钥哪里拿 | 云笔记账号绑好手机号，用这个手机号登录 mopen.163.com 自建；只能访问该手机号下的笔记 |
| 有效期、次数限制 | 查不到 |
| 使用条款：是否允许本产品这样的第三方服务代用户调用 | 查不到 |
| 海外连通 | GitHub CI（美国）返回 401 `authentication failed` |

新加坡没有单独试过。

## Goals / Non-Goals

目标：用户能用自己的账号记、搜、看、读。非目标见 proposal.md。

**不做：印象笔记**（往后放）。已经查到的，以后接着用：官方 Skill 仓库 yinxiang-team/yinxiangnote-skill v1.0.4 的 references/api-commands.md 给的是 `https://app.yinxiang.com/third/...` 的普通 POST 接口（不是 MCP），请求头 `auth`，请求体带 `source`；密钥在 app.yinxiang.com/third/skills-oauth/ 授权后取得，**要印象笔记会员**；官方没写有效期（第三方项目 DYluke97/TradeLoom 写的是 1 年）；次数限制和使用条款查不到；从美国的机器连得到（HTTP 200，`status.code 8403 Invalid authToken`）。**对外放开之前要先问过印象是否允许产品代用户调用。**

## Decisions

1. **MCP 用官方 `@modelcontextprotocol/sdk` 1.x**。放弃自己写协议。外面包一层：超时 20 秒、响应上限 1 MB、不跟跳转（请求头里有密钥）、失败归两类。发请求的 `fetch` 可替换，第三方接入功能在那里加地址检查。每次调用连一次，不留长连接。
2. **插件和对方适配器分开**：插件管能力、插件页和出错处理；有道适配器管记、搜、最近、读、核对。放弃照抄飞书插件写一遍。
3. **密钥存 `plugin_connections.access_token_enc`**，`access_expires_at` 为空，取用时不看到期时间。不改表。
4. **有道的工具名按列表匹配**：公开文档只写中文功能名，公开代码见过 `createNote`、`searchNotes`、`getNoteTextContent`、`getRecentFavoriteNotes`。调用前取工具列表，按名字匹配，找不到算对方用不了。连接时把工具名和参数名、类型记进日志。记笔记用「保存任意类型笔记」（按参数 `title`、`type`、`content` 认出来，`type` 传 `md`，写法参考 piao666/NextWork 的 youdaonote Skill）：它存到「我的资源/收藏笔记」并返回编号，「最近收藏」能列到；没有这个工具才退回「创建笔记」。标题最多 80 字，半角 `\ / : * ? " < > |` 换成全角。搜索结果只有标题、混有文件夹：去掉文件夹，并注明没看过正文。
5. **记到哪**：能力说明里写各家名字；装了两个以上笔记插件时，系统提示的插件一节多一段规则。放弃存一个「默认笔记」设置。
6. **名单**：`youdao_notes.allowed_user_ids`，做法同飞书笔记；要 `plugins.token_keys`。
7. **使用统计**：只把新插件编号和工具名加进现有取值。插件页只有 `add_note` 这一个已有动作。
8. **连接页的位置**：填密钥的区块放在三块说明下面，手机 App 也一样（现在 App 的按钮在说明上面）。

## 界面

插件详情页多一个大区块，原型：`mockups/plugin-detail.html`（手机 App）、`mockups/plugin-detail-web.html`（网页）。编号：1 分步说明和链接（新增），2 密钥输入框（新增），3「只在这一页填」提示（新增），4「同意并连接」按钮移到区块末尾（修改）。

插件页全部用现有积木（输入框、按日期的卡片列表、提示、按钮），两端代码不改。

## 影响范围

```mermaid
flowchart LR
  web[网页版]:::chg --> api[插件接口]:::chg
  app[手机 App]:::chg --> api
  chat[聊天]:::same --> bridge[插件与聊天的桥]:::chg
  bridge --> notes[有道插件]:::add
  api --> conn[账号连接]:::chg
  api --> notes
  conn --> db[(plugin_connections)]:::same
  notes --> mcp[MCP 客户端]:::add
  mcp --> youdao[有道 MCP]:::add
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

```mermaid
sequenceDiagram
  participant U as 网页/App
  participant S as 后端
  participant T as 有道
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
| 有道插件 | 新增 | 2.1、2.2 |

## Risks / Trade-offs

- [新加坡连不上] → 上线后最先验；连不上换方案。
- [有道工具名、返回格式和公开代码不一样] → 解析从宽，连接时记下工具列表，主人试过按日志改。
- [有道「最近收藏」是否列得到刚记的笔记] → 改用存进收藏笔记的那个功能；等主人试过确认。
- [笔记里藏指令] → 长度上限、注明是资料；没有删改能力。

## Migration Plan

不改表。上线后在云端配置里填名单（先只填主人）。回滚：清空名单即对所有人不可见。
