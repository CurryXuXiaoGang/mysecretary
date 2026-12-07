## Purpose

定义当前向模型提供的全部工具目录（名称、用途、关键参数与数据效果）、工具轮次上限及超限行为、工具调用结果的客户端可见事件、所有工具的用户隔离方式，以及模型供应商选择逻辑（DeepSeek 与 Claude 均支持，启动时若 API Key 为占位符则立即失败）。机器人/机械臂/摄像头三个工具已暂时停用，详见 openspec/specs/chat/robot-tools。

## Requirements

### Requirement: 向模型提供的工具目录

系统 SHALL 在每次对话时向模型提供且仅提供以下 7 个工具，任何工具调用都只能操作当前认证用户自己的数据：

| 工具名 | 用途 | 关键参数 | 数据效果 |
|--------|------|---------|---------|
| `query_tasks` | 按日期范围和层级查询任务 | level（可选，1=年/2=月/3=周/4=日）、period_start、period_end | 只读 |
| `create_task` | 创建任意层级的新任务 | level、title、period_start、period_end；日级别需 start_time、end_time | 写入新任务，source=1，status=1 |
| `update_task` | 修改任务字段（标题、时间、状态等） | task_id；status（1=未完成 2=已完成 3=已取消） | 更新现有任务 |
| `delete_task` | 删除任务 | task_id | 级联删除未完成子任务；已完成子任务保留并解除父子关系 |
| `decompose_task` | 将年/月/周目标批量拆解为日级别子任务 | parent_task_id；sub_tasks 列表（最多 30 条） | 批量写入日级别子任务 |
| `sync_calendar` | 告知客户端日历会在本次对话结束后自动同步 | 无 | 无数据变更，仅返回提示文本 |
| `update_user_habit` | 追加用户习惯/偏好到档案 | content（一句话描述） | 追加（换行分隔）到 users.user_prompt_habit 列 |

#### Scenario: 工具调用只影响当前用户数据

- **WHEN** 模型调用任意任务工具
- **THEN** 被查询、创建或修改的任务 SHALL 属于当前认证用户，系统 SHALL 不允许跨用户操作

#### Scenario: sync_calendar 不产生后端操作

- **WHEN** 模型调用 `sync_calendar`
- **THEN** 后端 SHALL 只返回固定提示文本，不写入任何数据，客户端在本次对话结束后自动执行日历同步

---

### Requirement: 工具轮次上限

系统 SHALL 最多执行 10 轮工具调用循环（`MAX_ROUNDS = 10`）。每轮若模型返回无工具调用的文本响应，循环立即结束并推送 `{type: "done"}`。若达到 10 轮后仍未收到无工具调用的最终响应，系统 SHALL 推送 `{type: "done", outputTokens: 0}` 并结束流，不继续调用模型。

#### Scenario: 正常轮次内完成

- **WHEN** 模型在第 3 轮返回无工具调用的文本响应
- **THEN** 循环 SHALL 在第 3 轮结束，后续 7 轮 SHALL 不执行

#### Scenario: 达到轮次上限

- **WHEN** 10 轮后模型仍然返回工具调用请求
- **THEN** 系统 SHALL 停止执行并推送 `{type: "done", outputTokens: 0}`，不继续调用模型

---

### Requirement: 工具调用结果的客户端可见事件

每个工具调用成功执行后，系统 SHALL 推送 `{type: "tool_result", tool: <工具名>, result: <结果字符串>}` 事件给客户端。若工具执行抛出异常，result SHALL 为 `"工具执行出错: <错误信息>"`，模型仍可看到该错误结果并决定下一步。

#### Scenario: 任务创建工具结果可见

- **WHEN** 模型调用 `create_task` 并成功创建任务
- **THEN** 客户端 SHALL 收到 `type: "tool_result"` 事件，result 中包含 `done: true` 和新任务 ID

#### Scenario: 工具执行失败

- **WHEN** 任意工具执行时抛出异常
- **THEN** 系统 SHALL 推送包含错误描述的 `type: "tool_result"` 事件，并将错误信息作为工具结果传给模型

---

### Requirement: 模型供应商选择

系统 SHALL 在启动时读取 `llm.provider` 配置（默认为 `deepseek`）。若配置为 `claude`，则使用 Claude API（默认模型 `claude-sonnet-4-6`，temperature=0.3，maxTokens=4096）；否则使用 DeepSeek（OpenAI 兼容接口，默认模型 `deepseek-chat`，temperature=0.3）。两者均开启 streaming 模式。若对应的 API Key 为占位符值（`YOUR_DEEPSEEK_API_KEY` 或 `YOUR_CLAUDE_API_KEY`）或为空，系统 MUST 在启动阶段抛出错误，拒绝启动。

