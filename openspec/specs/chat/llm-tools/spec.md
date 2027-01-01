## Purpose

定义当前向模型提供的全部工具目录（名称、用途、关键参数与数据效果）：8 个固定工具、联网搜索启用时的 `web_search`、测试账户的 `reset_test_account`、装着练习计划时的 `preview_plan` 和 `schedule_plan`，加当前用户已安装插件的能力（见 `plugin/chat`）；以及工具轮次上限及超限行为、工具调用结果的客户端可见事件、所有工具的用户隔离方式，以及模型供应商选择逻辑（DeepSeek 与 Claude 均支持，启动时若 API Key 为占位符则立即失败）。机器人/机械臂/摄像头三个工具已暂时停用，详见 openspec/specs/chat/robot-tools。

## Requirements

### Requirement: 向模型提供的工具目录

系统 SHALL 在每次对话时向模型提供以下 8 个固定工具；此外，仅当联网搜索已启用时（见 `chat/web-search`），SHALL 再提供 `web_search`；仅当当前用户是测试账户时（见 `auth/test-account`），SHALL 再提供 `reset_test_account`；仅当当前用户装着计划时（官方的拆解方案，或者有练习计划的自建插件），SHALL 再提供 `preview_plan` 和 `schedule_plan`，它们的说明里关于计划 SHALL 只有每份计划的编号、名字和开始时说的那句话，SHALL NOT 带计划的内容；最后加上当前用户已安装插件的能力（规则见 `plugin/chat`）。除此之外 SHALL NOT 提供其他工具。任何工具调用都只能操作当前认证用户自己的数据：

| 工具名 | 用途 | 关键参数 | 数据效果 |
|--------|------|---------|---------|
| `query_tasks` | 按日期范围和层级查询任务 | level（可选，1=年/2=月/3=周/4=日）、period_start、period_end | 只读 |
| `create_task` | 创建任意层级的新任务 | level、title、period_start、period_end；日级别需 start_time、end_time | 写入新任务，source=1，status=1 |
| `update_task` | 修改任务字段（标题、时间、状态等） | task_id；status（1=未完成 2=已完成 3=已取消 4=没做到，只用于年/月/周目标）；outcome_note（没做到的原因，见 `task/goal-outcome`） | 更新现有任务；写不进去时返回错误、什么都不改（日级任务传 4，给不是没做到的任务只写原因，没说要改什么）；照计划排的目标改了最后一天、取消或没做到时，一起删掉了几次练习写在结果里，规则见 `plugin/goal-plans` |
| `delete_task` | 删除任务 | task_id | 级联删除未完成子任务；已完成子任务保留并解除父子关系；下级目标和还算在别的目标里的任务留下（见 `task/hierarchy`） |
| `decompose_task` | 将年/月/周目标批量拆解为日级别子任务 | parent_task_id；sub_tasks 列表（最多 30 条） | 批量写入日级别子任务；父目标正在照计划排、计划仍装着时失败，不写任何任务 |
| `undo_last_change` | 撤销上一次对话里对任务做的整批改动 | 无 | 回退最近一批尚未撤销的新建、修改、删除（含级联删除） |
| `sync_calendar` | 普通账户：告知系统日历由手机 App 写，在手机上说的这次对话结束后就写，在网页上说的要打开手机 App、切到「日历」（见「说清楚系统日历由手机 App 写」）；只写今天起 30 天内的任务，今天以前的不会写进手机日历；测试账户：如实告知测试账户不写系统日历、不发通知 | 无 | 无数据变更，仅返回提示文本 |
| `update_user_habit` | 追加用户习惯/偏好到档案 | content（一句话描述） | 追加（换行分隔）到 users.user_prompt_habit 列 |
| `web_search`（仅联网搜索启用时提供） | 联网搜索实时信息 | query（搜索问题）、depth（快档/深档，缺省快档） | 不改任务数据；向用户余额扣搜索费，规则见 `chat/web-search` |
| `reset_test_account`（仅测试账户提供） | 清空测试账户的数据 | 无 | 按 `user/test-account-reset` 清空并恢复初始值；只在用户明确要求清理、清空或重置数据时调用 |
| `preview_plan`（仅装着计划时提供） | 给用户看照计划怎么排，也用来看改时间、重新开始会怎么排 | plan_id（只能是装着的）；days（星期几）、time（几点）、start_date（从哪天开始）、start_stage（从第几段开始）都可选，用户说了才带 | 不改任务；回复下方附一张怎么排的卡片，规则见 `plugin/goal-plans` |
| `schedule_plan`（仅装着计划时提供） | 用户同意之后，照刚给看过的那份排进日程 | plan_id | 建目标和 30 天内的练习，或者把还没做的换成新的；没给看过的失败，不改任何任务 |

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

