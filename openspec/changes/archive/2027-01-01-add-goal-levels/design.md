## Context

动机见 proposal.md。现状：复盘的 `goals` 是到期在这一期、级别不大于切换的全部目标；写建议用的也是它。

## Decisions

### D1 存在 `goal_ids` 里，最多一个
目标行的 `goal_ids[0]` 就是上级。不用 `parent_id`（删上级会连带删下级）。删、撤销、注销都不用另写。
以前用 `parent_id` 指向更大目标的行，迁移改成 `goal_ids`、清掉 `parent_id`（可重复执行）；读的时候 `parent_id` 指着目标的仍当上级，接得住旧撤销快照写回的行。级别必须更大，所以不会成圈。
撤销写回的旧快照、发版窗口里旧版本建的行还可能用 `parent_id` 挂着，所以删除和取快照之前先改记一次，下级目标不会被当成子树删掉。
这改了现在的规则（`task/goal-outcome`「删除上级目标时名下没做到的目标一起删」、`task/hierarchy` 级联删除）：下级是目标的不再跟着删，归档时改那两份规格。

### D2 新字段 `goalTree`，旧字段不动
`GET /tasks/review` 多返回 `goalTree`、`current`、`future`。`goals`、`goalCounts` 不变：秘书写建议读它，旧版 App 也读它。放弃改旧字段：建议范围会跟着变。

### D3 跳转就是打开另一期
下级行带 `period`（它到期日所在的本级那一期），客户端打开复盘页那一期并带 `focus`：网页压一条历史（切换、翻页仍是替换），手机压一页。返回自然可用。`focus` 的目标排在 20 个以外时也要列出。

### D4 聊天复用归属参数
目标也用 `goal_ids`、`add_goal_ids`、`remove_goal_ids`（最多一个），不加新工具参数。

## 影响范围图

```mermaid
flowchart LR
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  app[手机 复盘、详情]:::chg --> tasks[tasks]:::chg
  web[网页 复盘、详情]:::chg --> tasks
  chat[chat]:::chg --> tasks
  cat[review-categories]:::chg --> tasks
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| `tasks` | 分层列表、挂上级、迁移 | 1 |
| `review-categories` | 上级链顺着新关系走 | 1 |
| `chat` | 目标能挂上级 | 1 |
| 网页 / 手机 | 分层列法、跳转、详情页一行 | 2、3 |

## 界面

照主人看过的图（每个视图三块：本级卡片带方框、单独的下一级、原有的之前到期和以后到期）。图不放进仓库。
