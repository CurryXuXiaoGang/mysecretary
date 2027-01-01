## ADDED Requirements

### Requirement: 归属目标的参数和结果

`create_task`（日级）SHALL 可带要算进的目标列表；`update_task` SHALL 分别带要加上的和要去掉的目标列表，SHALL NOT 要求模型给出完整列表。`query_tasks` 的结果 SHALL 带每条日级任务现在算在的全部目标。改了归属的结果 SHALL 带现在算在的目标名字，回复照实说。删除、取消、改成不拆目标时因为还算在别处而留下的任务条数 SHALL 写在结果里。

#### Scenario: 加一个
- **WHEN** 用户说「游泳也算到减重 2 公斤里」
- **THEN** 助手 SHALL 只传要加上的目标，原来的保留

#### Scenario: 换
- **WHEN** 用户说「游泳改归到减重」
- **THEN** 助手 SHALL 同时加上新的、去掉原来的

#### Scenario: 留下的条数
- **WHEN** 删除一个目标时有 2 条任务因为还算在别处而留下
- **THEN** 工具结果 SHALL 带 2，助手 SHALL 告诉用户