- **WHEN** 已安装《表达力 12 周》的用户看过从第 1 阶段开始怎么排、说行，模型调用 `schedule_plan`，plan_id 是 `plan-expression-12w`
- **THEN** 系统 SHALL 建一个记着这份方案、第 1 阶段和第一次练习那天的月级目标，结束日期 SHALL 是那天起第 12 周的最后一天，30 天内的练习 SHALL 一起建好

#### Scenario: 子任务超过 30 条

- **WHEN** 模型调用 `decompose_task` 时 sub_tasks 有 31 条
- **THEN** 这次调用 SHALL 失败并返回带 `error` 的结果，SHALL NOT 写入任何子任务

#### Scenario: 把日级任务改成没做到

- **WHEN** 模型对一条日级任务调用 `update_task`，status 传 4
- **THEN** 工具 SHALL 返回带 `error` 的结果，这条任务 SHALL NOT 有任何变化，SHALL NOT 多出可以撤销的修改

#### Scenario: 没装计划就没有这两个工具

- **WHEN** 系统为一个没有安装任何计划的用户构建工具列表
- **THEN** 工具列表 SHALL NOT 包含 `preview_plan` 和 `schedule_plan`

#### Scenario: 编号不是装着的

- **WHEN** 模型调用 `preview_plan` 时 plan_id 写了一个没装的计划
- **THEN** 工具 SHALL 返回错误，SHALL NOT 出卡片

#### Scenario: 照计划排的目标不能再拆

- **WHEN** 目标正在照俯卧撑计划排，模型对它调用 `decompose_task`
- **THEN** 工具 SHALL 返回错误并让秘书改用 `preview_plan`，SHALL NOT 建任何任务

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

每个工具调用成功执行后，系统 SHALL 推送 `{type: "tool_result", tool: <工具名>, result: <结果字符串>}` 事件给客户端。若工具执行抛出异常，result SHALL 为 `"工具执行出错: <错误信息>"`，模型仍可看到该错误结果并决定下一步。`web_search` 的 result SHALL 只是一句占位说明（搜索成功时为「[已联网搜索，消耗 N 点]」，没有成功时为「[联网搜索没有成功，未扣点]」），SHALL NOT 包含搜索词、网址或任何搜索结果原文。

#### Scenario: 任务创建工具结果可见

- **WHEN** 模型调用 `create_task` 并成功创建任务
- **THEN** 客户端 SHALL 收到 `type: "tool_result"` 事件，result 中包含 `done: true` 和新任务 ID

#### Scenario: 工具执行失败

- **WHEN** 任意工具执行时抛出异常
- **THEN** 系统 SHALL 推送包含错误描述的 `type: "tool_result"` 事件，并将错误信息作为工具结果传给模型

#### Scenario: 联网搜索结果不下发原文

- **WHEN** 模型调用 `web_search` 并成功
- **THEN** 客户端收到的 `tool_result` 的 result SHALL 只是一句占位说明并带上扣点数，SHALL NOT 含搜索结果的标题、网址或摘要

#### Scenario: 联网搜索没有成功

- **WHEN** 模型调用 `web_search`，搜索失败或余额不够
- **THEN** 客户端收到的 `tool_result` 的 result SHALL 是「[联网搜索没有成功，未扣点]」

### Requirement: 撤销上一次修改

