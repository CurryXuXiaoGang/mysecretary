## MODIFIED Requirements

### Requirement: 向模型提供的工具目录

系统 SHALL 在每次对话时向模型提供以下 8 个固定工具；此外，仅当联网搜索已启用时（见 `chat/web-search`），SHALL 再提供 `web_search`；仅当当前用户是测试账户时（见 `auth/test-account`），SHALL 再提供 `reset_test_account`；最后加上当前用户已安装插件的能力（规则见 `plugin/chat`）。除此之外 SHALL NOT 提供其他工具。任何工具调用都只能操作当前认证用户自己的数据：

| 工具名 | 用途 | 关键参数 | 数据效果 |
|--------|------|---------|---------|
| `query_tasks` | 按日期范围和层级查询任务 | level（可选，1=年/2=月/3=周/4=日）、period_start、period_end | 只读 |
| `create_task` | 创建任意层级的新任务 | level、title、period_start、period_end；日级别需 start_time、end_time；年/月/周目标可选 plan_id 和 plan_start_stage（按拆解方案建目标时，规则见 `plugin/goal-plans`） | 写入新任务，source=1，status=1；带方案时目标记下方案、起步阶段和开始日期 |
| `update_task` | 修改任务字段（标题、时间、状态等） | task_id；status（1=未完成 2=已完成 3=已取消 4=没做到，只用于年/月/周目标）；outcome_note（没做到的原因，见 `task/goal-outcome`） | 更新现有任务；写不进去时返回错误、什么都不改（日级任务传 4，给不是没做到的任务只写原因，没说要改什么） |
| `delete_task` | 删除任务 | task_id | 级联删除未完成子任务；已完成子任务保留并解除父子关系 |
| `decompose_task` | 将年/月/周目标批量拆解为日级别子任务 | parent_task_id；sub_tasks 列表（最多 30 条）；父目标记着方案、且方案仍安装着并对该用户可用时，每条子任务必须带 plan_practice（方案里的练习代号） | 批量写入日级别子任务；带 plan_practice 的子任务由系统按方案填标题、预估时长和备注，并记下练习代号 |
| `undo_last_change` | 撤销上一次对话里对任务做的整批改动 | 无 | 回退最近一批尚未撤销的新建、修改、删除（含级联删除） |
| `sync_calendar` | 普通账户：告知系统日历由手机 App 写，在手机上说的这次对话结束后就写，在网页上说的要打开手机 App、切到「日历」（见「说清楚系统日历由手机 App 写」）；只写今天起 30 天内的任务，今天以前的不会写进手机日历；测试账户：如实告知测试账户不写系统日历、不发通知 | 无 | 无数据变更，仅返回提示文本 |
| `update_user_habit` | 追加用户习惯/偏好到档案 | content（一句话描述） | 追加（换行分隔）到 users.user_prompt_habit 列 |
| `web_search`（仅联网搜索启用时提供） | 联网搜索实时信息 | query（搜索问题）、depth（快档/深档，缺省快档） | 不改任务数据；向用户余额扣搜索费，规则见 `chat/web-search` |
| `reset_test_account`（仅测试账户提供） | 清空测试账户的数据 | 无 | 按 `user/test-account-reset` 清空并恢复初始值；只在用户明确要求清理、清空或重置数据时调用 |

`decompose_task` 的 sub_tasks SHALL 最多 30 条，超过时整次调用 SHALL 失败并返回带 `error` 的结果，SHALL NOT 写入任何子任务。

#### Scenario: 工具调用只影响当前用户数据

- **WHEN** 模型调用任意任务工具
- **THEN** 被查询、创建或修改的任务 SHALL 属于当前认证用户，系统 SHALL 不允许跨用户操作

#### Scenario: sync_calendar 不产生后端操作

- **WHEN** 普通账户的模型调用 `sync_calendar`
- **THEN** 后端 SHALL 只返回固定提示文本，不写入任何数据，客户端在本次对话结束后自动执行日历同步

#### Scenario: 测试账户的 sync_calendar 如实回答

- **WHEN** 测试账户的模型调用 `sync_calendar`
- **THEN** 后端 SHALL 只返回提示文本，内容 SHALL 说明测试账户不写系统日历、不发通知，SHALL NOT 说客户端会自动同步

#### Scenario: 联网搜索启用时提供 9 个工具

- **WHEN** 联网搜索已启用，系统为一个没有安装任何插件的普通账户构建这一轮对话的工具列表
- **THEN** 工具列表 SHALL 恰好包含上表前 9 个工具（含 `web_search`）

#### Scenario: 联网搜索未启用时仍是 8 个工具

- **WHEN** 联网搜索未启用，系统为一个没有安装任何插件的普通账户构建工具列表
- **THEN** 工具列表 SHALL 恰好包含上表前 8 个工具，SHALL NOT 包含 `web_search` 和 `reset_test_account`

#### Scenario: 安装了插件时追加插件能力

- **WHEN** 已安装「每日AI新闻」的用户发送消息
- **THEN** 交给模型的工具 SHALL 是按联网搜索开关和是不是测试账户应提供的那些，加上「每日AI新闻」的能力，SHALL NOT 包含未安装插件的能力

#### Scenario: 测试账户多一个工具

- **WHEN** 联网搜索未启用，系统为没有安装任何插件的测试账户构建工具列表
- **THEN** 工具列表 SHALL 包含上表前 8 个工具和 `reset_test_account`，联网搜索启用时 SHALL 再加上 `web_search`

#### Scenario: 普通账户没有 reset_test_account

- **WHEN** 任何普通账户（包括名单内的用户）的系统构建工具列表
- **THEN** 工具列表 SHALL NOT 包含 `reset_test_account`

#### Scenario: 直接建成已完成

- **WHEN** 模型调用 `create_task` 并给出 `status: 2`
- **THEN** 建出的任务 SHALL 是已完成状态并记下完成时间

#### Scenario: 改或删不存在的任务

- **WHEN** 模型对不存在或不属于当前用户的任务编号调用 `update_task` 或 `delete_task`
- **THEN** 工具 SHALL 返回错误，SHALL NOT 返回成功

#### Scenario: 按方案建目标

- **WHEN** 已安装《表达力 12 周》的用户确认预览后，模型调用 `create_task` 建一个月级目标，带上 plan_id=`plan-expression-12w` 和 plan_start_stage=1
- **THEN** 新建的目标 SHALL 记着这份方案、起步阶段 1 和当天日期（按用户时区），结束日期 SHALL 是开始日期起第 12 周的最后一天

#### Scenario: 子任务超过 30 条

- **WHEN** 模型调用 `decompose_task` 时 sub_tasks 有 31 条
- **THEN** 这次调用 SHALL 失败并返回带 `error` 的结果，SHALL NOT 写入任何子任务

#### Scenario: 把日级任务改成没做到

- **WHEN** 模型对一条日级任务调用 `update_task`，status 传 4
- **THEN** 工具 SHALL 返回带 `error` 的结果，这条任务 SHALL NOT 有任何变化，SHALL NOT 多出可以撤销的修改
