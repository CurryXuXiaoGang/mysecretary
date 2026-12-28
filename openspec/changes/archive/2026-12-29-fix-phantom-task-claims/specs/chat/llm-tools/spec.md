## MODIFIED Requirements

### Requirement: 向模型提供的工具目录

系统 SHALL 在每次对话时向模型提供以下 8 个固定工具；此外，仅当联网搜索已启用时（见 `chat/web-search`），SHALL 再提供 `web_search`；仅当当前用户是测试账户时（见 `auth/test-account`），SHALL 再提供 `reset_test_account`。除此之外 SHALL NOT 提供其他工具。任何工具调用都只能操作当前认证用户自己的数据：

| 工具名 | 用途 | 关键参数 | 数据效果 |
|--------|------|---------|---------|
| `query_tasks` | 按日期范围和层级查询任务 | level（可选，1=年/2=月/3=周/4=日）、period_start、period_end | 只读 |
| `create_task` | 创建任意层级的新任务 | level、title、period_start、period_end；日级别需 start_time、end_time | 写入新任务，source=1，status=1 |
| `update_task` | 修改任务字段（标题、时间、状态等） | task_id；status（1=未完成 2=已完成 3=已取消） | 更新现有任务 |
| `delete_task` | 删除任务 | task_id | 级联删除未完成子任务；已完成子任务保留并解除父子关系 |
| `decompose_task` | 将年/月/周目标批量拆解为日级别子任务 | parent_task_id；sub_tasks 列表（最多 30 条） | 批量写入日级别子任务 |
| `undo_last_change` | 撤销上一次对话里对任务做的整批改动 | 无 | 回退最近一批尚未撤销的新建、修改、删除（含级联删除） |
| `sync_calendar` | 普通账户：告知客户端会在本次对话结束后把今天起 30 天内的任务同步到手机系统日历、今天以前的任务不会写进手机日历；测试账户：如实告知测试账户不写系统日历、不发通知 | 无 | 无数据变更，仅返回提示文本 |
| `update_user_habit` | 追加用户习惯/偏好到档案 | content（一句话描述） | 追加（换行分隔）到 users.user_prompt_habit 列 |
| `web_search`（仅联网搜索启用时提供） | 联网搜索实时信息 | query（搜索问题）、depth（快档/深档，缺省快档） | 不改任务数据；向用户余额扣搜索费，规则见 `chat/web-search` |
| `reset_test_account`（仅测试账户提供） | 清空测试账户的数据 | 无 | 按 `user/test-account-reset` 清空并恢复初始值；只在用户明确要求清理、清空或重置数据时调用 |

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

- **WHEN** 联网搜索已启用，普通账户的系统构建这一轮对话的工具列表
- **THEN** 工具列表 SHALL 恰好包含上表前 9 个工具（含 `web_search`）

#### Scenario: 联网搜索未启用时仍是 8 个工具

- **WHEN** 联网搜索未启用，普通账户的系统构建工具列表
- **THEN** 工具列表 SHALL 恰好包含上表前 8 个工具，SHALL NOT 包含 `web_search` 和 `reset_test_account`

#### Scenario: 测试账户多一个工具

- **WHEN** 联网搜索未启用，测试账户的系统构建工具列表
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

### Requirement: 声称办好必须有工具调用支撑

当助手这一轮没有成功调用过任何工具（没有调用，或调用都失败了；联网搜索 `web_search` 成功不算在内），而它的回复声称已经创建、安排、写入、删除、修改或标记了任务（包括直接贴出「· 名称 · 时间」格式的日程清单，时间前带日期的也算；「补上了」「补好了」「已标完成」「删掉了」「挪到…了」「记完了」、英文句首的 "Deleted <名称>" 这类说法也算；否定句和问句（如「要都标完成吗？」）不算；模型自己写出条数不为零的「系统记录」也算）时，系统 SHALL NOT 把这条回复发给用户，也 SHALL NOT 把它存入聊天记录；系统 SHALL 改为给模型一条纠正提示，要求它：安排、修改、删除任务就调用对应的工具完成，只是询问情况就先查询再如实回答，然后继续对话。每次用户发来消息，这样的纠正 SHALL 最多进行一次。纠正之后模型仍然没有成功调用工具、回复仍在声称办好时，系统 SHALL 回复一句如实的说明（这次没有真的操作成功，任务没有变化，请用户再说一遍），SHALL NOT 发出任何编造的成功信息。这一轮已经成功调用过任务修改工具（`create_task`、`update_task`、`delete_task`、`decompose_task`、`undo_last_change`）时，系统 SHALL NOT 做这项检查；联网搜索 `web_search` 成功 SHALL NOT 算作成功调用过工具。这一轮成功调用过工具，但只是查询之类的只读工具、没有成功调用任何修改工具时（删除、撤销都要先查到任务，模型常常查完就直接回一句「Deleted ✓」），系统 SHALL 只对明确的“我办好了”做同样的检查并纠正一次：第一人称的完成态（中文如「已经帮你删了」「删好了」，英文如 "I've deleted it"）、一两个词的完成说法（英文如 "Deleted ✓"、"Done"、"Undone"）、对勾，以及没有调用过 `undo_last_change` 却说撤销好了。这类回合 SHALL NOT 把「· 名称 · 时间」清单、被动句、状态句（如“那个任务已经不在了”）和还没动手的话当作声称办好，因为查询结果里本来就可以有这些；这一轮联网搜索成功过时，英文只认第一人称的完成态。模型文字里照抄的「系统记录」（任意位置、全角或半角括号、中英文）SHALL 在做这项检查之前去掉。问句按句子去掉，它前面已经说办好的话照样检查（如「删好了～还有别的吗？」）。只查询过的回合里，「挪到…了」「排好了」SHALL 只在读得出是助手自己做的时候算（带「帮你」、回复开头的「已挪到」「好的，挪到」、或带对勾）；说现状或说用户自己做过的话（「周会挪到周四了」「你昨天删掉了」「2 meetings are set」）SHALL NOT 拦。这一轮记住过用户习惯（`update_user_habit` 成功）时，回复里的「记好了」「记下了」SHALL NOT 当作声称改了任务。纠正提示 SHALL 说明这一轮只查询过、任务没有变化，并点名 `delete_task`、`update_task`、`create_task`、`decompose_task` 和 `undo_last_change`。关于撤销完成态的说法（如「撤销好了」「已经撤销过了」「已撤销，没有更早的」）SHALL 按本轮是否调用过 `undo_last_change` 判断：没有调用过该工具时 SHALL 按声称办好处理；这一轮调用过 `undo_last_change`（即使它返回没有可撤销的修改）时，撤销类说法 SHALL NOT 触发这项纠正，但其他任务成功声明仍按上述规则检查。这一轮联网搜索成功过时，「声称办好」SHALL 只按两类说法判断：一是完成态说法（如「排好了」「安排好了」「建好了」「记好了」「改好了」「删了」）和带「帮你、为你、给你」的动作说法；二是「· 名称 · 时间」格式的清单。不带「帮你、为你、给你」的「已（经）＋动词」（如「已经安排在 12 月 25 日开票」）在联网搜索成功的回合里 SHALL NOT 被当作声称办好，以免把正确的问答回复拦掉。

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

