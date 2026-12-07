## Context

项目早期的需求和设计散在 codemap/zread 生成的代码导览、superpowers 的计划和过程日志、手写的需求设计文档（含两份 docx）、一套通用 SDD 模板和一份无关项目的样例里。今后只用 OpenSpec，这些旧文档要清理，但其中仍然成立的内容要先落到 OpenSpec。三路只读审计显示这些旧文档**大多已过期**：微信登录、微信支付、阿里云部署、后端语音转写接口、Redis 配额计数都已不存在；`openspec/prd.md、design.md、arch.md` 是通用模板，不是 OpenSpec 工具生成的。

## Goals / Non-Goals

**Goals**
- 为已实现但没有规格的 11 个能力补写基线规格，每条都能在下面的核对表里找到代码出处。
- 旧文档与代码不一致时以代码为准，并把差异记录在这里。
- 清理旧文档后，仓库里的需求、设计、决策只剩 `openspec/`；运维手册只留三份。

**Non-Goals**
- 不改任何运行代码、接口、数据库、部署。发现的代码问题只记录（见「已知差距」），不顺手改。
- 不迁移数据库 DDL 和接口清单：代码是唯一真相，旧文档已漂移。
- 不迁移微信登录/支付、阿里云部署、本地快速启动、OpenSpec 使用教程、过程日志。

## Decisions

### D1：以现在的代码为准，不照抄旧文档
每个能力由一个子代理先读真实代码再写规格，数字、时间、限制逐条核对；旧文档的说法只当线索。最典型的纠正：后端没有语音转写接口、主动问候在客户端本地生成、上下文窗口实际是 20 条、系统提示词的规则不止 5 条、配额不用 Redis。

### D2：基线规格只描述现状，包括现状里的缺陷
规格写「系统现在做什么」。发现现状和承诺不一致时（比如账号注销），规格如实写现状并加一句说明，缺陷记在下面的「已知差距」，留给以后单独开变更修，不在基线里悄悄改行为。

### D3：一个变更、11 个能力
这些能力互相引用（聊天流、工具、问候、配额），放在同一个变更里一起校验和归档，比拆成 11 个变更更容易保持一致。已有的 `chat/quota-check`、`chat/robot-tools`、`billing/credit-account`、`auth/*` 不重复，只在新规格里引用。

### D4：项目背景进 `openspec/config.yaml`，不新写设计规范
技术栈、约定、红线、界面基调写进 config 的 `context`，每次创建 OpenSpec 文档 AI 都会读到。不单独写 UI 设计规范：代码里没有集中的设计常量，旧 `design.md` 的 token 只有主色、页面背景、卡片圆角三项和代码一致，字体、气泡圆角、字号、导航结构（旧文档写两个标签，代码是三个）都对不上。

### D5：现有 12 个英文规格直接译成中文
翻译不改行为，直接改主规格文件，不走变更；`### Requirement:`、`#### Scenario:`、SHALL/MUST、WHEN/THEN 保持英文（校验器只认这些）。历史归档的变更不动。点数统一叫「点数」，不叫「积分」。

### D6：清理范围和安全措施
- 先备份：所有待删内容打包到仓库外 `~/mysecretary-旧文档备份-2026-12-02.tar.gz`（95 个文件，其中 `.zread/`、`CODEMAP.md`、`docs/code-map/`、两份 docx、`codemap-skills` 从没进过 git）；英文规格另备份到 `~/mysecretary-英文规格备份-2026-12-02.tar.gz`。
- 删除：`.zread/`、`CODEMAP.md`、`docs/`、`需求及设计文档/`、`sdd_reference/`、`.superpowers/`、`openspec/prd.md`、`openspec/design.md`、`openspec/arch.md`、`backend/README.md`、`frontend/README.md`、`.claude/skills/codemap-skills/`，以及 `.gitignore` 里已无意义的 `docs/superpowers/` 一行。
- 保留：`backend/SETUP.md`、`deploy/README.md`、`deploy/ses/use-case.txt` 和 `legal` 种子 html；`frontend/SETUP.md` 保留并重写（原来的「微信登录」「微信支付」两段已过期）。
- 两份 docx（用户协议、隐私政策更新稿）是 `backend/src/legal/seeds/*.html` 的子集（种子已改成邮箱登录、支付宝、AWS 新加坡和跨境条款），没有种子缺少的内容，可以删。

## 与旧文档的差异（以代码为准）