系统 SHALL 把同一条用户消息触发的整轮对话里对任务的所有改动（`create_task`、`update_task`、`delete_task`、`decompose_task`、`schedule_plan`）记为一个批次，并记录每次改动前的任务状态以及删除时受影响的整棵子树。模型 SHALL 通过 `undo_last_change` 工具撤销上一次修改：系统 SHALL 在单个数据库事务里倒序回退当前用户最近一批尚未撤销的改动，按删除任务的规则移除该批新建任务及其子树（未完成的下级删除，已完成的下级保留并解除挂载）、把修改过的任务恢复为改动前的全部字段、恢复被删除的任务及被连带删除的子树并重新挂回被解挂的已完成子任务；撤销完成后该批次 SHALL 标记为已撤销，再次撤销才会回退更早的一批。撤销 SHALL 保留任务原有编号，SHALL 只作用于当前用户自己的数据，SHALL NOT 影响其他用户；当前这一轮自身正在记录的批次 SHALL NOT 被本轮撤销，同一轮对话里 SHALL 最多成功撤销一批，重复调用 SHALL 返回带 `error` 的结果且不再改动任务；同一轮里 `schedule_plan` 已经排好过的，`undo_last_change` SHALL 返回带 `error` 的结果、不改动任务，由秘书请用户再说一次。撤销成功的结果 SHALL 包含按用户时区格式化的该批改动创建时间，系统提示词 SHALL 要求助手在撤销成功后告诉用户撤销的是几点的那次修改。没有可撤销改动时工具 SHALL 返回带 `error` 的结果且不修改任何数据。撤销本身 SHALL NOT 产生新的可撤销批次。当用户说「撤销刚才的修改」「撤销上一次修改」「改回去」等时，助手 SHALL 调用 `undo_last_change`，且只有工具返回成功后才能声称撤销完成。

#### Scenario: 一次对话改动多个任务后整批撤销

- **WHEN** 一条用户消息触发了新建两条任务、修改一条任务和删除一条带子任务的任务，随后用户说「撤销刚才的修改」
- **THEN** `undo_last_change` SHALL 在一次调用里删除这两条新建任务、把修改的任务恢复为改动前字段、恢复被删除的任务及其子任务并重新挂回已完成子任务，结果 SHALL 与这条消息之前一致

#### Scenario: 多次对话逐批撤销

- **WHEN** 用户先有一批任务改动，随后又有一批任务改动，然后连续两次要求撤销
- **THEN** 第一次撤销 SHALL 只回退最近一批改动，第二次撤销 SHALL 回退更早一批，已经撤销过的批次 SHALL NOT 被重复撤销

#### Scenario: 撤销删除恢复子树

- **WHEN** 一次对话删除了一个带未完成子任务和已完成子任务的目标，用户要求撤销
- **THEN** 系统 SHALL 恢复目标、未完成子任务和已完成子任务的原有记录及父子关系，保持原任务编号不变

#### Scenario: 同一句里又说行又说撤销

- **WHEN** 俯卧撑改到早上 7 点以后，用户看过改到 8 点怎么排，回了一句"行，还是撤销吧"，这一轮里先排好了，又调用 `undo_last_change`
- **THEN** 撤销 SHALL 返回 `error`，练习 SHALL 都是 8 点，SHALL NOT 越过这一次去撤"改到 7 点"、让同一天有两次练习；用户再说一次撤销，SHALL 回到 7 点

#### Scenario: 没有可撤销修改

- **WHEN** 当前用户没有尚未撤销的任务改动，模型调用 `undo_last_change`
- **THEN** 工具 SHALL 返回带 `error` 的结果，任务数据和撤销批次 SHALL NOT 发生变化，助手 SHALL 如实告知没有可撤销的修改

#### Scenario: 只撤销当前用户的数据

- **WHEN** 用户 A 和用户 B 都有尚未撤销的任务改动，用户 A 要求撤销
- **THEN** 系统 SHALL 只回退用户 A 最近一批改动，用户 B 的任务和撤销历史 SHALL 保持不变

#### Scenario: 没有调用工具不能声称撤销成功

- **WHEN** 用户要求撤销上一次修改，模型没有调用 `undo_last_change` 却回复「撤销好了」
- **THEN** 系统 SHALL 按「声称办好必须有工具调用支撑」处理，不发出这条回复，并给模型纠正提示要求调用 `undo_last_change`

#### Scenario: 撤掉刚排好的计划

- **WHEN** 照俯卧撑计划排进了 1 个目标和 13 条练习，用户接着说「撤销刚才的修改」
- **THEN** 这个目标和 13 条练习 SHALL 都没有了，夜间排期 SHALL NOT 再为它排

### Requirement: 模型供应商选择

