## ADDED Requirements

### Requirement: 工具里的季、拆不拆和归属

任务工具 SHALL 支持：层级取值加 5=季；`create_task`、`update_task` 对目标可带「拆不拆」，新建目标没带时按不拆；`create_task`（日级）、`update_task` 可带所归的目标，`update_task` 可清掉归属；`query_tasks` 的结果带上目标拆不拆和任务归到哪个目标。建日级任务时把不拆的目标当上级给出的，系统 SHALL 改记为归属。`decompose_task` 对不拆的目标 SHALL 失败。归属和拆不拆写不进去时（不是自己的目标、拆出来的任务改归属、照计划排的改成不拆、日级任务带拆不拆）SHALL 返回错误、什么都不改。

#### Scenario: 把不拆的目标当上级
- **WHEN** 模型建一条日级任务，上级给的是一个不拆的目标
- **THEN** 任务 SHALL 归到这个目标，SHALL NOT 成为它拆出来的任务

#### Scenario: 拆不拆的目标
- **WHEN** 模型对不拆的目标调用 `decompose_task`
- **THEN** SHALL 返回错误、SHALL NOT 建任务