- **语音**：旧文档说后端有 `POST /chat/transcribe`（本地 SenseVoice 或阿里云 NLS）。代码里没有，聊天控制器只有 `POST /chat/messages` 和 `GET /chat/messages`；iOS 用系统语音识别在本机完成，Android 只弹提示让用户用键盘上的麦克风，从不调用识别。
- **主动问候**：旧文档说服务端处理。实际在客户端本地生成并展示，不调用模型、不入库、不扣点数（服务端的保存方法没有被调用）。
- **上下文窗口**：旧文档两处分别写 20 和 40。实际是先取最近 40 条再截最近 20 条发给模型。
- **系统提示词**：旧文档写 5 条规则，代码里有 9 条加两个禁止小节。
- **工具**：向模型开放 7 个（含 `update_user_habit`，旧文档没写）；机器人、机械臂、摄像头三个工具的源码还在但已停用。
- **配额**：旧文档说用 Redis 原子计数。代码没有任何 Redis 使用，`ioredis` 依赖和配置里的 `redis` 段是遗留；点数扣减用数据库的条件更新。
- **登录与支付**：旧文档里的微信登录、微信支付、`app.mode` 的 `wechat` 分支、阿里云部署、ngrok 地址都已不存在。
- **任务写入**：旧文档暗示前端可以直接增删改任务；代码里 `/tasks` 只有 GET，聊天工具是唯一写入路径。
- **`source` 字段**：实体注释里 `source=2`（拆解生成）从未被写入，`decompose_task` 写的是 1，批量排期写 3。
- **导航与页面**：旧设计文档写两个标签、7 个页面；代码是三个标签（聊天、日历、我的），13 条路由。
- **机器人超时**：旧计划写 ZMQ 超时 3000 ms，代码里底盘和机械臂都是 500 ms。

## 已知差距（只记录，未修改）

1. **账号注销没有清除数据（合规风险，建议优先处理）**：`DELETE /users/me` 只把账号状态置为已注销；响应和确认对话框写「30 天内清除」，隐私政策写「15 个工作日内删除或匿名化」，但代码里没有任何清除任务，两个承诺都没兑现，且两个时限彼此也不一致。
2. **刷新令牌不轮换**：客户端刷新时只保存新的访问令牌，丢掉服务端返回的新刷新令牌，所以刷新令牌有效期固定为登录起 30 天，活跃用户 30 天后也必须重新登录。
3. **夜间批量对用户手动日程的保护只靠提示词**：代码里算出了用户手动任务的日期集合，但写入循环没有使用；模型如果在同一天生成了不同标题的任务，会照常插入。
4. **Android 权限回调里清理旧日历事件用了不限范围的时间区间**：可能删到同步窗口之外、由本 App 写过的旧事件（不影响用户自己的日历事件，因为按描述里的标记匹配）。
5. **摄像头繁忙时前端仍显示「已拍摄照片」**：相机工具当前不对模型开放，暂无影响。
6. **杂项**：系统提示词里「任务查找与语义匹配」一节的编号和上一节重复；聊天历史查询里有一个未使用的「一个月前」变量；聊天页初始化的 `speech_to_text` 状态变量没有被使用；`update_user_habit` 追加的习惯文本没有清除入口。

## 逐能力核对表

下面是每个能力的「要求 → 代码出处」核对表，以及写规格时发现的旧文档差异和没能核实而省略的内容（出处的行号是 2026-12-02 的代码）。


### task/hierarchy

#### 要求 | 代码出处（文件:行号）

| 要求 | 代码出处（文件:行号） |
|------|----------------------|
| 四级模型（1=年/2=月/3=周/4=日） | backend/src/tasks/entities/task.entity.ts:38 |
| parent_id 外键 | backend/src/tasks/entities/task.entity.ts:28-33 |
| 日级别时间字段（startTime/endTime/estimatedDurationMin） | backend/src/tasks/entities/task.entity.ts:55-62 |
| 聊天是唯一写入路径（controller 无写入端点） | backend/src/tasks/tasks.controller.ts:1-63（全文无 @Post/@Put/@Patch/@Delete） |
| create_task 工具，source=1 | backend/src/chat/llm.service.ts:104-137 |
| decompose_task 工具，source=1 | backend/src/chat/llm.service.ts:184-223 |
| source=3 由批量排期写入 | backend/src/batch-compute/batch-compute.service.ts:188 |
| 级联删除保留 status=2 后代 | backend/src/tasks/tasks.service.ts:97-131 |
| GET /tasks/hierarchy | backend/src/tasks/tasks.controller.ts:40-46 和 tasks.service.ts:74-85 |
| GET /tasks/calendar-marks，排除 status=3 | backend/src/tasks/tasks.service.ts:28-50（第42行 status != 3） |
| GET /tasks/today（按用户时区） | backend/src/tasks/tasks.controller.ts:14-19 |
| GET /tasks/upcoming（30天，排除 status=3） | backend/src/tasks/tasks.controller.ts:22-29 和 tasks.service.ts:133-140 |
| GET /tasks/:id 含祖先链（递归 CTE） | backend/src/tasks/tasks.service.ts:52-72 |
| 用户数据隔离（所有查询带 userId） | backend/src/tasks/tasks.service.ts（多处 where userId） |

#### 与旧文档的差异

- 旧文档（PRD F-6.x、code-map）提到前端可以直接调用 REST API 创建/编辑/删除任务。**代码中 tasks.controller.ts 完全没有写操作端点**，唯一写入路径是 llm.service.ts 中的工具函数。spec 以代码为准。
- 旧文档（code-map/任务管理四级层次.md）描述 source=2 为"由上级任务拆解生成"。**实际代码中 decompose_task 工具写入 source=1**，source=2 在 task.entity.ts 注释中定义但从未被任何代码写入。

