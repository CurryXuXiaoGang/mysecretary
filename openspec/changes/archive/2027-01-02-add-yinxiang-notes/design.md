## Context

见 proposal.md。有道云笔记已经把「个人笔记」插件分成两层：`personal-notes/notes.provider.ts`（能力、页面、出错处理）和各家的 `NoteBackend`。名单、加密存令牌、连接接口、两端的连接界面都是现成的。

印象笔记的接口是「印象笔记 SKILL」那套 HTTPS JSON 接口（不是 MCP）。没有公开的正式文档，以下来自 2027-01-02 对线上的实测（不带有效令牌）和几个社区实现：

| 用途 | 路径（前缀 `https://app.yinxiang.com/third/`） | 成功 |
|---|---|---|
| 笔记本 | `ai-chat-note/grpc-api/search/listNoteBooks` | `status.code=8200`（或 0），`data.noteBookList` |
| 搜、列 | `ai-chat-note/grpc-api/search/searchNotesByFilter`（`keyword`、`notebookGuid`、`startTime`） | 同上，`data.noteDetailList`；`1107` = 没有匹配 |
| 读 | `ai-chat-note/grpc-api/search/getNoteDetail`（`guid`） | 同上，`data.dataDetail` |
| 记 | `third-party-note-service/restful/v1/createNoteFromMCP`（`title`、`content`、`notebookGuid`） | 顶层 `code=0`，`noteGuid` |

都是 POST，请求头 `auth: <令牌>`，请求体带 `source:"skill"`。实测：假令牌时前三个回 `status.code=8403 Invalid authToken`，记那个回 `code=10002`、`message` 为空。

## Goals / Non-Goals

**Goals:** 和有道云笔记同样的用法；客户端不发版。
**Non-Goals:** 国际版；有道云笔记的任何行为变化。

## Decisions

1. **用 SKILL 接口，不用旧的开发者令牌 + EDAM。** SKILL 令牌会员自助生成、有效期一年、不能删笔记本和永久删笔记；旧令牌几天到期、能删东西，还要引入官方 SDK 依赖。
2. **共用 `NotesProvider`，只加两个可选项。** `wording`：先找 `plugin.notes.<wording>.<key>`，没有就用共用的那句（印象笔记叫「笔记本」「默认笔记本」）。`flatFolders`：选择页的卡片直接是「选中」。放弃：复制一份 provider。
3. **10002 不直接当令牌失效。** 它的含义没有文档。记失败时再调一次笔记本列表：回 8403 才标记重新连接，否则当作没记成。放弃：认 10002 = 密钥错（认宽了会把好令牌作废）。
4. **选了笔记本时，记之前先取一次笔记本列表。** 不在了就记到默认并说明；顺带在写入前发现令牌失效。放弃：记完再查在哪（接口不返回位置）。
5. **「最近」= 最近 30 天新建（`startTime`）。** 接口不保证顺序、多半不带时间：有时间按时间排，没有照原样。
6. **列表的正文逐篇读**（最多前 10 篇、同时 5 篇、限时 10 秒），列表接口不带正文。
7. **自己发请求**：单次操作总时限 20 秒、返回体上限 1 MB、`redirect: manual`、地址写死。记一条分两步各算时限（查笔记本 6 秒、写入 14 秒）：共用一个的话，查得慢会让写入没发出去就报「不确定」。
8. **日志**只写固定的词、接口名、对方的数字代码和耗时。

## 影响范围

```mermaid
flowchart LR
  client["网页 / App（不改）"] --> plugins
  subgraph plugins["backend plugins"]
    registry["登记处 plugins.module"]:::chg
    shared["personal-notes 共用部分"]:::chg
    yx["yinxiang-notes"]:::add
    yd["youdao-notes"]:::same
  end
  analytics["analytics 清单"]:::chg
  registry --> yx --> shared
  registry --> yd --> shared
  yx --> api["app.yinxiang.com"]:::add
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

记一条（选了笔记本）：

```mermaid
sequenceDiagram
  participant P as 插件
  participant Y as 印象笔记
  rect rgba(250, 204, 21, 0.3)
  P->>Y: 笔记本列表
  Y-->>P: 在不在
  P->>Y: 记（在就带 notebookGuid）
  Y-->>P: code=0 / 别的码 / 超时
  end
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| `yinxiang-notes/`（新增）、`app.yinxiang.com`（新的对外依赖） | 接口封装和插件说明 | 1.1、1.2 |
| `personal-notes/`、`i18n/messages.ts` | `wording`、`flatFolders` | 1.2 |
| `plugins.module.ts`、`config.example.yaml` | 登记和名单 | 1.3 |
| `analytics/events.json` | 插件编号和工具名 | 1.3 |

## 界面（小改：只有选择页和以前不同）

插件页、详情页沿用有道云笔记的版式。选择页：

<table><tr><th>改前（有道云笔记，不变）</th><th>改后（印象笔记）</th></tr><tr><td><pre>
| 点一个文件夹进去看
| [返回]
| [用默认的收藏笔记]
| [工作  >]  进去后再点「记到这里」
| [读书  >]
</pre></td><td><pre>
| [1 点一个笔记本就记到那里]
| [返回]
| [2 用默认笔记本]
| [3 工作]
| [3 项目 / 读书]
</pre></td></tr></table>

1 修改：提示文字。2 修改：按钮文字。3 修改：点卡片直接选中；有分组的写成「分组 / 名字」。

## Risks / Trade-offs

- [没有有效令牌，成功返回的字段没有亲眼见过] → 字段名从宽认；认不出时说「暂时用不了」并记字段名；开名单后主人用自己的令牌逐项试。
- [`notebookGuid`、`startTime` 过滤可能被对方忽略] → 同上，真机验收时核对。
- [接口是给 SKILL 用的，可能改] → 出错只影响这个插件。
- [新加坡到国内的网络] → GitHub（美国）能到；开名单后先验。

## Migration Plan

无迁移。名单为空合并上线；隐私政策上线后改线上配置打开。回退：清空名单。
