# 技术架构与部署架构

> 概览文档。每项能力的需求与行为以 `openspec/specs/` 为准，运维细节以 [`deploy/README.md`](../deploy/README.md) 为准。
> 架构决策与红线以 [`openspec/arch.md`](../openspec/arch.md) 为准，本文是细节导览。

## 1. 技术栈

| 层 | 选型 |
|---|---|
| 客户端 | Flutter（Dart ≥ 3.3）、Riverpod 状态管理、go_router 路由、dio（含 SSE 流式读取与 401 自动刷新）、flutter_secure_storage 存令牌、table_calendar、device_calendar（写系统日历）、flutter_tts（朗读）、record（麦克风 PCM 流）、web_socket_channel（语音转写连接）、webview_flutter（协议页）、url_launcher（在系统浏览器打开链接）、tobias（支付宝 SDK，仅 Android） |
| 网页 | React、React Router、Vite、TypeScript、Vitest（`web/`） |
| 后端 | NestJS 12、TypeScript、TypeORM、`@nestjs/schedule`（定时任务）、`@nestjs/throttler`（限流）、Swagger |
| AI | LangChain.js（工具调用）、LangGraph.js（夜间排期）、DeepSeek（默认）或 Claude；联网搜索（可选）用 Tavily |
| 数据 | PostgreSQL（云端 RDS 16） |
| 外部服务 | curryxu.com 登录服务（取公钥、同步昵称）、Amazon Transcribe（语音转文字）、支付宝开放平台（`alipay-sdk`）、AWS S3（ai-daily 桶，只读新闻数据） |
| 云端 | AWS ECS Fargate（ARM64）、ALB、RDS、ECR、Secrets Manager、ACM、Route 53、CloudWatch、SNS、Budgets；可选的错误分诊再加 Lambda、DynamoDB |
| 部署 | bash 脚本 + CloudFormation（三个栈，第三个是可选的错误分诊）、Docker |
| 测试 | 后端 vitest、前端 flutter_test、部署脚本用假命令做离线测试 |

## 2. 系统总览

```mermaid
flowchart LR
  subgraph Phone["手机"]
    App["Flutter App"]
    Cal["系统日历"]
    Pay["支付宝 App"]
  end
  Browser["浏览器（网页版）"]
  subgraph AWS["AWS ap-southeast-1"]
    ALB["ALB"]
    API["NestJS 后端<br/>(Fargate)"]
    DB[("RDS PostgreSQL")]
    Login["curryxu.com 登录服务"]
    S3["S3（ai-daily 桶）"]
  end
  LLM["DeepSeek / Claude"]
  Search["Tavily 搜索（可选）"]
  Alipay["支付宝开放平台"]

  App -- "REST + SSE" --> ALB --> API
  Browser -- "网页文件 + REST + SSE" --> ALB
  API --> DB
  API -- "工具调用" --> LLM
  API -- "联网搜索" --> Search
  API -- "取公钥校验令牌、同步昵称和语言" --> Login
  App -- "写入日程" --> Cal
  App -- "拉起支付" --> Pay
  Browser -- "打开付款页" --> Alipay
  Alipay -- "异步通知" --> ALB
  API -- "下单 / 查询 / 退款" --> Alipay
  API -- "读新闻数据（只读）" --> S3
```

界面和助手支持中文和英文（`zh` / `en`），App 在设置页和登录页提供语言切换入口，助手按请求语言回复。界面语言和 curryxu.com 账号共用，见第 4 节。

几条贯穿全局的约定（都写在 `openspec/config.yaml`）：

- 所有接口都在 `/api` 前缀下，只有给负载均衡器用的 `GET /health` 留在根路径。
- 默认所有接口要登录（全局 `JwtAuthGuard`），只有健康检查、支付宝回调、插件授权回调、账号注销通知、站长后台取数、客户端崩溃上报这几处用 `@Public()` 豁免；Swagger 在 `/api/docs`。
- 所有按用户的查询都带 `user_id`，不得越权。
- 点数以「毫点」整数存储（1 点 = 1000 毫点），入账和扣点都靠数据库条件更新保证恰好一次，不依赖 Redis。
- 配置只读 `backend/config.yaml`（不提交，模板是 `config.example.yaml`）；云端的 `config.yaml` 在容器启动时现场生成。

## 3. 后端模块

`backend/src/` 下按能力分模块，`AppModule` 把它们装配起来：