#### 未核实/省略

- 旧文档提到"周级别任务可以自动由月级别拆解"——代码中未发现自动拆解逻辑，仅有 AI 工具 decompose_task 由 LLM 触发；未写入 spec。
- 旧文档描述的"任务提醒/通知"功能——代码中未找到对应实现，省略。


### chat/streaming-reply

#### 要求 | 代码出处

| 要求 | 代码出处（文件:行号） |
|------|-------------------|
| POST /chat/messages 端点与 SSE 帧格式 | backend/src/chat/chat.controller.ts:34-69 |
| content 最长 500 字符 / inputType 字段 | backend/src/chat/chat.controller.ts:19-26 |
| 心跳每 2 秒一次（`: \n\n`） | backend/src/chat/chat.controller.ts:48 |
| 流终止与错误规范（ForbiddenException / 402 / 通用错误） | backend/src/chat/chat.controller.ts:54-68 |
| 用户消息在 LLM 调用前保存 | backend/src/chat/chat.service.ts:27-35 |
| 助手消息在 done 帧前保存（确保前端刷新时已入库） | backend/src/chat/chat.service.ts:69-87（注释"先存库，再发 done"） |
| relatedTaskIds 收集逻辑 | backend/src/chat/chat.service.ts:62-65 |
| role / inputType / countedInQuota 字段定义 | backend/src/chat/entities/chat-message.entity.ts:25-43 |
| isProactiveGreeting 字段 | backend/src/chat/entities/chat-message.entity.ts:36-37 |
| 历史分页：GET /chat/messages，before_id + limit 默认 20 | backend/src/chat/chat.controller.ts:71-79 |
| getHistory cursor 实现、降序再 reverse | backend/src/chat/chat.service.ts:96-111 |
| 用户隔离（userId 过滤） | backend/src/chat/chat.service.ts:97-98 |
| 客户端流解析（\n\n 切帧，data: 前缀） | frontend/lib/services/api_service.dart:200-214 |
| 客户端 type=text 累加 / type=done 刷新历史 / type=error 设 errorCode | frontend/lib/providers/chat_provider.dart:101-130 |
| 乐观渲染用户消息 | frontend/lib/providers/chat_provider.dart:81-96 |
| TTS pendingSpeech 触发 | frontend/lib/pages/chat/chat_page.dart:273-278 |
| 上下文窗口：DB 取 40，slice(-20) 传给 LLM | backend/src/chat/chat.service.ts:40-44；backend/src/chat/llm.service.ts:423 |

#### 与旧文档的差异

1. **上下文条数**：旧文档在某些地方写 20，另一处写 40。真实情况：数据库查询取 40 条（`take: 40`），但传给模型的历史通过 `history.slice(-20)` 截取为最近 20 条。两个数字都对，但含义不同。规范中明确描述了两个数字的各自含义。
2. **主动问候持久化**：旧文档暗示主动问候会通过服务端 `saveProactiveGreeting` 保存到 DB。实际上当前客户端通过 `addProactiveGreeting` 仅添加到本地状态，不调用后端接口。`saveProactiveGreeting` 方法存在但在当前问候流程中未被调用。
3. **旧文档提到的"心跳 30s"**：代码中实际为 2 秒（`setInterval(() => ..., 2000)`）。

#### 未核实/省略

- 旧文档中提及消息可能有"关联日历事件"的字段——代码中 ChatMessage 实体无此字段，省略。
- 旧文档中提及"语音消息上传"（非语音转文字）的流程——代码中 inputType=2 仅标记为"语音转文字"，实际处理与 inputType=1 完全一致，无音频文件上传逻辑，省略。


### chat/llm-tools

#### 要求 | 代码出处

| 要求 | 代码出处（文件:行号） |
|------|-------------------|
| 7 个工具目录（buildTools 返回数组） | backend/src/chat/llm.service.ts:325 |
| query_tasks 工具定义 | backend/src/chat/llm.service.ts:75-102 |
| create_task 工具定义（source=1, status=1） | backend/src/chat/llm.service.ts:104-137 |
| update_task 工具定义（status 1/2/3） | backend/src/chat/llm.service.ts:139-168 |
| delete_task 工具定义（级联逻辑在 description） | backend/src/chat/llm.service.ts:170-182 |
| decompose_task 工具定义（max 30 条子任务） | backend/src/chat/llm.service.ts:184-223 |
| sync_calendar 工具定义（只返回提示文本） | backend/src/chat/llm.service.ts:225-234 |
| update_user_habit 工具定义 | backend/src/chat/llm.service.ts:236-254 |
| MAX_ROUNDS = 10 | backend/src/chat/llm.service.ts:429 |
| 超出 MAX_ROUNDS 推送 done outputTokens=0 | backend/src/chat/llm.service.ts:487-488 |
| tool_result 事件推送 | backend/src/chat/llm.service.ts:462 |
| 工具执行异常处理 | backend/src/chat/llm.service.ts:463-467 |
| DeepSeek 默认配置（temperature=0.3） | backend/src/chat/llm.service.ts:63-69 |
| Claude 配置（temperature=0.3, maxTokens=4096, model=claude-sonnet-4-6） | backend/src/chat/llm.service.ts:40-53 |
| API Key 占位符检测（fail-fast） | backend/src/chat/llm.service.ts:42-44（Claude）；57-59（DeepSeek） |
| 机器人工具注释停用 | backend/src/chat/llm.service.ts:256-325（注释块） |
| 用户隔离（userId 闭包） | backend/src/chat/llm.service.ts:73（`const userId = user.id`） |

