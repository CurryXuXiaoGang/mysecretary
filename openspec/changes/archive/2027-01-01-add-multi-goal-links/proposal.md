## Why

一件事常常同时服务好几个目标（游泳既算「减重」也算「每周运动」）。现在一条任务最多归一个目标，从目标拆出来的还不能改。主人 2027-01-01 要求两样都放开。

## What Changes

- 一条日级任务可以同时算在最多 10 个目标里；从目标拆出来的也能改归，或在原目标之外再算进别的。
- 任务详情页「目标」一行列出算在的全部目标，点开勾选后一次存。手机（Android、iPhone）和网页（电脑、手机浏览器）一样。
- 目标页把拆出来的和归过来的都列出、计数。
- 复盘「按目标看」一件事在它算的每个目标下都出现，总时间和件数按不重复的算，并写一句说明；「按分类看」不变。
- 聊天能加、换、去掉，新建时能一次说几个。
- 原目标改成不拆、取消或删掉时，还算在别的目标里的任务留下，只去掉和它的关系，并说明留下几件。照计划排的练习能再算到别处，但不能去掉排它的目标。

不做什么：不改分类的一件一类；AI 猜目标仍只猜还没有目标的事、一次一个；旧版 App 只保证打开不崩，不支持改。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task/goal-link`：一个变多个、拆出来的可改、删除取消时的规则。
- `task/goal-split`：改成不拆时，还算在别处的任务留下。
- `task/review-categories`：按目标看一件事可在多组出现；认可猜测是「加上」。
- `planning/nightly-batch`：归到的、去掉过的原目标都算当天已有。
- `chat/llm-tools`：归属参数改为列表和加、去掉。

## Impact

- 数据库：`tasks` 加 `goal_ids bigint[]`、`dropped_goal_ids bigint[]`，从 `goal_id` 回填；`goal_id` 本次保留，下次再删。
- 后端：`tasks`、`batch-compute`、`review-categories`、`chat`。接口 `PATCH /tasks/:id/goal` 换成 `PATCH /tasks/:id/goals`。
- 手机和网页：任务详情页、复盘按目标看。
- 基线：`openspec/prd.md`、`design.md`（详情页、复盘），`docs/database.md`；架构和红线不变。
- 隐私：存的仍是任务和目标的对应关系（含一项「拆自、后来去掉了」）；发给模型的仍是任务归在哪些目标，没有新种类；统计不加；手机不多存。
