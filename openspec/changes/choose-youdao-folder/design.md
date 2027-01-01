## Context

线上有道的工具（连接时的日志）：`createAnyNote(title!,content!,type,parentId)`、`createNote(title!,content,parentId)`、`listNotes(parentId!,lastId)`、`moveNote(fileId!,targetParentId!)`。最上层 `parentId` 是 `"0"`。

## Goals / Non-Goals

见 proposal.md。

## Decisions

1. **存在 `plugin_connections` 的 `folder_id`、`folder_name` 两列**：断开、卸载、注销本来就删这一行，不会漏删。放弃单开一张表（要在三处各加删除）。
2. **页面用现有积木**：`card_list` 加动作、`buttons`、`text`。层级路径放在按钮的附带数据里，服务端不存浏览状态。
3. **位置核对**：返回里 `path` / `parentPath` 最后一段是所选名字就算对；否则用 `listNotes` 看这次的 `fileId` 在不在里面，不在才 `moveNote`，挪失败再看一次。`moveNote` 只认这个精确名字，编号只用本次保存返回的。
4. **保存成功之后的任何失败**（挪不动、超时）都按"记下了，位置如实说"，不算结果不明。
5. **换密钥不核对、不删**：条款写的删除只有四种；新密钥里没有它时，下一次记会改存收藏笔记并说明。
6. **这几个页面动作不记使用统计**：清单里没有它们的取值，不加。

## 界面

插件页（小改，现有积木）：

<table><tr><td><pre>
| 有道云笔记
| [写一条笔记      ]
| (记下)
| 最近收藏的笔记
| [卡片]
</pre></td><td><pre>
| 有道云笔记
| [1 记到：工作]
| [2 (换文件夹)]
| [写一条笔记      ]
| (记下)
| [3 「工作」里的笔记]
| [卡片]
</pre></td></tr></table>

1 新增；2 新增；3 修改（没选文件夹时不变）。选择页：一行说明、(记到这里)(返回)(用默认的收藏笔记)、文件夹卡片、(看更多)。

## 影响范围

```mermaid
flowchart LR
  ui[网页版与手机 App]:::same --> rt[插件运行时]:::chg
  rt --> p[笔记插件]:::chg
  p --> yd[有道适配器]:::chg
  p --> db[(plugin_connections)]:::chg
  yd --> mcp[MCP 客户端]:::same
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| 插件运行时 | 选文件夹的动作不记统计 | 1.2 |
| 笔记插件 | 页面、结果说明 | 1.2 |
| 有道适配器 | 列文件夹、带 parentId 保存、挪动 | 1.1 |
| plugin_connections | 两列 | 1.2 |

## Risks / Trade-offs

- [`path` 的真实样子没见过] → 对不上就多挪一次，挪到原处没有坏处。
- [文件夹里的笔记按有道返回的顺序，不一定最新在前] → 小标题不写"最近"。

## Migration Plan

迁移只加可空列，可重复执行；回滚代码后多出的列无害。