#### 与旧文档的差异

1. 旧文档 ADR-1（.zread page 11）将工具数量描述为"6 个任务工具"，当前代码共 7 个（增加了 `update_user_habit`）。
2. 旧文档未提及 `decompose_task` 的 30 条子任务上限，代码 schema 中有 `.max(30)` 未在旧文档中体现。
3. 旧文档描述 DeepSeek 为"默认"但未说明 Claude 是否支持，当前代码两者均实现完整，通过 `llm.provider` 配置切换。

#### 未核实/省略

- 旧文档提到"工具调用结果缓存"——代码中无此逻辑，省略。
- 旧文档提到"模型最大 token 限制为 8192"——代码中 DeepSeek 未设置 maxTokens（使用模型默认值），只有 Claude 设置了 4096，旧文档数字无法核实，省略。


### chat/assistant-behavior

#### 要求 | 代码出处

| 要求 | 代码出处（文件:行号） |
|------|-------------------|
| 助手人格与语气（"私人秘书"，微信风格） | backend/src/chat/llm.service.ts:337（系统提示第一行） |
| 禁止技术词汇（ID/JSON/API 等） | backend/src/chat/llm.service.ts:395-401（═══ 禁止 ═══ 节） |
| 回复格式（第一行≤15字，· 格式，不问确认） | backend/src/chat/llm.service.ts:369-400（═══ 汇报格式 ═══ 节） |
| `·` 开头行渲染为任务卡片 | frontend/lib/pages/chat/widgets/message_bubble.dart:98-105 |
| `· 任务名 · 时间` 解析逻辑 | frontend/lib/pages/chat/widgets/message_bubble.dart:125-130 |
| 创建前先 query_tasks（规则 1） | backend/src/chat/llm.service.ts:345（规则 1） |
| 时间自估不问用户（规则 2） | backend/src/chat/llm.service.ts:346（规则 2） |
| 目标立即拆解为日任务（规则 3） | backend/src/chat/llm.service.ts:347（规则 3） |
| 周期性日程逐日创建不加配套（规则 5） | backend/src/chat/llm.service.ts:349（规则 5） |
| sync_calendar 由客户端自动执行（规则 6） | backend/src/chat/llm.service.ts:350（规则 6） |
| 语义匹配宽日期范围（规则 6-7，标号重复） | backend/src/chat/llm.service.ts:354-358（═══ 任务查找 ═══ 节） |
| 主动推断完成（规则 8-9） | backend/src/chat/llm.service.ts:360-366（═══ 主动推断 ═══ 节） |
| 用户时区注入（dateStr/timeStr） | backend/src/chat/llm.service.ts:331-332 |
| 睡眠/工作时段注入 | backend/src/chat/llm.service.ts:339-341 |
| 习惯文本注入（habitSection） | backend/src/chat/llm.service.ts:333-335 |
| appendPromptHabit 追加逻辑（换行分隔，不覆盖） | backend/src/users/users.service.ts:43-49 |
| 三段式问候触发逻辑 | frontend/lib/pages/chat/chat_page.dart:120-176 |
| 晨间问候 SharedPreferences key | frontend/lib/pages/chat/chat_page.dart:138（day_greeting_$today） |
| 晚间问候 SharedPreferences key | frontend/lib/pages/chat/chat_page.dart:139（night_greeting_$today） |
| 日间进展问候 2 小时窗口 | frontend/lib/pages/chat/chat_page.dart:169（hour ~/ 2） |
| addProactiveGreeting（本地状态，不调用 LLM） | frontend/lib/providers/chat_provider.dart:139-151 |
| isProactiveGreeting 气泡标签"智能问候" | frontend/lib/pages/chat/widgets/message_bubble.dart:46-61 |
| 用户默认时区 Asia/Shanghai | backend/src/users/entities/user.entity.ts:46 |
| morningGreetingTime 默认 07:00 | backend/src/users/entities/user.entity.ts:52 |
| nightSummaryTime 默认 21:00 | backend/src/users/entities/user.entity.ts:48 |

#### 与旧文档的差异

1. **旧文档（PRD F-2.x）描述主动问候通过服务端推送**：实际实现完全在客户端（`_checkAndSendGreeting` in chat_page.dart），服务端的 `saveProactiveGreeting` 方法在当前问候流程中未被调用。规范按代码实际行为描述。
2. **旧文档列出"5 条规则"**：系统提示代码中实际有 9 条编号规则（其中 6 号重复出现在两个节中），外加「汇报格式」「禁止」两节，合计规则更多。规范枚举了代码中所有可观察行为，不限于 5 条。
3. **禁止 Markdown**：旧文档未明确提及，代码系统提示的「禁止」节明确列出"禁止表格、Markdown 标题、**加粗**、*斜体*"。