| 模块 | 职责 |
|---|---|
| `session` | 用公钥校验登录服务的访问令牌、第一次访问时建资料并赠点、测试账户请求头、昵称和语言与账号同步 |
| `users` | 个人资料与设置、习惯文本、账号注销与数据清除 |
| `chat` | SSE 聊天接口（请求可带页面上下文 `context`）、聊天历史、`LlmService`（聊天 Agent）、发送前余额预检 |
| `tasks` | 年、季、月、周目标和日级任务的查询；按周、月、季、年复盘的统计（只读，算在任务最初定的那一期）和到期目标及结果；任务内容的写入只走聊天，客户端只有四处例外：勾选日级任务的完成状态（`PATCH /tasks/:id/completion`，只改状态和随之记下的完成时间，不进撤销批次）、删除日级任务（`DELETE /tasks/:id`）、记目标结果（`PATCH /tasks/:id/outcome`）、给日级任务选归属目标（`PATCH /tasks/:id/goal`），后三种每次记成单独一批撤销记录；按当前用户解析聊天请求带来的页面上下文；记录任务改动批次供「撤销上一次修改」整批回退 |
| `review-advice` | 秘书按一期（周、月、季、年）的复盘数据写建议：有写好了还没看过的直接给，否则查余额、占位、单独调一次模型（25 秒超时，不带工具和聊天记录）、扣点、保存；没写出来不扣点、旧的保留；存着的建议在复盘页聊天时交给聊天 Agent |
| `review-categories` | 复盘的「时间花在哪」：打勾的事按目标和分类汇总；用户点「AI 归类」时分批调模型（只发任务标题、盖得住的目标标题和级别、已有类名），归成一批扣一批点；分类按标题摘要存，默认关着 |
| `batch-compute` | 夜间排期 Agent，写批量运行日志；依赖 `plugins`、`tasks`：照练习计划排的目标，按目标上记着的日子和时间接着排到窗口最后一天（`plan-continue.ts`，纯代码、不调用模型），其余要拆、没过期的目标交给模型；硬检查同一目标同一天不重复（归到目标的任务也算）；排期之后把最近 7 天里日期已过、仍未完成的日级任务挪到后面（`overdue-reschedule.ts`，纯代码、不调用模型） |
| `calendar-sync` | 记录客户端同步系统日历的结果 |
| `billing` | 点数账户与流水、套餐、订单；`billing/alipay` 下是支付宝下单、验签、对账、退款 |
| `legal` | 用户协议、隐私政策的版本管理（启动时自动灌入种子文本）与同意记录 |
| `feedback` | 用户反馈：`POST /feedback` 校验、限流、写 `user_feedback`；每分钟的定时任务同步调用分诊 Lambda，把它开成 GitHub Issue |
| `plugins` | 官方插件目录（`PluginRegistry`）、运行时（`PluginRuntime`，30 秒超时、输出检查）、安装与卸载接口、聊天接入（`PluginChatBridge`）；账号连接服务（`PluginConnectionService`：发起授权、公开 OAuth 回调、续期、断开，以及填密钥连接；AES-256-GCM 加密存储访问凭证和密钥）；`plugins/mcp` 是 MCP 客户端，`plugins/personal-notes` 是个人笔记插件的共用部分，`plugins/youdao-notes` 是有道云笔记，`plugins/yinxiang-notes` 是印象笔记；`plugins/ai-news` 是每日AI新闻的读源、生成与扣点；`plugins/feishu-notes` 是飞书笔记插件；`plugins/goal-plans` 提供官方方案的文件加载，和官方、自建计划共用的纯函数：哪几天几点（`plan-schedule.ts`）、给用户看的一句话和卡片（`plan-summary.ts`）、按计划填任务（`plan-tasks.ts` 的 `practiceRow`），供 `chat` 和 `batch-compute` 使用，不引用 `tasks` 模块；`plugins/recipes` 是用户自建插件（插件包检查、通用执行器 `RecipeProvider`、用途和例子、预览和试写、记录本服务）；`PluginDirectory` 按请求聚合官方 + 用户自建插件；`GET /plugins` 每一项带上设好的到点提醒（几点、哪几天、说什么），由手机自己排通知 |
| `client-errors` | `POST /client-errors`（公开）：接收网页和 App 的崩溃上报，校验、限流、换算网页堆栈，记成 ERROR 日志；不建表 |
| `analytics` | 使用统计：`POST /events` 收客户端的界面事件，业务模块在提交之后经同一个写入口记结果事件；按 `events.json` 校验，用户编号换成带密钥的摘要再存；每天 03:30 汇总到 `usage_daily`，并删掉满 180 天的原始事件 |
| `health` | 存活检测，不依赖数据库和任何外部服务 |
| `robot` `arm` `camera` | 机器人控制，**未装配**进应用，今后放独立容器 |

REST 接口一览（均在 `/api` 下，除标注外都要登录）：

