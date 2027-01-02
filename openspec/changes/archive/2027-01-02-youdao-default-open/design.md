## Context

`NotesProvider` 只认一个编号名单（含 `"*"`），有道和印象共用它和读名单的函数。

```mermaid
flowchart LR
  config[配置] --> module[plugins 模块接线]
  module --> youdao[有道云笔记]
  module --> yinxiang[印象笔记]
  youdao --> shared[personal-notes 共用部分]
  yinxiang --> shared
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class module,shared chg
  class youdao,yinxiang,config same
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| plugins 模块接线 | 有道读开关：开传 `["*"]`，关传空名单 | 1.2 |
| personal-notes 共用部分 | 增加读开关的函数，读名单的不动 | 1.2 |

## Decisions

- 只在接线处把开关翻成名单，`NotesProvider` 不动：关掉时天然和「名单为空」一模一样，印象笔记碰不到。放弃的做法：给 `NotesProvider` 加开关参数，要动两家共用的判断。
- 开关读法同 `analytics.enabled`：`(get ?? true) === true`。写错的值按关处理。

## Risks / Trade-offs

- 合并发布即对所有人开放；要先停就写 `enabled: false`。
- 线上旧的 `allowed_user_ids` 留着无害，下次改配置时删。