系统 SHALL 在启动时读取 `llm.provider` 配置（默认为 `deepseek`）。若配置为 `claude`，则使用 Claude API（默认模型 `claude-sonnet-4-6`，temperature=0.3，maxTokens=4096，开启 streaming 模式）；否则使用 DeepSeek（OpenAI 兼容接口，默认模型 `deepseek-chat`，temperature=0.3，不开 streaming 模式）。DeepSeek 调用 SHALL NOT 为估算用量去下载分词表，用量取接口返回的数。若对应的 API Key 为占位符值（`YOUR_DEEPSEEK_API_KEY` 或 `YOUR_CLAUDE_API_KEY`）或为空，系统 MUST 在启动阶段抛出错误，拒绝启动。

#### Scenario: 使用 DeepSeek（默认）

- **WHEN** `llm.provider` 未配置或值为 `deepseek`，且 deepseek.api_key 已填写
- **THEN** 系统 SHALL 使用 DeepSeek Chat 模型处理所有对话请求

#### Scenario: 使用 Claude

- **WHEN** `llm.provider` 配置为 `claude`，且 claude.api_key 已填写
- **THEN** 系统 SHALL 使用 Claude 模型（默认 claude-sonnet-4-6）处理所有对话请求，maxTokens 上限为 4096

#### Scenario: API Key 为占位符时启动失败

- **WHEN** API Key 配置为占位符字符串
- **THEN** 系统 SHALL 在启动时立即抛出错误，导致应用启动失败

#### Scenario: 分词表网站连不上

- **WHEN** 使用 DeepSeek，分词表网站连不上，模型已经回完
- **THEN** 这次调用 SHALL 照常返回回复和接口给的用量，SHALL NOT 等待分词表下载

### Requirement: 未提供工具的来源保留

`control_robot`、`control_arm`、`capture_image` 三个工具的源代码 SHALL 保留在代码库中但以注释形式停用，SHALL NOT 出现在向模型提供的工具列表中。相关规范详见 openspec/specs/chat/robot-tools。

#### Scenario: 机器人工具不出现在工具列表

- **WHEN** 系统构建工具列表
- **THEN** 工具列表 SHALL 不包含 `control_robot`、`control_arm` 或 `capture_image`

### Requirement: 声称办好必须有工具调用支撑