#### 未核实/省略

- 旧文档提到"节假日感知排期"——系统提示代码中无此逻辑，省略。
- 旧文档提到"多语言（英文）支持"——系统提示固定中文，无多语言逻辑，省略。


### planning/nightly-batch

#### 要求 | 代码出处（文件:行号）

| 要求 | 代码出处（文件:行号） |
|------|----------------------|
| Cron `0 2 * * *` | backend/src/batch-compute/batch-compute.service.ts:40 |
| 服务器时区 Asia/Shanghai | backend/Dockerfile:19（TZ=Asia/Shanghai） |
| windowStart = runDate，windowEnd = +30 天 | backend/src/batch-compute/batch-compute.service.ts:58-59 |
| fetchData：加载 status=1 的 level 1/2/3 | batch-compute.service.ts:124-130 |
| fetchData：加载窗口内 level=4 | batch-compute.service.ts:132-141 |
| generateSchedule：LLM 调用及 JSON 解析 | batch-compute.service.ts:145-196 |
| 无高层级目标时跳过 LLM | batch-compute.service.ts:146-148 |
| LLM Prompt 中传入 source=1 任务作为保护 | batch-compute.service.ts:163-166 |
| writeTasks：source=1 任务永不被 update | batch-compute.service.ts:210（find 条件 source !== 1） |
| 生成任务 source=3 | batch-compute.service.ts:188 |
| 逐用户循环，单用户 try-catch 隔离 | batch-compute.service.ts:43-52 |
| 写入 batch_compute_logs | batch-compute.service.ts:79-106 |
| 日志字段：status/tasksCreated/tasksUpdated/errorMessage/durationMs | batch-compute.service.ts:84-90 和 entities/batch-compute-log.entity.ts |
| 聊天窗口封锁（02:00–05:00）引用 | backend/src/chat/quota.service.ts:15-18（引用 openspec/specs/chat/quota-check） |

#### 与旧文档的差异

- 旧文档（code-map/夜间批量排期.md、PRD F-3.x）描述批量计算在"02:00–05:00 维护窗口"内完成，并提到"封锁 AI 聊天"。**代码中批量计算仅在 02:00 触发（单次运行），封锁逻辑在 quota.service.ts 而非 batch-compute.service.ts**；spec 仅描述触发时刻，封锁部分引用而不重复。
- 旧文档描述"用户作息来自用户配置中心"。**代码直接从 user 实体（sleepStartTime/sleepEndTime/workStartTime/workEndTime）读取**，以字符串形式嵌入 LLM Prompt；spec 以代码为准。

#### 未核实/省略

- 旧文档（PRD 8.3）提到"批量计算前发送推送通知告知用户"——代码中未找到推送相关实现；省略。
- 旧文档描述 `batch_compute_log` 有 status=3（部分成功）——entity 注释中有此定义（batch-compute-log.entity.ts:34），但 service 代码中只写 1（成功）或 2（失败），从不写 3；未写入 spec，作为差异记录。


### calendar/sync

#### 要求 | 代码出处（文件:行号）

| 要求 | 代码出处（文件:行号） |
|------|----------------------|
| 触发时机1：聊天页面打开 | frontend/lib/pages/chat/chat_page.dart:114（_onPageOpen → syncTodayIfNeeded） |
| 触发时机2：AI 对话完成 | frontend/lib/providers/chat_provider.dart:157（onMessageDone → syncToday） |
| 触发时机3：日历页面初始化 | frontend/lib/pages/calendar/calendar_page.dart:22（init → syncTodayIfNeeded） |
| 同步范围 today + 30 天（服务端） | backend/src/tasks/tasks.controller.ts:26-28（Date.now() + 30 * 86400 * 1000） |
| start_time 和 end_time 均非 null 才写入 | frontend/lib/services/calendar_service.dart:21（if startTime == null \|\| endTime == null continue） |
| status!=3 排除 | backend/src/tasks/tasks.service.ts:139（status !== 3） |
| 幂等性：删旧写新（iOS） | frontend/ios/Runner/AppDelegate.swift:214-217（删除 notes contains "[mysecretary:"） |
| 幂等性：删旧写新（Android） | frontend/android/app/src/main/kotlin/.../MainActivity.kt:122-129（DESCRIPTION LIKE '%[mysecretary:%'） |
| iOS EKEventStore + "我的秘书"日历 | frontend/ios/Runner/AppDelegate.swift:197-240 |
| Android CalendarContract | frontend/android/app/src/main/kotlin/.../MainActivity.kt:117-150 |
| Ack 端点 POST /calendar-sync/ack | backend/src/calendar-sync/calendar-sync.controller.ts:27-30 |
| ack 表 calendar_sync_acks | backend/src/calendar-sync/entities/calendar-sync-ack.entity.ts |
| 权限失败不发 ack | frontend/lib/providers/calendar_provider.dart:84-99（success==false 时不调用 reportCalendarSyncAck） |

#### 与旧文档的差异