| 分组 | 接口 |
|---|---|
| 用户 | `GET /users/me`、`PATCH /users/me/settings`、`GET/DELETE /users/me/habit`、`DELETE /users/me`（注销） |
| 测试账户 | `POST /test-account/switch`、`POST /test-account/reset`（都要登录；切换要求调用者在 `test_account.owner_user_ids` 名单里，清空只有测试账户自己能调；规格见 `auth/test-account`、`user/test-account-reset`） |
| 聊天 | `POST /chat/messages`（SSE；请求体可带可选的 `context`：日历页带选中的日期，详情页带任务编号，复盘页带周期编号，回答插件的到点提问时带插件编号）、`GET /chat/messages?before_id=&limit=` |
| 任务 | `GET /tasks`、`/tasks/today`、`/tasks/upcoming`、`/tasks/calendar-marks`、`/tasks/review`（可带 `view=week\|month\|quarter\|year` 或 `period=2026W53\|2026-12\|2026-Q4\|2026`，都不带是当月）、`/tasks/hierarchy`、`/tasks/:id`（日级任务多返回归属和可选目标，目标多返回结果和归到它的事）；`PATCH /tasks/:id/completion`、`/tasks/:id/outcome`（只收目标，`{ status: 1\|2\|4, note? }`）、`/tasks/:id/goal`（只收没有上级的日级任务，`{ goalId }`）；`DELETE /tasks/:id`（只收日级任务） |
| 复盘建议 | `GET /review-advice?period=`（没写过时 `advice` 为空）、`POST /review-advice`（正文 `{ period, seen? }`，`seen` 是页面上那份的 `writtenAt`，存着更晚的就直接返回、不扣点；否则调模型、按输出扣点；没有可写的 400，点数不够 402，上一份还在写 409，没写出来 502 不扣点） |
| 复盘归类（默认关，关着 404） | `GET /review-categories?period=`、`POST /review-categories/classify`（`{ period }`，一次归一批；402、409、502）、`PUT /review-categories/label`（`{ taskId, major, sub }`）、`POST /review-categories/goal`（`{ taskIds, goalId, accept }`） |
| 日历同步 | `POST /calendar-sync/ack` |
| 计费 | `GET /billing/packages`、`/billing/quota`、`/billing/orders`；`POST /billing/alipay/orders`、`/billing/alipay/web-orders`（网页下单）、`/billing/orders/:id/refund`；`GET /billing/alipay/orders/:id`；`POST /billing/alipay/notify`（公开，靠验签保护）；`POST /billing/iap/verify`（苹果内购，保留未开放） |
| 协议 | `GET /legal/terms`、`/legal/privacy`（公开）、`/legal/version`；`POST /legal/agree` |
| 反馈 | `POST /feedback`（每用户每天最多 5 条，超出返回 429） |
| 插件 | `GET /plugins`、`GET /plugins/:id`、`POST/DELETE /plugins/:id/installation`、`GET /plugins/:id/page?name=`、`POST /plugins/:id/actions`、`GET /plugins/daily-cards`、`POST /plugins/:id/connection/start`、`DELETE /plugins/:id/connection`、`GET /plugins/oauth/callback`（`@Public()`，仅挂 `ThrottlerGuard`，不需要登录）；`connection/start` 可带 `client: 'web'`，回调对网页发起的授权返回 302 跳回网页版 `/plugins/<编号>?connect=<结果>`，对手机发起的返回 HTML 页面；自建插件：`GET /plugins/builder`、`POST /plugins/mine/preview`（建好以后的样子，按场合排，不调模型）、`POST /plugins/mine/try`（试写一次：`{ mode: 'write'\|'daily', prompt, material? }` → `{ text }`，调模型、按输出扣点，不保存；不在名单 403，没写要求或太长 400，点数不够 402，没写出来 502 不扣点）、`POST /plugins/mine/plan-draft`（让 AI 按一句话起草练习计划：`{ wish, language }` → `{ name, start, stages }`，调模型、按输出扣点，不保存；50 秒超时，请求断开就停、不扣点；不在名单 403，没写或太长 400，点数不够 402，没起草出来 502 不扣点）、`POST /plugins/mine`、`GET /plugins/mine/:id`、`PUT /plugins/mine/:id`、`DELETE /plugins/mine/:id`（增删改查，仅限插件主人；`GET /plugins/builder` 写在 `plugins.controller.ts` 的 `@Get(':id')` 之前） |
| 崩溃上报 | `POST /client-errors`（`@Public()`，请求体上限 16KB；同一 IP 每小时 20 条、全部每小时 60 条，超出返回 429；成功返回 204） |
| 使用统计 | `POST /events`（一批最多 100 条，请求体上限 64KB；每账号每分钟 60 次，超出返回 429；成功返回 204，没配密钥时也返回 204 但不存） |
| 运维 | `GET /health`（根路径，无前缀） |

## 4. 登录与会话

```mermaid
sequenceDiagram
  participant App as App / 网页
  participant Login as 登录服务
  participant API as 秘书后端
  App->>Login: 登录（邮箱、密码）
  Login-->>App: 访问令牌（15 分钟）和刷新令牌
  App->>API: 带访问令牌请求
  API->>Login: 按 kid 取公钥（缓存）
  API-->>App: 第一次访问时建资料、赠点
  App->>Login: 访问令牌过期后续期
  App->>API: PATCH /users/me/settings（改昵称）
  API->>Login: POST /api/auth/nickname/sync（本人令牌）
  Login-->>API: 昵称和修改次数
  API-->>App: 保存后返回
```

