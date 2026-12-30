## Context

动机见 proposal.md，行为见增量规格。现状：

- 可见性有两道判断。插件目录走 `PluginDirectory` → `PluginRegistry.availableTo` → `GoalPlanProvider.isAvailableTo`（只比语言）。聊天拆解和夜间排期走 `GoalPlanCatalog.usableFor`（先比语言，再查是否安装）。
- 两处的语言都来自用户记录 `users.language`。
- 装过记在 `plugin_installations`，卸载即删行；目标上记的方案在 `tasks.plan_id`，卸载不清。
- `GoalPlanProvider` 的登记表文字用 `same()` 把方案原文同时填进中英两栏，所以放开可见性后不需要改显示逻辑。

## Decisions

### D1 "用过" = 装着，或有任务记着它

只看安装不够：卸载过又换了语言的人，目标还记着方案，却找不到它装回来。只看任务不够：刚装好还没建目标的人，换语言就找不到了。放弃另建一张"看过/用过"的表：现有两张表已经能回答。

代价：卸载了、也没有任何任务记着它的方案，换语言后会看不到。这等同于没用过。

### D2 由 `PluginDirectory` 查一次，放进 `PluginAudience`

`isAvailableTo` 是同步的，也不该让插件方自己查库。`PluginDirectory` 是按用户查插件的唯一入口，它本来就是异步的：在这里用一条查询取出该账户装过或记过的编号，作为 `audience.usedPluginIds` 传给登记处。方案插件判断改为"语言相同，或编号在其中"。测试账户分支按主人名单逐个判断语言时，`usedPluginIds` 原样带下去（它是测试账户自己的）。

放弃把 `isAvailableTo` 改成异步：牵动飞书笔记、自建插件和所有调用处。

`usableFor` 本来就要求装着，只需删掉语言比较。

```mermaid
flowchart LR
  subgraph plugins
    CTRL["插件接口 / 运行时 / 聊天桥"]:::same --> DIR["PluginDirectory"]:::chg
    DIR --> REG["PluginRegistry"]:::same
    REG --> PROV["GoalPlanProvider.isAvailableTo"]:::chg
    CAT["GoalPlanCatalog.usableFor"]:::chg
  end
  CHAT["chat 拆解"]:::same --> CAT
  BATCH["batch-compute 夜间排期"]:::same --> CAT
  DIR --> Q["查装过和记过的编号"]:::add
  Q --> DB[("plugin_installations / tasks")]:::same
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| `PluginDirectory`（黄） | 组装 `audience` 时带上用过的编号 | 1.2 |
| `GoalPlanProvider.isAvailableTo`（黄） | 语言相同或用过 | 1.2 |
| `GoalPlanCatalog.usableFor`（黄） | 不再比语言 | 1.1 |
| 查询（绿） | 装过的和任务上记过的编号，带 `user_id` | 1.2 |

没有界面改动，不画线框。

## Risks / Trade-offs

- [英文界面里出现一整块中文方案内容] → 这是要求的行为；方案本来就是单一语言。
- [回复语言和方案语言不一致时，秘书的预览可能中英混排] → 建出来的任务由系统按方案原文填，不受影响；预览措辞不另加提示词。
- [换语言后又装了另一种语言的方案] → 装不了：没用过的看不到。
- [与旧文档不一致] `add-goal-plans` 写的是"界面语言改成和方案不同时按卸载处理"，本变更推翻它。