当助手这一轮没有成功调用过任何工具（没有调用，或调用都失败了；联网搜索 `web_search` 成功不算在内），而它的回复声称已经创建、安排、写入、删除、修改或标记了任务（包括直接贴出「· 名称 · 时间」格式的日程清单，时间前带日期的也算；「补上了」「补好了」「已标完成」「删掉了」「挪到…了」「记完了」、英文句首的 "Deleted <名称>" 这类说法也算；否定句和问句（如「要都标完成吗？」）不算；模型自己写出条数不为零的「系统记录」也算）时，系统 SHALL NOT 把这条回复发给用户，也 SHALL NOT 把它存入聊天记录；系统 SHALL 改为给模型一条纠正提示，要求它：安排、修改、删除任务就调用对应的工具完成，只是询问情况就先查询再如实回答，然后继续对话。每次用户发来消息，这样的纠正 SHALL 最多进行一次。纠正之后模型仍然没有成功调用工具、回复仍在声称办好时，系统 SHALL 回复一句如实的说明（这次没有真的操作成功，任务没有变化，请用户再说一遍；这一轮给用户看过怎么排的，改为先说还没有改动任何任务，再发出给看时写好的那句话；早就照看过的排好了的，改为说早就排好了、这次没有改动任务；前面给看过、这一轮没去排就说排好了的，改为说没有改动任何任务、练习还没有照给他看过的那份排，要照它排再说一声"行"），SHALL NOT 发出任何编造的成功信息。这一轮已经成功调用过任务修改工具（`create_task`、`update_task`、`delete_task`、`decompose_task`、`schedule_plan`、`undo_last_change`）时，系统 SHALL NOT 做这项检查；联网搜索 `web_search` 成功 SHALL NOT 算作成功调用过工具。这一轮成功调用过工具，但只是查询之类的只读工具、没有成功调用任何修改工具时（删除、撤销都要先查到任务，模型常常查完就直接回一句「Deleted ✓」），系统 SHALL 只对明确的“我办好了”做同样的检查并纠正一次：第一人称的完成态（中文如「已经帮你删了」「删好了」，英文如 "I've deleted it"）、一两个词的完成说法（英文如 "Deleted ✓"、"Done"、"Undone"）、对勾，以及没有调用过 `undo_last_change` 却说撤销好了。这类回合 SHALL NOT 把「· 名称 · 时间」清单、被动句、状态句（如“那个任务已经不在了”）和还没动手的话当作声称办好，因为查询结果里本来就可以有这些；这一轮联网搜索成功过时，英文只认第一人称的完成态。模型文字里照抄的「系统记录」（任意位置、全角或半角括号、中英文）SHALL 在做这项检查之前去掉。问句按句子去掉，它前面已经说办好的话照样检查（如「删好了～还有别的吗？」）。只查询过的回合里，「挪到…了」「排好了」SHALL 只在读得出是助手自己做的时候算（带「帮你」、回复开头的「已挪到」「好的，挪到」、或带对勾）；说现状或说用户自己做过的话（「周会挪到周四了」「你昨天删掉了」「2 meetings are set」）SHALL NOT 拦。这一轮给用户看过怎么排（`preview_plan`），或者前面给看过、还没照着排（用户这句是在问事情的除外；开头就答应、后面又问一句的，算答应），而这一轮还没排进日程时，「排好了」「已经排好」「已安排好」「安排上了」「已经改成…了」和英文的 "It's scheduled"（后面跟着时间的也算）SHALL 一律算，后面跟「的」的（「已经排好的那天不动」）SHALL NOT 算；用户早就排好了、又说一次行，秘书如实说已经排好了的 SHALL NOT 算，同一段话里说别的事办好了的照样算；什么工具都没有成功调用时，英文的 "It's scheduled"（后面不直接跟时间、条件，也不是在等用户答话的）同样算。这一轮记住过用户习惯（`update_user_habit` 成功）时，回复里的「记好了」「记下了」SHALL NOT 当作声称改了任务。纠正提示 SHALL 说明这一轮只查询过、任务没有变化，并点名 `delete_task`、`update_task`、`create_task`、`decompose_task` 和 `undo_last_change`；用户装着计划时，纠正提示 SHALL 再说明：用户同意了给看过的排法就调用 `schedule_plan`，还在等用户同意就再问一遍、不要说排好了。关于撤销完成态的说法（如「撤销好了」「已经撤销过了」「已撤销，没有更早的」）SHALL 按本轮是否调用过 `undo_last_change` 判断：没有调用过该工具时 SHALL 按声称办好处理；这一轮调用过 `undo_last_change`（即使它返回没有可撤销的修改）时，撤销类说法 SHALL NOT 触发这项纠正，但其他任务成功声明仍按上述规则检查。这一轮联网搜索成功过时，「声称办好」SHALL 只按两类说法判断：一是完成态说法（如「排好了」「安排好了」「建好了」「记好了」「改好了」「删了」）和带「帮你、为你、给你」的动作说法；二是「· 名称 · 时间」格式的清单。不带「帮你、为你、给你」的「已（经）＋动词」（如「已经安排在 12 月 25 日开票」）在联网搜索成功的回合里 SHALL NOT 被当作声称办好，以免把正确的问答回复拦掉。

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

#### Scenario: 给看过就说排好了

- **WHEN** 用户说"开始练俯卧撑"，模型调用 `preview_plan` 之后回复"排好了，第一次今晚 19:30"
- **THEN** 系统 SHALL NOT 发出这句，SHALL 纠正一次；重新给出的回复 SHALL 是在问用户这样行不行，SHALL NOT 建任何任务

#### Scenario: 给看过以后纠正一次还说排好了

- **WHEN** 接着上一条，模型收到纠正提示以后仍然回复"排好了，第一次今晚 19:30"
- **THEN** 系统 SHALL 先说还没有改动任何任务，再发出给看时写好的那句（从哪一段开始、哪几天几点、先排几次、这样行不行），SHALL NOT 说这次没有操作成功

#### Scenario: 说行却没排

- **WHEN** 秘书给看过俯卧撑怎么排，用户回"行"，模型没有调用任何工具，或者只查了日程，就回复"给你安排上了！第一次今晚 19:30"
- **THEN** 系统 SHALL NOT 发出这句，SHALL 纠正一次；纠正以后还这么说的，SHALL 告诉用户没有改动任何任务、练习还没有照给他看过的那份排