#### Scenario: 搜索之后没建任务就说排好了

- **WHEN** 用户说「把周五去上海的高铁排进日程」，模型联网搜索成功，没有调用任何其他工具就回复「排好了」
- **THEN** 系统 SHALL 把联网搜索当作没有成功调用过工具，不发出这条回复并给模型纠正提示，模型随后调用建任务的工具并成功后，系统 SHALL 发出真正的最终回复

#### Scenario: 搜索之后的纯问答不被误拦

- **WHEN** 用户问「某演唱会什么时候开票」，模型联网搜索成功后回复「官方已经安排在 12 月 25 日开票」，没有调用任何其他工具
- **THEN** 系统 SHALL 原样发出回复，SHALL NOT 触发纠正

#### Scenario: 搜索之后又查询日程再说排好了

- **WHEN** 模型联网搜索成功，又调用 `query_tasks` 成功，随后回复「排好了」
- **THEN** 系统 SHALL NOT 触发纠正（「排好了」不在只查询回合的检查范围内）

#### Scenario: 查询之后没调用删除工具就说删好了

- **WHEN** 请求语言为英文，用户说 "Delete the Gym task"，模型调用 `query_tasks` 成功，随后没有调用 `delete_task` 就回复 "Deleted ✓"
- **THEN** 系统 SHALL 不发出这条回复，给模型一条点名 `delete_task` 的纠正提示；模型随后调用 `delete_task` 并成功后，系统 SHALL 发出真正的最终回复，任务 SHALL 真的被删除

#### Scenario: 查询之后没调用撤销工具就说已撤销

- **WHEN** 用户说 "Undo that"，模型调用 `query_tasks` 成功，随后没有调用 `undo_last_change` 就回复 "Undone."
- **THEN** 系统 SHALL 不发出这条回复，给模型纠正提示；模型随后调用 `undo_last_change` 并成功后，系统 SHALL 发出真正的最终回复

#### Scenario: 查询之后纠正一次仍然不动手

- **WHEN** 模型只查询过，收到纠正提示后仍然没有成功调用任何修改工具，继续回复 "Done ✓"
- **THEN** 系统 SHALL 发出如实的说明（这次没有真的操作成功、任务没有变化、请再说一遍），SHALL NOT 发出编造的成功回复

#### Scenario: 删除工具调用失败后仍然说删好了

- **WHEN** 模型查询成功，调用 `delete_task` 但失败了，随后回复 "Deleted ✓"
- **THEN** 系统 SHALL 按「只查询过、没有改动任务」处理，不发出这条回复并给出纠正提示

#### Scenario: 只查询之后正常的回复不被拦

- **WHEN** 用户问 "What do I have tomorrow?"，或要求删除一个不存在的任务，模型只调用 `query_tasks` 后回复任务清单、"I couldn't find a Gym task tomorrow, so there's nothing to delete."、或追问 "Which one: Gym at 7pm or Gym at 9am?"
- **THEN** 系统 SHALL 原样发出回复，SHALL NOT 触发纠正

#### Scenario: 问要不要标完成不被拦

- **WHEN** 模型没有改动任何任务，回复「这两条要不要都标完成？」
- **THEN** 系统 SHALL 原样发出回复

#### Scenario: 记住习惯后说记好了

- **WHEN** 模型调用 `update_user_habit` 成功后回复「记好了」
- **THEN** 系统 SHALL 原样发出回复，SHALL NOT 触发纠正

#### Scenario: 编造系统记录

- **WHEN** 模型没有成功改动任务，回复「（系统记录：这一轮实际新建 2 条任务）」
- **THEN** 系统 SHALL 不发出这段文字，并按声称办好处理

#### Scenario: 没调工具就说补记好了

- **WHEN** 模型没有成功调用任何修改工具，回复「个人主页也补上了，已标完成」并附带日期的清单行
- **THEN** 系统 SHALL 不发出这条回复并给模型纠正提示