- 旧文档（iOS 前端设计文档）描述"每日首次打开触发同步"。**代码每次聊天结束都会同步**（chat_provider.dart:157），并非仅每日首次；spec 以代码为准。
- 旧文档（code-map/日历同步.md）描述同步范围为"今天起 31 天"。**服务端返回 30 天**（today + 30 * 86400000），dart 客户端过滤用 `today.add(Duration(days: 31))`，但服务端是限制因素；spec 写"30 天"。

#### 未核实/省略

- 旧文档提到"iOS 同步成功后在任务记录上回写 synced_to_system_calendar=true"——task.entity.ts 有该字段（第77行），但 calendar-sync 相关代码未读写该字段；未写入 spec。
- 旧文档描述的"同步失败重试机制"——代码中未发现重试逻辑，失败直接返回 false；省略。


### voice/input

#### 要求 | 代码出处（文件:行号）

| 要求 | 代码出处 |
|------|---------|
| iOS 使用原生 SFSpeechRecognizer，locale zh-CN | frontend/ios/Runner/AppDelegate.swift:69 |
| MethodChannel 名称 `com.example.mysecretary/speech` | frontend/lib/pages/chat/chat_page.dart:36; AppDelegate.swift:34 |
| `_useNativeSpeech = Platform.isIOS` | chat_page.dart:38 |
| iOS 按住说话（Listener onPointerDown/Up） | chat_page.dart:402-410 |
| 计时器显示"松开发送 Xs" | chat_page.dart:448 |
| 8 秒静音超时（silenceTimer 8.0） | AppDelegate.swift:127 |
| shouldReportPartialResults = false | AppDelegate.swift:87 |
| Android 仅显示 SnackBar 提示 | chat_page.dart:425-430 |
| 权限被拒 PERMISSION_DENIED SnackBar | chat_page.dart:223-227; AppDelegate.swift:59 |
| inputType: 2 语音消息 | chat_page.dart:220; chat.controller.ts:24 |
| 后端无转写接口，仅有 POST/GET messages | backend/src/chat/chat.controller.ts:34, 71 |
| maxTextLength = 500 | frontend/lib/config/app_config.dart:19; chat.controller.ts:21 |
| flutter_tts, 语言 zh-CN, 语速 0.55 | chat_page.dart:84-85 |
| voiceReplyEnabled 控制 TTS | chat_page.dart:273-277 |
| 切换语音开关持久化 updateSettings | chat_page.dart:261 |
| `speech_to_text` 插件仅初始化，不用于实际识别 | chat_page.dart:33, 76-80 |

#### 与旧文档的差异

- 旧文档（01-Android前端设计文档.md, 02-iOS前端设计文档.md）提及"Android 弹出系统 RecognizerIntent 对话框"。但实际代码（`chat_page.dart:421-430`）中 Android 路径只显示 SnackBar 提示用户使用键盘麦克风，不调用 RecognizerIntent。本规范按代码实际行为描述。
- 旧文档描述 `speech_to_text` 插件作为主要识别方式之一。实际代码中 `_sttAvailable` 变量初始化后从未在识别流程中使用；实际识别均通过 MethodChannel 完成。本规范省略了 speech_to_text 的可用性作为功能描述。
- 旧文档提及"backend ASR/transcribe endpoint"。经验证 `backend/src/chat/chat.controller.ts` 仅有 POST/GET messages 两个端点，无任何语音上传或转写接口。本规范明确描述"后端无转写接口"。

#### 未核实/省略

- 旧文档中提到的最大录音时长（除 8 秒静音超时外是否有硬性最大时长限制）：AppDelegate 中未见最大时长限制，只有 8 秒静音超时。省略最大时长要求。
- Android MethodChannel `startSpeech` 实现：AppDelegate.swift 仅为 iOS 实现；Android 侧 MainActivity.kt 未在提供的代码中找到。Android 实际上不走 MethodChannel，仅显示 SnackBar（已验证于 chat_page.dart）。


### legal/consent

#### 要求 | 代码出处（文件:行号）

| 要求 | 代码出处 |
|------|---------|
| GET /legal/terms、GET /legal/privacy（@Public）| backend/src/legal/legal.controller.ts:11-26 |
| GET /legal/version（@Public）| legal.controller.ts:23-27 |
| POST /legal/agree（需认证）| legal.controller.ts:29-32 |
| getDocument 返回 { version, html } | legal.service.ts:19-23 |
| getVersion 返回 { termsVersion, privacyVersion } | legal.service.ts:25-32 |
| agreeToTerms 验证版本并更新 termsVersion/termsAgreedAt | legal.service.ts:36-43; users.service.ts:55-60 |
| LEGAL_CURRENT_VERSION = '2026-12-02' | legal.seed.ts:10 |
| onModuleInit 比对版本、事务更新 | legal.seed.ts:21-37 |
| 用户协议和隐私政策共用同一版本号 | legal.seed.ts:8 |
| GoRouter redirect 检查 lastKnownTermsVersion vs lastAgreedTermsVersion | main.dart:79-84 |
| fetchVersion 写入 lastKnownTermsVersion SharedPreferences | legal_provider.dart:44-47 |
| agreeToTerms 写入 lastAgreedTermsVersion SharedPreferences | legal_service.dart:27-30 |
| PopScope(canPop: false) | legal_reconfirm_page.dart:43 |
| 未勾选时按钮置灰 opacity: 0.5 | legal_reconfirm_page.dart:122 |
| WebView JavaScript 禁用 | legal_page.dart:28 |
| 加载失败提示 | legal_page.dart:65-70 |