- App 用 `Authorization` 头，网页用登录服务发的 Cookie；Cookie 写请求和语音握手要求 `Origin` 是秘书自己。
- 站长后台（curryxu.com/admin）由登录服务调 `GET /api/internal/owner/todo` 取等审核和被反映问题的插件：只认它签的 60 秒后台取数令牌，主体要在插件审核人名单里。
- 后台的统计走 `GET /api/internal/owner/overview`、`POST /api/internal/owner/users`、`POST /api/internal/owner/user`，认证相同：只读使用记录和插件安装记录，关掉使用统计的账号只回「关了」，每一步操作只给拼好的中文句子。
- 改密码和封禁最长 15 分钟后生效；注销由登录服务通知 `/api/internal/account-events`，立即生效。
- 昵称和 curryxu.com 账号共用，秘书存一份副本（令牌带 `nickname_rev` 时启用，登录服务 2026-12-28 起带）：
  - 在账号页改的：令牌里的 `nickname_rev` 比库里大时，秘书更新昵称。
  - 在秘书里改的：先调同步接口（最多等 5 秒），成功才保存。返回 400 原样回给客户端；超时或其他失败返回 503，这次请求什么都不改。返回的次数不比库里大时不存昵称，仍算成功。
  - 两边次数都是 0、昵称不一样：以秘书的为准，后台调同步接口（带 `ifRev: 0`，最多等 2 秒），不影响原请求；失败后 1 分钟内不重试，返回 400 的本进程内不再试。秘书昵称为空时直接用令牌里的。
  - 测试账户的昵称只存在秘书，不调登录服务。
- 界面语言（`zh` / `en`）也和 curryxu.com 账号共用，秘书在 `users.language`、`users.language_rev` 存一份副本（令牌带 `language_rev` 时启用）。次数 0 表示账号没选过。
  - 在别处改的：令牌里的 `language_rev` 比库里大时，秘书更新语言。
  - 在秘书里点选的：客户端发 `PATCH /users/me/settings` 的 `accountLanguage`，后端调 `POST /api/auth/language/sync`（最多等 5 秒），成功后返回的次数比库里大才存。返回 400 原样回给客户端；超时或其他失败返回 503，这次请求什么都不改。`accountLanguage` 不能和 `nickname` 同一个请求（400）。
  - 只有用户点选才写账号：启动、登录、恢复会话都不发语言写请求，失败不补写，也没有昵称那种首次对齐。
  - 旧版客户端的 `language` 字段只存秘书，且只在库里次数为 0 时写。
  - 测试账户跟主人的语言：进测试账户时抄主人那一行，在测试账户里点选写的是主人账号。
  - 令牌不带 `language_rev` 时不外调：资料里 `languageRev` 报 0，`accountLanguage` 只存秘书、不动次数。
  - App 和网页的取值顺序：`languageRev` 大于 0 用账号语言并记到本机；否则用本机记的，其次秘书记录，最后系统（浏览器）语言。退出登录后保留最后一次的语言。

## 5. 支付流程（支付宝）

接入过程、官方文档对照和踩过的坑见 [支付宝集成](alipay-integration.md)。

```mermaid
sequenceDiagram
  participant App
  participant API as 后端
  participant Alipay as 支付宝

  App->>API: POST /billing/alipay/orders {packageId}
  Note over API: 价格、点数全由服务端按套餐决定
  API->>Alipay: 签名生成支付串
  API-->>App: orderStr
  App->>Alipay: 通过支付宝 App 付款
  Alipay->>API: POST /billing/alipay/notify（异步通知）
  Note over API: 验签 + 核对收款方、金额、订单
  API->>API: 订单置已付 + 点数入账（同一事务，恰好一次）
  API-->>Alipay: success
  App->>API: GET /billing/alipay/orders/:id（轮询确认）
```

- **只认支付宝服务器的验签通知**（或后端主动向支付宝查询的结果），App 自己报告的「成功」不算数。
- **网页**：`POST /billing/alipay/web-orders` 返回付款地址，浏览器在同一个标签页打开它，付完由支付宝带着订单号跳回 `/billing`，网页再按订单号查状态；支付宝带回来的「成功」同样不算数。网页用另一个支付宝应用（`alipay.web`），查单、退款、验通知都按订单的平台挑应用，没配置时网页下单返回「还没开通」。
- 兜底：每分钟向支付宝查询超过 1 分钟还没结果的订单；订单 30 分钟未付款就先让支付宝关闭交易再关闭本地订单。
- 退款：用户在充值页对符合条件的订单（两个月内、点数一点没用）申请，系统先扣点再向支付宝全额退款；失败会把点数加回，结果不确定时订单停在「退款中」由后台每分钟重试。在支付宝商家平台手动全额退手机订单时，`TRADE_CLOSED` 通知也会自动扣回点数；网页订单默认没有这条通知，要手工扣，步骤见 [`deploy/README.md`](../deploy/README.md)。
- 开发模式（`app.mode: dev_test`）：下单后直接标记已付并入账，不联系支付宝。

