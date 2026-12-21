## MODIFIED Requirements

### Requirement: 向模型提供的工具目录

系统 SHALL 在每次对话时向模型提供以下 8 个固定工具；仅当联网搜索已启用时（见 `chat/web-search`），SHALL 再提供第 9 个工具 `web_search`；此外再加上当前用户已安装插件的能力（规则见 `plugin/chat`）。除此之外 SHALL NOT 提供其他工具。任何工具调用都只能操作当前认证用户自己的数据：

| 工具名 | 用途 | 关键参数 | 数据效果 |
|--------|------|---------|---------|
| `query_tasks` | 按日期范围和层级查询任务 | level（可选，1=年/2=月/3=周/4=日）、period_start、period_end | 只读 |
| `create_task` | 创建任意层级的新任务 | level、title、period_start、period_end；日级别需 start_time、end_time | 写入新任务，source=1，status=1 |
| `update_task` | 修改任务字段（标题、时间、状态等） | task_id；status（1=未完成 2=已完成 3=已取消） | 更新现有任务 |
| `delete_task` | 删除任务 | task_id | 级联删除未完成子任务；已完成子任务保留并解除父子关系 |
| `decompose_task` | 将年/月/周目标批量拆解为日级别子任务 | parent_task_id；sub_tasks 列表（最多 30 条） | 批量写入日级别子任务 |
| `undo_last_change` | 撤销上一次对话里对任务做的整批改动 | 无 | 回退最近一批尚未撤销的新建、修改、删除（含级联删除） |
| `sync_calendar` | 告知客户端日历会在本次对话结束后自动同步 | 无 | 无数据变更，仅返回提示文本 |
| `update_user_habit` | 追加用户习惯/偏好到档案 | content（一句话描述） | 追加（换行分隔）到 users.user_prompt_habit 列 |
| `web_search`（仅联网搜索启用时提供） | 联网搜索实时信息 | query（搜索问题）、depth（快档/深档，缺省快档） | 不改任务数据；向用户余额扣搜索费，规则见 `chat/web-search` |

#### Scenario: 工具调用只影响当前用户数据

- **WHEN** 模型调用任意任务工具
- **THEN** 被查询、创建或修改的任务 SHALL 属于当前认证用户，系统 SHALL 不允许跨用户操作

#### Scenario: sync_calendar 不产生后端操作

- **WHEN** 模型调用 `sync_calendar`
- **THEN** 后端 SHALL 只返回固定提示文本，不写入任何数据，客户端在本次对话结束后自动执行日历同步

#### Scenario: 联网搜索启用时提供 9 个工具

- **WHEN** 联网搜索已启用，一个没有安装任何插件的用户发送消息
- **THEN** 交给模型的工具 SHALL 恰好是上表的 9 个

#### Scenario: 联网搜索未启用时仍是 8 个工具

- **WHEN** 联网搜索未启用，一个没有安装任何插件的用户发送消息
- **THEN** 交给模型的工具 SHALL 恰好是上表前 8 个，SHALL NOT 包含 `web_search`

#### Scenario: 安装了插件时追加插件能力

- **WHEN** 已安装「每日AI新闻」的用户发送消息
- **THEN** 交给模型的工具 SHALL 是按联网搜索开关应提供的固定工具，加上「每日AI新闻」的能力，SHALL NOT 包含未安装插件的能力