#### Scenario: 使用 DeepSeek（默认）

- **WHEN** `llm.provider` 未配置或值为 `deepseek`，且 deepseek.api_key 已填写
- **THEN** 系统 SHALL 使用 DeepSeek Chat 模型处理所有对话请求

#### Scenario: 使用 Claude

- **WHEN** `llm.provider` 配置为 `claude`，且 claude.api_key 已填写
- **THEN** 系统 SHALL 使用 Claude 模型（默认 claude-sonnet-4-6）处理所有对话请求，maxTokens 上限为 4096

#### Scenario: API Key 为占位符时启动失败

- **WHEN** API Key 配置为占位符字符串
- **THEN** 系统 SHALL 在启动时立即抛出错误，导致应用启动失败

---

### Requirement: 未提供工具的来源保留

`control_robot`、`control_arm`、`capture_image` 三个工具的源代码 SHALL 保留在代码库中但以注释形式停用，SHALL NOT 出现在向模型提供的工具列表中。相关规范详见 openspec/specs/chat/robot-tools。

#### Scenario: 机器人工具不出现在工具列表

- **WHEN** 系统构建工具列表
- **THEN** 工具列表 SHALL 不包含 `control_robot`、`control_arm` 或 `capture_image`

### Requirement: 声称办好必须有工具调用支撑

当助手这一轮没有成功调用过任何工具（没有调用，或调用都失败了），而它的回复声称已经创建、安排、写入、删除、修改或标记了任务（包括直接贴出「· 名称 · 时间」格式的日程清单）时，系统 SHALL NOT 把这条回复发给用户，也 SHALL NOT 把它存入聊天记录；系统 SHALL 改为给模型一条纠正提示，要求它：安排、修改、删除任务就调用对应的工具完成，只是询问情况就先查询再如实回答，然后继续对话。每次用户发来消息，这样的纠正 SHALL 最多进行一次。纠正之后模型仍然没有成功调用工具、回复仍在声称办好时，系统 SHALL 回复一句如实的说明（这次没有真的操作成功，任务没有变化，请用户再说一遍），SHALL NOT 发出任何编造的成功信息。这一轮已经成功调用过工具时（包括只调用了查询工具），系统 SHALL NOT 做这项检查。

#### Scenario: 没调用工具就说排好了

- **WHEN** 用户让助手安排日程，模型没有调用任何工具，直接回复了一份清单并说「排好了」
- **THEN** 系统 SHALL 不发出这份回复，SHALL 给模型纠正提示，模型随后调用建任务的工具并成功，系统 SHALL 发出工具结果和真正的最终回复，聊天记录里 SHALL 只有这条真正的回复

#### Scenario: 纠正一次之后仍然不调用工具

- **WHEN** 模型在收到纠正提示后仍然没有调用工具，继续声称已经排好
- **THEN** 系统 SHALL 发出如实的说明（这次没有真的操作成功、任务没有变化、请再说一遍），SHALL NOT 创建任何任务，也 SHALL NOT 发出编造的成功回复

#### Scenario: 调用了工具并成功之后说排好了

- **WHEN** 模型调用建任务的工具并成功，然后回复「排好了」
- **THEN** 系统 SHALL 原样发出回复，SHALL NOT 触发纠正

#### Scenario: 只查询日程然后列出清单

- **WHEN** 用户问「今天有什么安排」，模型调用查询工具后回复「· 开会 · 15:00-16:00」这样的清单
- **THEN** 系统 SHALL 原样发出回复，SHALL NOT 触发纠正

#### Scenario: 没调用工具却贴出日程清单

- **WHEN** 模型没有调用任何工具，直接回复了「· 名称 · 时间」格式的日程清单
- **THEN** 系统 SHALL 按「声称办好」处理，不发出这份回复并给出纠正提示

#### Scenario: 工具调用失败后仍然说排好了

- **WHEN** 模型调用建任务的工具但失败了，随后回复「排好了」
- **THEN** 系统 SHALL 按「没有成功调用工具」处理，不发出这条回复并给出纠正提示

#### Scenario: 普通对话不受影响

- **WHEN** 用户只是问候或闲聊，模型没有调用工具，回复里也没有声称办好了什么
- **THEN** 系统 SHALL 原样发出回复，SHALL NOT 触发纠正，模型只被调用一次