## 6. 前端结构

```
frontend/lib/
├── main.dart             路由、主题；路由守卫：没登录去登录页，登录还在但没连上去「连不上」页，协议有新版本去重新确认页
├── config/app_config.dart  apiBaseUrl（可用 --dart-define 覆盖）、alipaySandbox
├── pages/                login / register / forgot_password / onboarding / chat / calendar /
│                         task_detail / billing / settings / about / feedback / legal
├── providers/            Riverpod：auth、chat、calendar、billing、legal
├── services/             api_service（dio、SSE、令牌与 401 刷新）、billing_api、
│                         calendar_service（写系统日历）、alipay_payment、legal_service、
│                         task_reminder/（任务通知和插件提醒的调度器、通知库适配器）、
│                         crash/（崩溃上报）、page_tracker（当前页面模板）
├── models/               user、task、chat_message、credit_*、order_record ...
└── widgets/              main_scaffold（底部三个标签：聊天 / 日历 / 我的）、
                          avatar（秘书头像 20 张、用户头像 12 张，都是 assets/images/avatars/ 下打包的图片，选中的编号记在账号上、和网页同步，本机按用户缓存）
```

聊天页是主界面：发消息后以 SSE 读取 `text`、`status`（顶部状态行显示联网进度）、`tool_result`、`done`、`error` 五类事件边收边渲染；`done` 之后刷新历史并触发日历同步和语音朗读。三种主动问候只在客户端本地生成。

日历页、任务详情页和复盘页的底部各有一个内嵌聊天框（常驻输入条，加一个向上展开的半屏对话面板），和聊天页是同一段对话，同样支持语音输入、朗读和流式回复；聊天页、三个内嵌聊天框和提问页五处共用 `pages/chat/widgets/` 下的消息列表、朗读和输入条部件；插件到点提醒的提问页（`/ask/:id`）整页就是对话，插件在问的那句画在最下面，不用半屏的 `InlineChat`。发送时附带页面上下文（日历页是当时选中的日期，详情页是任务编号，复盘页是正在看的那一期），每次回复结束后页面自动刷新：日历页重取选中日期的任务和月历圆点，详情页重取这条任务，复盘页重取这一期的数字、目标和建议。日历页的日级任务卡片可以向左滑动删除，详情页右上角有删除按钮。

语音输入：手机按住说话，把麦克风音频（16kHz、单声道、16 位 PCM）经 WebSocket（`/api/voice/transcribe`，握手带访问令牌）发给后端，后端转给 Amazon Transcribe 流式识别（新加坡区；识别语言不看界面语言，默认中文加英文由 AWS 逐段判断，协议里没有语言字段），中间结果和定稿文字原路推回，输入框边说边出字；原地松开全文留在输入框里，用户可以修改，点发送才发出，不要了点框里的「✕」；上滑松开等完整结果出来后直接发送；下滑松开进输入框并弹出键盘。发出的文字都带 `inputType: 2`。音频只在内存中转发，不落盘、不进日志；每个用户同一时刻最多一路，单次最长 60 秒。

网页走同一个接口：点一下开始、再点一下结束。浏览器给不了请求头，所以用登录 Cookie，测试账户用地址参数 `?test=1`；连不上时浏览器不说原因，网页先发一个普通请求（登录过期会续期）再连一次（`web/src/voice/`）。

任务到点通知完全在客户端完成：每次同步拿到今天起 30 天的任务后，在写系统日历的同时，把最近 7 天里有具体时间、未完成的任务排成本地定时通知（需要用户在「我的」页或引导页开启），后端不参与。每次同步都会先取消待发的旧任务通知再重排，所以聊天里改了任务（无论在聊天页，还是在日历页、详情页、复盘页的聊天框里）、或在详情页和日历页勾选了完成、或在页面上删除了日级任务，通知都会跟着变（勾选只重取任务并重排通知，不重写系统日历、不上报同步确认；删除则做一次完整同步，系统日历里对应的事件也一并清掉）；夜间排期只补新日子、只挪已经过期的任务（它们没有待发通知），所以已排的通知不会因它过期；它补上的新任务和挪过去的任务要等用户下次打开 App 才有通知。点通知打开该任务的详情页。

