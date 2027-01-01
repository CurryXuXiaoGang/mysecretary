## Context

动机见 proposal.md。现状：归属是 `tasks.goal_id` 一列，只能记在没有上级的日级任务上（`tasks.service.ts` 的 `updateTask`、`withLinkable`）；拆出来的靠 `parent_id`。删除时没做完的下级一起删（`task-undo.service.ts`）；夜间按 `parent_id`、`goal_id` 判断某目标某天已有（`batch-compute.service.ts`）；复盘归类一件事至多一个目标（`review-categories/category-view.ts`）。

## Decisions

### D1 存：数组列，不建关系表

`goal_ids bigint[] NOT NULL DEFAULT '{}'`。撤销快照、注销、整行读写都不用另管。放弃关系表：撤销和删除都要另写一套。
「算在哪些目标」= 上级链里最近的目标（拆出来的）∪ `goal_ids` ∪ `goal_id`。编号悬空的（目标删了）读时滤掉、写时原样保留，撤销删目标后自己回来。

`dropped_goal_ids bigint[]` 记「从它拆出来、后来去掉了」的目标，只给夜间排期用：不记的话，去掉以后当晚会给那个目标补一件一样的。重新加上时不拿掉：那之后它只是归过去的，再去掉时认不出是拆出来的，拿掉了就会被补。

### D2 迁移和发版

只加列，并 `UPDATE ... SET goal_ids = ARRAY[goal_id]` 回填（可重复执行）。`goal_id` 保留一版：新代码读的时候并上它，写的时候写成 `goal_ids` 的第一个——发版几分钟里旧容器照常读写，退回旧版也还看得到一个归属。下次再删这一列。撤销快照里没有新两列的，写回时按空数组。

### D3 只传加和去掉

页面和聊天都传 `add`、`remove`，服务端锁住行后算出新的一组。传整张单子会让后写的盖掉先写的。「改归到」就是一起传。去掉原目标 = 清空 `parent_id` 并记进 `dropped_goal_ids`。

接口：`GET /tasks/:id` 日级任务返回 `goals: [{id,title,level,outcome?,from:'split'|'link',locked?}]` 和 `goalOptions`（含现在算着的），不再返回 `goal`；`PATCH /tasks/:id/goals { add: string[], remove: string[] }` 取代 `/goal`。旧版 App 看不到这一行，不崩。

### D4 删、取消、改成不拆

判断「还算在别处」：除了这个目标（删除时除了一起删掉的整棵子树里的目标）以外，还算在至少一个没取消的目标里。
- 删除：本来要删的没做完下级里，符合的改为解除挂载、保留。照计划排的练习不在此列：没做的（过没过钟点都算）照原来删掉。
- 取消：直接从它拆出来、没打勾的、符合的，解除挂载（记进同一撤销批次）。练习不动这条（提前结束的删法照旧）。
- 改成不拆：本来要删的里面符合的，解除挂载保留。
三处都返回留下几条。

### D5 复盘按目标看

每件事算出一组要显示的目标（每个归属各走一遍上级链取那一级，再去重）。分组时每组各放一份；总数按事算。返回多 `shared`（算在 2 个以上的件数），每行多 `goalCount`。猜测只给一个目标都没有的事。

### D6 聊天

`create_task` 的 `goal_id` 换成 `goal_ids`；`update_task` 换成 `add_goal_ids`、`remove_goal_ids`。提示词规则 3 里归属那一句改写。长度上限照现有测试。

## 界面

### [F1] 任务详情（手机和网页一样，小改）

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr><td><pre>
| 游泳
| 目标   [减重 2 公斤 v]
| 只列包含这一天的目标
</pre></td><td><pre>
| 游泳
| [1 目标                  改 >]
| [2 每周运动 3 次 · 周目标 · 从它拆出来的]
| [2 减重 2 公斤 · 月目标]
</pre></td></tr>
</table>

点「改」打开单子（手机底部弹层，网页就地展开）：

```text
| [3 选目标（最多 10 个）
| 只列包含这一天的目标
| [x] 每周运动 3 次   周目标 · 从它拆出来的
| [x] 减重 2 公斤     月目标
| [ ] 读 24 本书      年目标 · 达成了
|              (取消)  (保存)]
```

[1] 改：下拉换成一行「改」。[2] 新增：算在的全部目标逐行列出。[3] 新增：勾选单，可滚动，整行可点，按钮固定在底部。

### [F2] 复盘按目标看（小改）

目标分组上面多一句 [4 有 N 件事同时算在几个目标里，所以各目标加起来会比总时间多]，N 为 0 时不写。

## 影响范围图

```mermaid
flowchart LR
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  app[手机 详情页、复盘]:::chg --> tasks[tasks]:::chg
  web[网页 详情页、复盘]:::chg --> tasks
  chat[chat 工具]:::chg --> tasks
  batch[batch-compute]:::chg --> tasks
  cat[review-categories]:::chg --> tasks
  tasks --> db[(tasks 表两列)]:::chg
```

### 改动点清单

| 位置 | 改什么 | 任务 |
|---|---|---|
| `tasks` 表、撤销 | 两列、回填 | 1.1 |
| `tasks` 服务和接口 | 加去掉、删取消改不拆、详情 | 1.2 |
| `batch-compute`、`review-categories`、`chat` | D4–D6 | 1.3 |
| 网页 / 手机 | [F1][F2] | 2、3 |

## Risks / Trade-offs

- [发版几分钟里旧容器改归属，可能和新列并出多一个] → 单人使用、几分钟，接受。
- [发版那几分钟旧容器记下的删除快照没有 `goal_ids`，用旧容器撤销这次删除，第二个以后的归属可能少掉] → 单人使用、几分钟，接受。
- [照计划重排练习时，旧练习连同另外归的目标一起换掉] → 重排本来就是删旧建新；提示见 tasks 验收。
- [退回旧版只看得到第一个归属，也不认「去掉过」] → 写进 deploy/README。