#### 与旧文档的差异

- 旧文档（SPEC-legal-consent.md）可能描述了"登录时"检查协议版本。实际代码在 GoRouter redirect 回调中检查，属于"每次导航时"而非仅登录时。
- 旧文档可能描述了服务端存储"privacyVersion"同意记录。实际代码中 `users` 表只有 `terms_version` 和 `terms_agreed_at` 两个字段（用户协议），无单独的隐私政策同意记录字段。POST /legal/agree 也仅传 terms version。本规范按代码描述。

#### 未核实/省略

- 旧文档中提到的"同意历史记录表"（如果有）：数据库实体（user.entity.ts）中未见独立的同意历史表，仅在 users 表存最新同意记录。省略历史记录要求。
- 版本号格式约束：代码中定义为 varchar(20)，格式为日期字符串，未有正则校验。省略格式要求。


### user/profile-settings

#### 要求 | 代码出处（文件:行号）

| 要求 | 代码出处 |
|------|---------|
| GET /users/me 返回字段列表 | backend/src/users/users.controller.ts:15-29 |
| PATCH /users/me/settings 可更新字段 | users.service.ts:7-16; users.controller.ts:33-37 |
| 数据库字段默认值 | users/entities/user.entity.ts:46-67 |
| timezone 默认 Asia/Shanghai | user.entity.ts:46 |
| nightSummaryTime 默认 21:00:00 | user.entity.ts:49 |
| morningGreetingTime 默认 07:00:00 | user.entity.ts:52 |
| voiceReplyEnabled 默认 true | user.entity.ts:55 |
| sleepStartTime 默认 23:00 | user.entity.ts:58 |
| sleepEndTime 默认 07:00 | user.entity.ts:60 |
| workStartTime 默认 09:00 | user.entity.ts:63 |
| workEndTime 默认 18:00 | user.entity.ts:65 |
| DELETE /users/me 返回 message '账户已注销，数据将在30天内清除' | users.controller.ts:43 |
| deactivate 仅将 status 设为 2 | users.service.ts:51-53 |
| 客户端确认对话框含"此操作不可逆" | settings_page.dart:396 |
| 注销后客户端清除 token 并跳登录页 | settings_page.dart:404-406 |
| 时区自动同步逻辑 | auth_provider.dart:38-42 |

#### 与旧文档的差异

- 旧文档（03-后端API设计文档.md）可能描述 GET /users/me 返回 email 字段。实际代码中 users.controller.ts 的 getMe() 方法未包含 email，以代码为准。
- 旧文档可能未包含 `userPromptHabit` 字段（仅供内部 appendPromptHabit 使用），该字段不在 GET /users/me 返回值中，故本规范不描述它。

#### 未核实/省略

- `nickname` 修改接口：users.controller.ts 和 UpdateSettingsDto 中未包含 nickname 更新，settings_page.dart 也未提供昵称编辑入口。省略此项。
- `avatarUrl` 修改：settings_page.dart 中有头像选择（本地索引），但 updateSettings 未传 avatarUrl 给后端（使用 avatarProvider 本地保存）。省略服务端头像更新要求。


### auth/session-guard

#### 要求 | 代码出处（文件:行号）