自建插件的到点提醒也由同一个调度器排，和任务通知分开：任务的通知带任务编号，插件的带 `plugin:<编号>`，重排哪一种都只清自己的。插件提醒交给系统每天或每周重复，不用再打开 App；每次取回插件列表就按列表对齐一遍（多的取消，该有的重设）；同一次打开里没变的不再设。iPhone 一个 App 只能同时排 64 条，插件最多占 40 条，任务用剩下的；Android 插件最多占 300 条；放不下的插件整个不排，详情页写明。没有通知权限、在测试账户里、这台手机上关掉了的都不排，退出登录、注销账号和登录失效（续期被拒）时两种一起清掉；测试账户里也不清，自己账户已经排好的照样响。点开到提问页 `/ask/:id`，用户回的那句带上插件编号，服务端先把问的那句存成一条秘书消息，再存用户的话。

### 网页版（`web/`）

React 单页应用，和 App 调同一套 `/api` 接口，目前有聊天、日历、任务详情、目标与复盘（`/review`）、设置、新手引导、意见反馈、关于、注销账号、复制、测试账户、语音输入和朗读（`src/voice/`）、开着网页时的到点提醒（`src/reminders/`，提问页 `/ask/<插件编号>`）、充值（`/billing`，付完款回来怎么确认到账在 `src/billing/`）和插件（列表 `/plugins`、详情 `/plugins/<编号>`、插件页 `/plugin/<编号>`、聊天里的插件卡片和每日卡片、新建 `/plugins/new` 和编辑 `/plugins/<编号>/edit`；页面在 `src/pages/`，积木和卡片在 `src/plugins/`，新建和编辑的步骤、检查、代填在 `src/builder/`，照手机搬，用例也照搬，样例和手机读同一份）。聊天用 `fetch` 读 SSE 流；登录用登录服务的 Cookie，脚本读不到令牌。人离开再回来时重取看得到的内容（`src/comeback.ts`）。到点提醒只由一个标签页负责（浏览器的 Web Locks）：它每 5 分钟取一次 `/tasks/upcoming` 和 `/plugins`，在单独的线程里看钟（标签页藏在后面时，页面自己的定时会晚将近一分钟），到点再核对一遍才弹；电脑睡着、断了网错过的，晚 5 分钟以内补一次。响过哪几条记在 `localStorage`，刷新、换一个标签页来响都不重复。在一个标签页里退出登录，别的标签页也停下（`localStorage` 的 `signedOut`）。后端的 `web-static.ts` 提供打包产物并给页面加 CSP（脚本只允许同源）；没有产物时不启用。构建带 source map，`/assets/*.map` 对外返回 404。

崩溃上报：生产构建的网页和发布版 App（Android、iOS）出错时发 `POST /api/client-errors`，只含错误类型、代码位置、平台、版本号、页面模板和时间，不含错误消息原文，不带令牌和 Cookie；发不出去的存在本机（最多 10 条、7 天），下次启动补发。Android 和 iOS 的原生崩溃、无响应由系统记录，下次打开时取调用帧补报。

使用统计：两端用同一份事件清单（`backend/src/analytics/events.json`，各自的测试拿常量和它对照）。界面事件由客户端记，先进本机队列（按账号分开，最多 1000 条、7 天），攒够 20 条、切到后台或每 30 秒发一次；发消息、建任务、付款这类以服务端结果为准的由后端记，按请求头 `X-Session-Id` 归到同一次会话。只有发布版 App 和生产构建的网页会记；测试账户不记；用户在「我的」页或网页设置里关掉「使用数据统计」后不再记，已存的原始事件删除。没有查看用的接口，报表用 `deploy/stats.sh`。

## 7. 部署架构（AWS）

### 7.1 拓扑

```mermaid
flowchart TB
  User["手机 App"] -- "HTTPS 443" --> ALB
  Browser["浏览器"] -- "HTTPS 443" --> ALB
  Alipay["支付宝"] -- "POST notify" --> ALB
  subgraph VPC["默认 VPC · ap-southeast-1"]
    ALB["ALB（2 个可用区）<br/>80 跳 443 · ACM 证书"]
    Task["Fargate 任务 × 1<br/>ARM64 · 0.5 vCPU / 1 GB"]
    RDS[("RDS PostgreSQL 16<br/>db.t4g.micro · 私网 · 加密<br/>7 天备份 · 删除保护")]
    ALB -- "安全组：只放行 ALB" --> Task
    Task -- "安全组：只放行任务" --> RDS
  end
  Task --> SM["Secrets Manager<br/>应用数据库账号 / 个人配置"]
  Task --> CW["CloudWatch Logs（保留 14 天）<br/>+ 告警 → SNS → 邮件"]
  ECR["ECR 镜像仓库"] -.-> Task
  R53["Route 53"] -.-> ALB
```