#### Scenario: 还没说行，问的是别的事

- **WHEN** 秘书给看过俯卧撑怎么排，用户没有说行，问"明天的会安排好了吗？"，模型查过日程以后回复"明天的会已经安排好了"
- **THEN** 系统 SHALL 原样发出回复

#### Scenario: 早就排好了，别的事没办

- **WHEN** 俯卧撑早就照看过的排好了，用户说"行，另外明天的会改到下午三点"，模型只调用了 `schedule_plan`，回复"早就排好了，明天的会也改好了"
- **THEN** 系统 SHALL NOT 发出这句，SHALL 纠正一次

### Requirement: 说清楚系统日历由手机 App 写
普通账户问能不能同步到系统日历时，`sync_calendar` 的返回和系统提示词 SHALL 说明：写系统日历的是手机 App，在手机上说的，这次对话结束后就写；在网页上说的，打开手机 App、切到「日历」看一眼就会写。SHALL NOT 让用户以为网页会写系统日历，也 SHALL NOT 说「打开手机 App 就会写」：还没更新的旧版 App 从后台切回来时不写，切到「日历」看一眼新旧版都会写（见 `calendar/sync`「同步触发时机」）。

#### Scenario: 在网页上问
- **WHEN** 用户在网页上问「能同步到我的日历吗」
- **THEN** 秘书 SHALL 说明打开手机 App、切到「日历」看一眼就会写进系统日历，SHALL NOT 说网页会同步

### Requirement: 纠正日志不含回复内容

因「声称办好必须有工具调用支撑」而拦下回复时，系统 SHALL 记一条日志说明发生了什么（没有调用工具，或只查询过），SHALL NOT 记录回复或用户消息的任何内容。

#### Scenario: 拦下回复时记日志

- **WHEN** 模型没调用工具就回复「排好了」，系统拦下它
- **THEN** 日志 SHALL 说明模型没有调用工具就声称办好，SHALL NOT 含回复里的文字

### Requirement: 说记过了、查过了要先查

这一轮没有成功调用过任何工具（联网搜索成功过的不在此列），而回复说某件事已经记过、建过，或说助手自己查过了时，系统 SHALL NOT 发出也 SHALL NOT 存下这条回复，SHALL 要求模型先查用户所指那一天再答。问句、否定句、说用户习惯的句子 SHALL NOT 算。这次纠正和「声称办好」的纠正合计每条用户消息最多一次；纠正后仍不查时，系统 SHALL 按请求语言如实说这次没有查记录、记没记过说不准。

#### Scenario: 照着昨天的聊天说记过了

- **WHEN** 昨天聊天里记过一件事，今天用户说今天又做了，模型没调工具就回「已经记过了」
- **THEN** 系统 SHALL 拦下，模型查询后发现今天没有，SHALL 补建今天这条

#### Scenario: 今天确实记过

- **WHEN** 模型查到今天已有这条任务后回「已经记过了」
- **THEN** 系统 SHALL 原样发出，SHALL NOT 重复建

#### Scenario: 没查就说查过了

- **WHEN** 模型没调工具就回「我查了今天，确实有一条」
- **THEN** 系统 SHALL 拦下并要求先查

### Requirement: 工具里的季、拆不拆和归属

任务工具 SHALL 支持：层级取值加 5=季；`create_task`、`update_task` 对目标可带「拆不拆」，新建目标没带时按不拆；`create_task`（日级）、`update_task` 可带所归的目标，`update_task` 可清掉归属；`query_tasks` 的结果带上目标拆不拆和任务归到哪个目标。建日级任务时把不拆的目标当上级给出的，系统 SHALL 改记为归属。`decompose_task` 对不拆的目标 SHALL 失败。归属和拆不拆写不进去时（不是自己的目标、拆出来的任务改归属、照计划排的改成不拆、日级任务带拆不拆）SHALL 返回错误、什么都不改。

#### Scenario: 把不拆的目标当上级
- **WHEN** 模型建一条日级任务，上级给的是一个不拆的目标
- **THEN** 任务 SHALL 归到这个目标，SHALL NOT 成为它拆出来的任务

#### Scenario: 拆不拆的目标
- **WHEN** 模型对不拆的目标调用 `decompose_task`
- **THEN** SHALL 返回错误、SHALL NOT 建任务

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