| 要求 | 代码出处 |
|------|---------|
| JwtAuthGuard 以 APP_GUARD 全局注册 | backend/src/app.module.ts:84 |
| @Public() 装饰器定义 IS_PUBLIC_KEY | backend/src/common/decorators/public.decorator.ts:2-3 |
| JwtAuthGuard 检查 IS_PUBLIC_KEY | common/guards/jwt-auth.guard.ts:25-27 |
| POST /auth/email/send-code 公开 | auth.controller.ts:60 |
| POST /auth/register 公开 | auth.controller.ts:68 |
| POST /auth/login 公开 | auth.controller.ts:75 |
| POST /auth/password/reset 公开 | auth.controller.ts:83 |
| POST /auth/refresh 公开 | auth.controller.ts:92 |
| POST /auth/logout 公开 | auth.controller.ts:100 |
| GET /legal/terms、/legal/privacy、/legal/version 公开 | legal.controller.ts:11, 17, 23 |
| POST /billing/alipay/notify 公开 | billing.controller.ts:59 |
| GET /health 公开 | health.controller.ts:10（通过 grep 确认） |
| JWT payload 仅含 sub | auth.service.ts:117 |
| accessToken 有效期默认 2h | auth.service.ts:119 |
| refreshToken 有效期默认 30d | auth.service.ts:122 |
| isSessionRevoked：无邮箱、status!=1、iat<passwordUpdatedAt | auth/session.util.ts:8-14 |
| 客户端 401 拦截 + 刷新 | frontend/lib/services/api_service.dart:43-58 |
| 刷新返回 401 -> 清 token + sessionExpired | api_service.dart:71-76 |
| 刷新网络错误不清 token | api_service.dart:77-79 |
| /auth/* 路径 401 不触发刷新 | api_service.dart:44 |
| @CurrentUser() 装饰器 | common/decorators/current-user.decorator.ts |

#### 与旧文档的差异

- 旧文档（身份认证与JWT生命周期.md）可能描述刷新 token 返回新的 refreshToken。实际代码（auth.service.ts:127-135 refreshTokens 方法）仅返回新的 accessToken 和 refreshToken（通过 generateTokens），客户端（api_service.dart:68）只存储 accessToken，不更新本地 refreshToken。这是一个潜在的滚动刷新缺失问题。
- access token 和 refresh token 有效期依赖配置文件，代码默认值分别为 2h 和 30d，以代码默认值记录。

#### 未核实/省略

- 是否有 token 轮换（refresh 时 refresh token 本身是否更新）：api_service.dart:68 中 `_refreshToken` 方法调用 refresh 接口后只 write `access_token`，不保存新的 refresh_token，说明客户端不轮换 refresh token。服务端 refreshTokens 会生成新的 refreshToken（generateTokens），但客户端丢弃它。这意味着 refresh token 有效期不会刷新，到期后用户必须重新登录。省略此行为的显式要求（属于现有实现的特性，不是已声明的能力）。


### robot/control

#### 要求 | 代码出处

| 要求 | 代码出处（文件:行号） |
|------|-------------------|
| ZMQ 底盘端点 `tcp://localhost:5556` | backend/src/robot/robot.service.ts:7 |
| ZMQ 底盘超时 500ms | backend/src/robot/robot.service.ts:8 |
| 线速度常量 0.25 m/s | backend/src/robot/robot.service.ts:5 |
| 角速度常量 0.5 rad/s | backend/src/robot/robot.service.ts:6 |
| ChassisCmd source="secretary", priority=2 | backend/src/robot/robot.service.ts:35,47,48,56,67 |
| move 方向速度映射 | backend/src/robot/robot.service.ts:73-80 |
| rotate vz ±0.5 | backend/src/robot/robot.service.ts:54 |
| wait 不发 ZMQ 报文 | backend/src/robot/robot.service.ts:63-65 |
| finally best-effort stop | backend/src/robot/robot.service.ts:35-37 |
| 并发互斥 isExecuting | backend/src/robot/robot.service.ts:13,16-18 |
| ZMQ 机械臂端点 `tcp://localhost:5557` | backend/src/arm/arm.service.ts:5 |
| 机械臂超时 500ms | backend/src/arm/arm.service.ts:6 |
| 机械臂默认速度 500 | backend/src/arm/arm.service.ts:7 |
| home() 发送 joints:{} | backend/src/arm/arm.service.ts:18-20 |
| 机械臂并发互斥 isExecuting | backend/src/arm/arm.service.ts:23 |
| 关节角度限制（gripper 0-90, base ±180 等） | backend/src/chat/llm.service.ts:302-309（注释中） |
| 机械臂速度限制 100-3000 | backend/src/chat/llm.service.ts:307（注释中） |
| rpicam-jpeg 640x480 -t 500 | backend/src/camera/camera.service.ts:22-27 |
| IMAGE_PREFIX = `__IMAGE_JPEG__` | backend/src/camera/camera.service.ts:10 |
| 摄像头 isCapturing 并发互斥 | backend/src/camera/camera.service.ts:18 |
| 摄像头图像以 image_url block 传入模型 | backend/src/chat/llm.service.ts:470-477 |
| 三个工具注释掉，不向模型开放 | backend/src/chat/llm.service.ts:11-14, 325 |
| 计划迁移到独立容器的注释 | backend/src/chat/llm.service.ts:10 |

#### 与旧文档的差异

| 项目 | 旧文档 (2026-10-22-robot-control-design.md) | 实际代码 |
|------|--------------------------------------------|---------  |
| ZMQ 底盘超时 | 3000ms（计划文档及旧 progress.md 均写 3000ms） | **500ms**（robot.service.ts:8） |
| ZMQ 机械臂超时 | 旧文档未提（机械臂是事后添加） | 500ms（arm.service.ts:6） |
| control_robot 工具描述 | 有轻微措辞差异 | 注释中描述与规范基本一致 |
| 摄像头功能 | 旧设计文档标记"Out of Scope" | 已实现，commit e5583a3 |
| 底盘地址来源 | 旧文档说"hardcoded constant，合适的单 Pi 场景" | 已确认无配置键 |

#### 未核实 / 省略

- 机械臂关节物理角度是否与底层 homebot 固件定义一致，本规范仅取 Zod schema 注释中的数值。
- `rpicam-jpeg` 命令是否在所有 Raspberry Pi OS 版本上均可用（依赖具体系统配置）。
- 配置文件中 **无任何** 机器人相关键；端点和超时均为源码中硬编码常量，无法通过 config.yaml 覆盖。