- **没有 NAT 网关**：任务放在有公网 IP 的子网里（为了能访问 DeepSeek、Tavily、支付宝），但安全组不开放任何入口，所以公网 IP 本身没有用，也省下 NAT 的月费。
- **ALB 只用两个可用区**（AWS 的硬性下限），任务也只放在这两个可用区里。
- **单任务**：夜间排期没有多实例互斥，所以服务只跑一个任务；发版的瞬间新旧各一个。
- **数据库在私网**，本机连不上；所有碰数据库的运维操作（初始化、跑 SQL、列用户）都通过「一次性 Fargate 任务」完成，再把日志取回来。
- 任务角色权限很小：语音转写、调错误分诊函数、读新闻数据。

### 7.2 四个 CloudFormation 栈

| 栈 | 模板 | 内容 | 变化频率 |
|---|---|---|---|
| `mysecretary-base` | curryxu 仓库 `infra/cfn/shared.yaml`（共用） | 安全组、RDS、数据库密钥、ALB 与监听器、ALB 日志桶、SES 域名身份与 DMARC、ECS 集群、SNS 告警主题、月度预算 | 很少 |
| `mysecretary-site` | `deploy/cfn/site.yaml` | ECR、任务安全组、目标组、应用库密钥、ACM 证书、监听器证书与主机名规则、数据库入站规则 | 很少 |
| `mysecretary-app` | `deploy/cfn/app.yaml` | 日志组、任务定义、两个 IAM 角色、ECS 服务、两条日志告警（支付宝连不上、退款异常） | 每次发版 |
| `mysecretary-ops` | `deploy/cfn/ops.yaml` | 错误分诊（可选）：Lambda 与它的角色、DynamoDB 表、应用日志组上的日志订阅、两条告警（分诊出错、当日新 Issue 达上限）；同一个 Lambda 还有第二个入口，接收后端同步调用送来的用户反馈 | 按需；用管理员凭证 `deploy/deploy.sh ops` 部署，不经 CI |

### 7.3 配置怎么进到容器

```mermaid
flowchart LR
  A["deploy/secrets.local.yaml<br/>（你的个人配置）"] -- "deploy.sh secrets" --> SM1["Secrets Manager<br/>mysecretary/app-config"]
  SM1 --> E
  SM2["数据库密钥<br/>（CloudFormation 自动生成）"] --> E
  E["entrypoint.js<br/>容器启动时拼出 /app/config.yaml"] --> N["node dist/main"]
```

密钥不进镜像、模板和仓库。`entrypoint.js` 会强制写入 `app.env=production`、`app.mode=production`、`llm.provider=deepseek`，并检查 DeepSeek key 和支付宝五项是否填好，缺哪一项就在日志里只点名那一项然后退出。数据库连接串在这里拼出，带 `sslmode=verify-full`（镜像内置 RDS 根证书）和 `timezone=Asia/Shanghai`。

### 7.4 发版与回滚

```mermaid
flowchart LR
  B["build linux/arm64 镜像"] --> P["推送 ECR<br/>标签 = git 短 SHA"]
  P --> U["更新 app 栈"]
  U --> R["ECS 滚动发布<br/>新任务通过 /health 才替换旧任务"]
  R -- "起不来" --> RB["断路器自动回滚<br/>脚本非 0 退出"]
  R -- "稳定" --> OK["完成"]
```

工作区有未提交改动时标签是 `<sha>-dirty-<哈希>`，哈希只覆盖会进镜像的文件，所以改文档、改部署脚本不会触发重发。

### 7.5 错误分诊（可选）

线上出错时不用翻日志：ERROR 日志自动变成去重、脱敏后的 GitHub Issue，默认开在本仓库里。

```mermaid
flowchart LR
  L["后端日志<br/>云端是单行 JSON"] -- "日志订阅<br/>只放行 level=error" --> F["Lambda 错误分诊<br/>脱敏 · 指纹 · 限流"]
  F <--> D[("DynamoDB<br/>指纹 → Issue 编号和次数")]
  F -- "开 Issue / 追加评论" --> G["Issue 仓库（默认本仓库）<br/>标签 project:mysecretary<br/>+ source:cloudwatch"]
  F -- "新 Issue 通知" --> S["SNS → 邮件"]
```

- Issue 默认开在本仓库里，和代码在一起，PR 可以用 `Fixes #n` 关联并关闭它。本仓库是公开的，所以这些 Issue 也是公开的：部署时必须显式设置 `ALLOW_PUBLIC_ISSUE_REPO=true`，否则会被拒绝；改用私有仓库则不需要。每个 Issue 固定只带两个标签：`project:<名字>` 和来源标签（日志分诊是 `source:cloudwatch`，用户反馈是 `source:ui-user-feedback`）；标题前缀 `[<名字>]` 和正文第一行的机器标记让程序能识别哪些 Issue 是分诊开的。
- 同一个错误只开一个 Issue：指纹由项目、日志上下文、归一化后的消息首行和堆栈里第一个应用代码帧算出，订单号、用户 ID、行列号变化不影响它。
- 脱敏发生在存储和发送之前，抹完之后还有一道闸门：仍有可疑残留就整段扣留，Issue 标题变成「已扣留：疑似含敏感信息」，只留应用代码帧、指纹和次数；每天最多新开 10 个；开 Issue 前确认目标仓库的可见性：私有直接写，公开需要显式放行，查不到则拒绝。
- 分诊是异步旁路，它出任何故障都不影响线上服务。需求以 `openspec/specs/ops/error-triage` 为准，运维见 [`deploy/README.md`](../deploy/README.md) 的「错误分诊」。

客户端崩溃也走这条路：`client-errors` 接口记的是 context 为 `ClientCrash` 的 ERROR 日志。每个北京时间自然日最多 5 种客户端错误记 ERROR，之后新的种类只记 WARN，给后端自己的错误留名额。

#### 用户反馈共用这个 Lambda

「我的」页的意见反馈先存进数据库，再由后端同步调用同一个 Lambda 开成 Issue：

```mermaid
flowchart LR
  A["App：我的 → 意见反馈"] -- "POST /api/feedback<br/>校验 · 每用户每天 5 条" --> B["后端"]
  B --> P[("PostgreSQL<br/>user_feedback：pending")]
  B -- "每分钟取行，同步调用<br/>type=feedback" --> F["Lambda<br/>脱敏 · 占位 · 配额"]
  F -- "返回 Issue 编号" --> B
  F --> G["Issue 仓库<br/>标签 project:mysecretary<br/>+ source:ui-user-feedback"]
  F -- "新 Issue 通知" --> S["SNS → 邮件"]
```

- 提交只写库就返回，不等 GitHub。GitHub 或 Lambda 出问题，反馈留在库里按退避重试；从提交起 24 小时仍不成功才放弃（状态 `failed`，并写一条 ERROR 日志，分诊会据此开 Issue 提醒你）。
- 后端没有 GitHub 令牌，令牌只在 Lambda 那边；应用栈只给任务角色调用这一个函数的权限，函数名由部署注入。
- 同一条反馈只开一个 Issue：Lambda 用反馈编号占位。反馈有自己的每日上限（默认 30，`FEEDBACK_DAILY_LIMIT=0` 可以暂停），和错误的上限分开计数。
- 反馈 Issue 不含任何用户标识，内容放进代码围栏，标签只有 `project:<名字>` 和 `source:ui-user-feedback`，**不带 `source:cloudwatch`**（自动修复 agent 靠来源标签区分：`source:cloudwatch` 可以直接修，反馈按不可信输入处理，规则见 `deploy/README.md`）；分类（问题、建议、其他）只写在正文表格里，不用标签。反馈页提交按钮旁常驻「内容会匿名公开在 GitHub」的提示。
- 反馈同步不依赖日志订阅：暂停错误分诊（`TRIAGE_ENABLED=false`）不影响它。需求以 `openspec/specs/feedback/` 为准。

### 7.6 监控与费用

- 日志：`aws logs tail /ecs/mysecretary --since 30m --follow`。云端后端的日志是单行 JSON（任务定义里设了 `LOG_FORMAT=json`；本地开发不设，仍是彩色文本），读法见 [`deploy/README.md`](../deploy/README.md) 的「看日志」。
- 告警（邮件）：连不上支付宝、退款失败或卡住；月度预算（实际超 80% 或预测超 100%）；开了错误分诊的话还有分诊本身出错、当日新 Issue 达上限。
- 费用约 **71 美元/月**（ALB 约 18、公网 IPv4 约 11、Fargate 约 18、RDS 约 21、密钥约 1）。`deploy/teardown.sh` 只删秘书的应用层，共用的负载均衡器和数据库照常计费。明细见 [`deploy/README.md`](../deploy/README.md)。

## 8. 测试账户（作者自用）

测试账户是 `users` 表里编号 0、`is_test` 为真的一行，只存在于秘书。名单（配置项 `test_account.owner_user_ids`）里的人经 `POST /test-account/switch` 准备好它，之后用自己的令牌加请求头 `X-Test-Account: 1` 进入（网页的语音握手加不了请求头，用地址参数 `?test=1`），服务端每次核对名单。客户端只在本机记一个测试模式的记号，切回时去掉记号即可。测试模式下客户端不写系统日历、不排本地通知（内存里的开关 `TestMode`），每个页面顶部有常驻横条。

数据每天 04:00 整号清空，也可以在测试账户的聊天里说「清理数据」（`reset_test_account` 工具）或在「我的」页点「清空测试数据」。清空复用注销用的个人数据表清单，保留飞书连接和笔记表位置，点数恢复到新用户的初始值。夜间排期不处理测试账户。设计见 `openspec/changes/archive/2026-12-23-add-test-account/design.md`，规格见 `openspec/specs/auth/test-account`、`user/test-account-reset`、`user/test-account-mode`、`plugin/test-account`。
