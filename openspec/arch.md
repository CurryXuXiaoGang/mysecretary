# 架构基线

> 范围：系统由哪些部分组成、边界在哪、哪些规则不能破、关键决策为什么这样做，只写已对照代码核实的现状。
> 与其他文档的分工：每项能力的具体行为在 `openspec/specs/`；流程时序、工具表、表结构等细节导览在 `docs/architecture.md`、`docs/agent-architecture.md`、`docs/database.md`，本文不复制，只链接。冲突时规格和代码比本文具体，按它们，并同步改本文。
> 产品范围见 [prd.md](prd.md)，界面设计见 [design.md](design.md)。反引号里形如 `领域/名称` 的（如 `chat/web-search`）是 `openspec/specs/` 下的规格路径。引文去掉了原文里的加粗标记，文字不改。

## 1. 系统总览

```mermaid
flowchart LR
  App["Flutter App<br/>(Android / iOS)"] -- "HTTPS + SSE / WebSocket" --> ALB["AWS ALB"]
  Browser["浏览器<br/>(web/ 网页版)"] -- "HTTPS + SSE / WebSocket" --> ALB
  ALB --> API["NestJS 后端<br/>ECS Fargate"]
  API --> DB[("PostgreSQL<br/>RDS")]
  API -- "工具调用" --> LLM["DeepSeek / Claude"]
  API -- "联网搜索（可选）" --> Search["Tavily"]
  API -- "语音转写" --> Transcribe["Amazon Transcribe"]
  API -- "取公钥校验令牌、同步昵称和语言" --> Login["curryxu.com 登录服务"]
  API -- "读新闻数据（只读）" --> S3["S3（ai-daily 桶）"]
  App -- "拉起支付" --> Alipay["支付宝"]
  Browser -- "打开付款页" --> Alipay
  Alipay -- "异步通知" --> ALB
  API -. "ERROR 日志、用户反馈" .-> Triage["错误分诊 Lambda（可选）"]
  Triage --> GitHub["GitHub Issues"]
```

| 层 | 技术 |
|---|---|
| 后端 `backend/` | NestJS + TypeScript，TypeORM + PostgreSQL；LangChain.js 做工具调用，LangGraph.js 做夜间排期；SSE 流式回复，WebSocket 做语音转写；测试用 vitest |
| 前端 `frontend/` | Flutter（Android 和 iOS 同一套代码），Riverpod 管状态，go_router 管路由，dio 做网络，flutter_secure_storage 存令牌，flutter_local_notifications 发本地通知 |
| 网页 `web/` | React + TypeScript，React Router，Vite 构建，Vitest 测试；打包产物随后端镜像发布 |
| 云端 `deploy/` | AWS 新加坡区域；ECS Fargate（ARM64）、ALB、RDS PostgreSQL、ECR、Secrets Manager、CloudFormation；另只读一个新闻数据的 S3 桶 |
| 流水线 `.github/workflows/` | GitHub Actions，OIDC 取 AWS 权限 |

README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶四处，以本图为准。

## 2. 模块边界

### 后端（`backend/src/`）

| 模块 | 职责 | 路由前缀 | 依赖的模块 |
|---|---|---|---|
| `session` | 只用公钥校验登录服务签发的访问令牌（守卫和语音握手共用）、第一次访问时建资料并赠点、测试账户请求头；昵称跟随访问令牌，上线前两边不一样的按秘书的对齐到账号（`session/nickname-sync.ts`）；语言跟随访问令牌，没有对齐（`session/language-sync.ts`）；测试账户抄主人的语言 | 无 | `billing`、`test-account`（只读名单） |
| `users` | 个人资料与设置、习惯文本、注销时的数据清除；接收登录服务的注销通知 | `/users`、`/internal/account-events` | `session`（改昵称、点选语言先经过登录服务）、`test-account`（只读名单） |
| `chat` | SSE 聊天、历史、聊天 Agent（`LlmService`）、余额预检；测试账户多一个 `reset_test_account` 工具 | `/chat` | `tasks`、`users`、`billing`、`search`、`plugins`、`test-account`、`review-advice`（只读存着的建议） |
| `tasks` | 五级任务（年、季、月、周目标和日级）的查询、目标拆不拆和任务归属、按周、月、季、年的复盘统计和目标列表（`tasks/monthly-review.ts`、`review-period.ts`、按层级列的 `goal-tree.ts`）、日级任务勾选完成和直接删除、页面上记目标结果和选归属（后三样记入撤销批次）、页面上下文解析（`tasks/page-context.ts`，供聊天模块用）、改动批次（供撤销） | `/tasks` | - |
| `review-advice` | 秘书按一期（周、月、季、年）的复盘数据写建议：先占位再单独调一次模型，写成了才扣点并存下来 | `/review-advice` | `tasks`、`billing` |
| `review-categories` | 复盘里打勾的事按目标和分类看；点了才分批让模型归类，归成一批才扣点；分类按事情名字的摘要存（`review_labels`）。配置 `review_categories.enabled` 默认关，关着时接口 404 | `/review-categories` | `tasks`、`billing` |
| `batch-compute` | 夜间排期 Agent（定时触发、LangGraph 四节点；只为要拆、没过期的目标排期；第一个节点先照说好的日子把练习接着排好，不调用模型，最后一个挪动过期未完成的任务）、运行日志；跳过测试账户 | 无 | `chat`、`plugins`、`tasks` |
| `calendar-sync` | 记录客户端写系统日历的结果 | `/calendar-sync` | - |
| `billing` | 点数账户和流水、套餐、订单；`alipay/` 下是支付宝下单、验签、对账、退款，手机和网页各用一个支付宝应用，按订单的平台挑；Apple IAP 验证 | `/billing` | - |
| `plugins` | 官方插件目录、安装和卸载、运行时（调用插件并检查输出）、聊天接入；账号连接服务（AES-256-GCM 加密存储凭证；PKCE OAuth 授权、「填密钥」、在用户自己的飞书里建应用再授权三种）；`plugins/mcp/` 是 MCP 客户端（超时、大小上限、不跟跳转）；`plugins/remote/` 是用户接的外部服务（地址检查 `safe-fetch.ts`、隔离的处理模型 `delegate.ts`、插件包和市场接入）；`plugins/personal-notes/` 是个人笔记插件的共用部分，`plugins/youdao-notes/` 是有道云笔记，`plugins/yinxiang-notes/` 是印象笔记；`plugins/ai-news/` 是每日AI新闻；`plugins/feishu-notes/` 是飞书笔记；`plugins/goal-plans/` 是练习计划（官方方案的文件检查和 `GoalPlanProvider`；官方方案和自建计划都是 `PracticePlan`，哪几天几点、给用户看的一句话和卡片、任务怎么填都是纯函数，供聊天模块和夜间排期使用）；测试账户按主人名单派生可见的插件；`plugins/recipes/` 是用户自建插件（插件包检查、通用执行器 `RecipeProvider`、新建时的用途和例子 `recipe-purposes.ts`、到点提醒的写法和最近一次该响是哪天 `recipe-remind.ts`、预览和试写、记录本服务 `RecipeRecordsService`）；`PluginDirectory` 按请求聚合官方插件和当前用户的自建插件；`plugins/market/` 是插件市场（只认 `PackageKind` 接口；`recipe` 一类是自建插件；审核页是服务端拼的积木页；`owner-todo.controller.ts` 给站长后台只读取「等审核、有人反映问题」两份清单） | `/plugins`、`/internal/owner/todo` | `billing`、`test-account`（只读名单） |
| `test-account` | 作者自用的测试账户：切换、整号清空（每天 04:00、聊天工具、按钮）、主人名单 | `/test-account` | `billing`；清空时用 `users` 的个人数据表清单 |
| `feedback` | 收用户反馈并写库，定时调分诊 Lambda 同步成 Issue | `/feedback` | - |
| `voice` | 语音转写的 WebSocket 网关，转发给 Amazon Transcribe；App 带 `Authorization` 头，网页带登录 Cookie | WebSocket `/api/voice/transcribe` | `session` |
| `client-errors` | 免登录接收网页和 App 的崩溃上报：zod 校验、内存限流、网页帧用 source map 换算，记成分诊能认的 ERROR 日志；不建表 | `/client-errors` | - |
| `analytics` | 使用统计：事件清单 `events.json` 和校验、唯一的写入口（把用户编号换成带密钥的摘要，判断开关和测试账户）、收客户端事件的接口、每天 03:30 的按天汇总和 180 天到期删除；没配密钥时不记，到期删除照跑。全局模块，别的模块直接注入写入口 | `/events` | - |
| `owner` | 站长后台的统计取数：全体概况、一批账号的用量、一个账号的汇总和每一步操作（拼成固定词的中文句子）；只读使用记录、每日汇总和插件安装记录，关掉使用统计的账号只回「关了」。`OwnerTokenGuard`（只认后台取数令牌）和 `plugins/market` 的待办接口共用 | `/internal/owner` | `plugins`、`analytics`、`session` |
| `search` | 封装 Tavily，没配密钥时关闭 | 无 | - |
| `health` | `GET /health`，不依赖数据库和外部服务 | `/health`（在全局前缀之外） | - |

`common/`（鉴权守卫、装饰器，日期、错误和聊天里那行任务怎么写的工具）和 `i18n/`（面向用户的中英文文案）不是 Nest 模块，是被各模块直接引用的共享代码。`robot`、`arm`、`camera` 有模块文件，但没有被 `AppModule` 或任何运行中的模块引入，`backend/src/startup-without-zeromq.spec.ts` 保证应用启动时不会加载 zeromq（`chat/robot-tools`）。

### 前端（`frontend/lib/`）

| 目录 | 职责 |
|---|---|
| `pages/` | 页面，按功能分目录（登录、引导、聊天、日历、复盘、设置、充值、反馈、协议、关于）；页面清单见 [design.md](design.md) |
| `providers/` | Riverpod 状态：登录态、聊天、日历、充值、语言、协议版本、插件、任务提醒和插件提醒 |
| `services/` | 网络（`api_service.dart`，带令牌刷新）、写系统日历、协议、任务通知和插件提醒的调度（`task_reminder/`）、语音（`voice/`）、支付宝调起、崩溃上报（`crash/`）、使用统计的队列、会话和发送（`analytics/`） |
| `models/` | 数据模型 |
| `theme/` | 唯一的主题和令牌文件 `app_theme.dart` |
| `l10n/` | 中英文 ARB 和生成代码 |
| `widgets/`、`config/` | 复用组件；编译期配置（`API_BASE_URL` 可用 `--dart-define` 覆盖） |

### 网页（`web/src/`）

单页应用：`pages/`（主页、任务详情、设置、引导、反馈、关于、复盘、插件列表、插件详情、插件页、新建和编辑插件、插件的提问页、充值）、`billing/`（付完款回来怎么确认到账）、`chat/`（流式读取、消息合并、问候）、`voice/`（录音、语音连接、朗读）、`calendar/`、`plugins/`（页面积木、聊天里的插件卡片、每日卡片、账号授权的跳转和返回）、`builder/`（新建和编辑插件的步骤、检查、代填）、`reminders/`（电脑上的到点提醒：什么时候响、定时、弹通知、开关）、`api.ts`（请求和令牌刷新）、`crash.ts`（崩溃上报，不带凭证）、`analytics/`（使用统计的队列、会话和发送）、`i18n.ts`（中英文字典）。接口用相对路径 `/api`，和手机端用同一套接口。

后端的 `web-static.ts`（由 `app.setup.ts` 调用）提供网页文件：`/assets/*` 按文件返回并长期缓存，其余不在 `/api`、不是 `/health` 的 GET 和 HEAD 返回 `index.html`（带 CSP）；`/assets/*.map` 返回 404（source map 只给后端换算堆栈用）；没有网页产物时整段跳过。

## 3. 架构红线

| 红线 | 现状出处 |
|---|---|
| 所有接口在 `/api` 前缀下，只有 `/health` 在根路径 | `backend/src/app.setup.ts` 的 `setGlobalPrefix('api', { exclude: ['health'] })` |
| 默认全部接口要登录，只有标了 `@Public()` 的才豁免：支付宝通知、插件授权回调、账号注销通知（另认事件令牌）、站长后台取数（另认后台取数令牌）、健康检查、客户端崩溃上报（只收代码标识符形状的字段，有限流）。秘书只用公钥校验令牌，没有签发能力，库里不放密码和邮箱 | `backend/src/app.module.ts` 的全局 `APP_GUARD`；`backend/src/session/token-verifier.ts`；`auth/session-guard`、`ops/owner-console` |
| 所有按用户的数据查询必须带 `user_id`，不得越权。现存一处例外：iOS 内购的幂等键查询按幂等键找订单、不带 `user_id`（`billing.service.ts`，该路径目前对外不可用）；新代码不得照此处理 | `task/hierarchy`、`auth/session-guard`；上面一处是现状 |
| 点数以「毫点」整数存储；入账和扣点用数据库条件更新保证恰好一次 | 回复扣点 `billing/credit.service.ts` 的 `consume`，搜索扣点 `chargeSearch`，订单入账 `billing/alipay/alipay-orders.service.ts` 的条件更新 |
| 不依赖 Redis | `backend/src` 没有任何 `ioredis` 的 import；`package.json` 里的 `ioredis` 依赖和 `config.example.yaml` 的 `redis` 段是遗留，没有代码使用 |
| 应用不在生产环境自动改表结构；改表用 `backend/migrations/` 下可重复执行的 SQL，合并后由流水线执行新增的文件 | `backend/src/app.module.ts` 里 `synchronize` 只在 `app.env` 不是 `production` 时开启；`.github/workflows/deploy-backend.yml` 的 `migrate` 任务 |
| 密钥、私钥不进仓库和镜像：配置在 `backend/config.yaml`（不提交，只提交 `config.example.yaml`），云端从 Secrets Manager 取；代码里没有打印密钥的日志调用，进入 Issue 的内容先脱敏 | `.gitignore`、`.dockerignore`；`deploy/cfn/app.yaml`；`ops/error-triage` |
| 使用统计的事件里不放用户内容：字段只能是枚举、布尔、整数、页面模板、官方插件编号，没有自由文字类型，自建插件一律记 `custom`；表里没有用户编号，只有带密钥的摘要；新事件先进清单；记事件失败不能影响业务 | `backend/src/analytics/event-manifest.ts`、`events.json`、`analytics.service.ts`；`ops/usage-analytics` |
| 机器人相关模块不得被运行中的模块引入，否则启动会依赖原生库 | `backend/src/startup-without-zeromq.spec.ts` |
| 网页用登录服务发的 HttpOnly Cookie，脚本读不到令牌；Cookie 写请求和语音握手要求 `Origin` 是秘书自己（握手虽是 GET，但浏览器不限制别的网站发起）；不开跨域。CSP 的脚本只允许同源，代码里不用 `dangerouslySetInnerHTML` | `backend/src/common/request-token.ts`（守卫和语音握手共用）、`backend/src/web-static.ts`；`web/src/api.ts` |
| 插件的页面和卡片只能用规定的积木，服务端检查通过才下发；插件调用有超时；插件拿不到任务（上下文只有用户编号、时区、语言、当前时间）；秘书调用插件时传什么由秘书决定，作者提示词单独运行、没有工具 | `backend/src/plugins/plugin-output.ts`、`plugin-runtime.ts`、`plugin.types.ts`；`plugin/page`、`plugin/chat`、`plugin/recipes` |
| 服务器访问用户填的地址只走 `safeFetch`：只许公网 https、连接固定到检查过的 IP、不跟跳转、有超时和大小上限。外部服务返回的内容和功能说明不进持有任务工具的秘书模型，只交给一个手里只有该服务功能、只看得到用户当前这句话的模型，结果只给用户看 | `backend/src/plugins/remote/safe-fetch.ts`、`delegate.ts`、`remote.provider.ts`；`plugin/remote-safety` |
| 装的人拿到的永远是审核过的快照；市场插件返回内容的那一轮，秘书不改任务、不调别的改数据能力（记一条除外）；插件名、简介、什么时候用从对话一开始就在，只靠申请时的检查和人审 | `plugins/market/`、`chat/llm.service.ts`、`plugins/plugin-chat.bridge.ts`；`plugin/market` |

## 4. 关键决策

理由只引用能在规格、归档变更的 `design.md` 里找到的原话；找不到的，只写事实。

| 决策 | 事实 | 理由（原文，出处） |
|---|---|---|
| 提醒和日历同步都在客户端，不做服务端推送；网页只在开着时响 | 前端只依赖本地通知，网页用浏览器自己的通知（`web/src/reminders/`）；`notification/task-reminder`、`web/reminders` | 「服务端推送（FCM、厂商通道）：能解决「过期通知」，但与「不做任何推送」的产品立场冲突，国内手机也没有统一通道，还要后端存设备令牌。」（`changes/archive/2026-12-16-add-task-notifications/design.md`） |
| 插件提醒交给手机系统每天、每周重复；每次取回插件列表就对齐一遍，打开 App 后的第一次全部重设，同一次打开里设过又没变的不再设 | `frontend/lib/services/task_reminder/task_reminder_scheduler.dart` 的 `syncPlugins`；和任务通知靠通知带的内容（`plugin:<编号>`）分清，各清各的 | 放弃和任务一样排未来 7 天：「7 天没打开 App 就不响了，而提醒正是给想不起来打开的人用的。」「Android 上 App 被强行停止时（一些手机的省电会这么做），系统会清掉它的全部闹钟，而通知库的记录还写着"排好了"。」（`changes/archive/2026-12-30-add-plugin-reminders/design.md` 第 2 条） |
| 网页由现有后端容器提供，不单独走 S3 和 CloudFront | `backend/src/web-static.ts`、`backend/Dockerfile`；变更 `add-web-app-core` 的 design D2：「放弃 S3 + CloudFront：要改 DNS 和证书，登录限流依赖的「只有 ALB 一跳」也得改。」 |
| 付款只信验签通知或服务端查单，订单只入账一次 | `billing/alipay/alipay-orders.service.ts`；`billing/alipay-app-pay` | 「条件更新让两个并发调用（通知 + 查单，或发版时的两个任务）只有一个拿到行，所以只入账一次，不需要进程内锁。」（`changes/archive/2026-12-02-add-alipay-app-pay/design.md` D4） |
| 点数扣减用一条带条件的 UPDATE | `billing/credit.service.ts` | "This eliminates the need for SELECT-then-UPDATE and is safe under concurrent requests because PostgreSQL row-level locking serializes competing updates to the same row."（`changes/archive/2026-09-12-charging-by-token/design.md` D2） |
| 联网搜索是可选能力，没配密钥就关闭 | `search/search.service.ts` 的 `isEnabled()`；`chat/web-search` | 「没配置密钥时对现有行为零影响，方便分步上线和随时关闭。」（`changes/archive/2026-12-20-add-web-search/design.md`） |
| 云端用 CloudFormation，拆成 `base` 和 `app` 两个栈 | `deploy/cfn/`；`deploy/aws-hosting` | 「CloudFormation 本身就是幂等的，没变化就什么都不做。」「服务要等镜像才能起来，而镜像仓库在同一个栈里创建，会造成先后依赖；拆开后"建仓库 → 推镜像 → 建服务"顺理成章，也避免发版时 CloudFormation 去评估数据库。」（`changes/archive/2026-12-01-deploy-backend-to-aws/design.md`） |
| 共用基础设施归 curryxu 仓库；秘书自己的资源在单独的 `mysecretary-site` 栈，只读共用栈的输出 | `deploy/cfn/site.yaml`；curryxu 仓库 `infra/` | 删掉或改动秘书时不影响同一负载均衡和数据库上的别的站（curryxu 仓库 `refactor-shared-infra-ownership`，主人 2026-12-26 决定「全部分干净」） |
| 任务运行在 Fargate 的 ARM64 上 | `deploy/cfn/app.yaml` | 「ARM64 与你的 Mac 同架构，本地构建的镜像和线上是同一份，且单价更低。」（同上） |
| 账号归独立的登录服务（curryxu 仓库），秘书的 `users` 只是资料表，编号取自访问令牌；协议文案和同意记录也在登录服务 | 变更 `split-login-service` | 「秘书只校验、不签发；秘书库里没有任何凭证和邮箱」（`changes/split-login-service/design.md`） |
| 测试账户只存在于秘书（编号 0），用本人令牌加 `X-Test-Account` 头进入；网页的语音握手加不了请求头，用地址参数 `?test=1` | `session/session.service.ts`；`auth/test-account` | 「它没有邮箱，登录服务里不该有它」（`changes/split-login-service/design.md` D5） |
| 「数据只留一天」做成整号清空，不做逐行过期 | `test-account/test-account.service.ts` 的 `reset`；`user/test-account-reset` | 「逐行按时间删，会让月、周计划比日任务先消失（它们更早创建），留下残缺的数据。」（`changes/archive/2026-12-23-add-test-account/design.md` D4） |
| 清空时保留测试账户的飞书连接和笔记表位置 | 清空的表清单是 `PERSONAL_TABLES` 减去 `plugin_connections` 和 `plugin_feishu_notes_targets`；用自己的飞书应用连的（含没连完的）例外，连应用密钥一起删；`user/test-account-reset`、`plugin/test-account` | 「每天要重新走一遍飞书授权，重连后因为表位置没了又会在作者的飞书里新建一张笔记表，旧表留在原地，每天多一张孤儿表。」（`changes/archive/2026-12-23-add-test-account/design.md` D5） |
| 网页发起的第三方授权靠一次性 `state` 的 `w.` 前缀认出来，回调 302 回站内的相对路径（插件编号取自数据库）；不为此加数据库列 | `plugins/plugin-connection.service.ts` 的 `WEB_STATE_PREFIX`、`plugins/plugin-oauth.controller.ts`；`plugin/account-link` | 「放弃给 `plugin_oauth_states` 加一列：要迁移，而且这一行用一次就删，链接失效或重复打开时查不到行，不知道该回哪里。」（`changes/archive/2026-12-30-add-web-app-plugins/design.md` D1） |
| 测试模式用内存里的一个开关关掉系统日历同步和本地通知 | `frontend/lib/services/test_mode.dart`；`calendar_provider.dart`、`task_reminder_provider.dart` 里的三个出口，插件提醒在 `plugins_provider.dart` 和设提醒的界面里；`user/test-account-mode` | 「三个出口是最小面：不改 `CalendarService` 和 `TaskReminderScheduler` 本身，也就不会影响它们的测试。」（`changes/archive/2026-12-23-add-test-account/design.md` D9） |
| 测试账户能看到的插件、能不能新建自建插件，都按主人名单派生，不手填测试账户编号 | `plugins/plugin-registry.ts` 的 `availableTo(audience, isTestAccount)`、`plugins/recipes/user-plugins.service.ts` 的 `canCreate`；`plugin/test-account`、`plugin/builder`「谁能新建」 | 「编号要先建出账户才知道，要改线上配置、重启，一个环节出错就看不到插件；重建账户后编号还会变。」（`changes/archive/2026-12-23-add-test-account/design.md` D11） |

| 聊天请求的页面上下文（`context`）由服务端按 `user_id` 核对后写入这一轮提示词，不入库 | `chat.service.ts` 在保存用户消息前调用 `tasksService.resolvePageContext`；提示词小节在 `chat/prompts/page-context.ts`；没有 `context` 时提示词逐字不变（黄金文件测试保证）；`chat/page-context` | 「客户端只报「在看什么」，服务端查库后写进这一轮的提示词……内容来自数据库，客户端伪造不了标题和时间，也不会读到别人的任务。」（`changes/archive/2026-12-21-add-inline-chat-and-task-delete/design.md` D2） |
| 使用统计自建，存在现有 PostgreSQL 的 `usage_events`、`usage_daily` 两张表，报表用脚本出 | `backend/src/analytics/`、`deploy/stats.sh`；`usage_events` 没有 `user_id`，不在 `PERSONAL_TABLES` 里，注销和关开关时按摘要删 | 「零新增服务，SQL 直接出报表」；放弃看板网页：「要做鉴权和界面，第一版不值得」（`changes/archive/2026-12-30-add-usage-analytics/design.md` D1、D7）；之后站长后台在 curryxu.com，秘书只给取数接口（`ops/owner-console`） |
| 任务算在哪些目标里用 `tasks.goal_ids` 数组，不建关系表和外键 | 「算在哪些目标里」是上级链里最近的目标加上 `goal_ids`；`parent_id` 仍表示从哪拆出来的，去掉原目标就清掉它；读时按同一用户、是目标来核对；`task/goal-link` | 关系表要另写一套撤销和删除；归过去的记在 `parent_id` 上的话，删目标会连累自己记的事 |
| 目标的上级记在下级目标的 `goal_ids` 里（最多一个），不用 `parent_id` | 删上级时下级目标要留下；`task/goal-levels` | 用 `parent_id` 的话删上级会连带删下级 |
| 季目标是层级 5，不重编号 | `tasks/goal-levels.ts`：大小顺序 1 > 5 > 2 > 3，按层级排序和比大小都要经过它 | 「不重编号：现有数据和撤销快照里存着 1–4。代价是编号顺序不再等于大小顺序」（同上 D2） |

下面这些决策有事实但没有找到成文的理由，这里只记事实，不补理由：后端是一个 NestJS 单体；聊天回复用 SSE 流式；聊天 Agent 和夜间排期共用同一个 `LlmService` 的模型；夜间排期用 LangGraph 四节点流程；模型供应商可在 DeepSeek 和 Claude 之间切换（`llm.provider`，默认 DeepSeek，选中的供应商没配密钥就拒绝启动，见 `chat/llm-tools`）。

## 5. 外部依赖

配置键见 `backend/config.example.yaml`，本文只写名字。

| 依赖 | 用在哪里 | 没配置时 |
|---|---|---|
| DeepSeek 或 Claude | 聊天 Agent 和夜间排期（`chat/llm.service.ts`）；复盘建议和复盘归类各自单独调用 | 选中的供应商没配密钥，启动失败 |
| 有道云笔记 MCP（`open.mail.163.com`） | 用户记、搜、读自己的笔记（`plugins/youdao-notes/`，默认开放），密钥由用户自己填 | 那一次操作告诉用户暂时用不了，其他功能不受影响 |
| 印象笔记 SKILL 接口（`app.yinxiang.com`，只有国内版） | 名单里的用户记、搜、读自己的笔记（`plugins/yinxiang-notes/`），令牌由用户自己填 | 那一次操作告诉用户暂时用不了，其他功能不受影响 |
| 用户自己填的 MCP 服务 | 名单里的账户接的外部服务（`plugins/remote/`），地址和密钥由用户填 | 那一次操作告诉用户没办成，其他功能不受影响 |
| Tavily | 联网搜索（`search/`） | 可选，关闭，不向模型提供搜索工具 |
| curryxu.com 登录服务 | 校验访问令牌用的公钥、账号注销通知、站长后台取数（登录服务来调，`ops/owner-console`）、昵称同步 `POST /api/auth/nickname/sync`、语言同步 `POST /api/auth/language/sync`（`session/`） | 取不到公钥时接口返回 503；昵称同步超时或出错时，改昵称返回 503、什么都不改，对齐不影响原请求、只记日志，1 分钟后的请求再试（返回 400 的不再试）；语言同步超时或出错时，点选语言返回 503、什么都不改，不补写 |
| Amazon Transcribe | 语音转写（`voice/`） | 未核实 |
| 支付宝 | 下单、验签、对账、退款（`billing/alipay/`） | 手机应用的五项在生产模式缺任何一项会启动失败，开发测试模式可不填；网页应用的三项（`alipay.web`）可以整组不填，只填一部分会启动失败 |
| GitHub | 错误分诊和反馈同步，经 Lambda 调用，令牌在 Secrets Manager | 可选，反馈同步未配置时只存库 |
| S3（ai-daily 新闻桶） | 每日AI新闻读候选新闻（`plugins/ai-news/ai-news.source.ts`），配置节 `ai_news` | 可选，没配置时插件返回「新闻来源未配置」，不影响启动（`config.example.yaml` 的说明）；云端任务角色只有 `news-data/` 前缀的只读权限（`deploy/cfn/app.yaml`） |
| Apple 内购验证 | `billing.service.ts`，代码保留 | 未核实 |

## 6. 部署拓扑摘要

- **区域和域名**：区域在 `deploy-backend.yml` 里定为 `ap-southeast-1`；域名是 `site.yaml` 的参数 `DomainName`，实际值在不入库的本地部署参数文件里。
- **CloudFormation 栈**：共用资源（数据库和密钥、ALB 和监听器、安全组、邮件身份、ECS 集群、告警和预算）在 `mysecretary-base`，模板和脚本归 curryxu 仓库，本仓库只读它的输出。本仓库的三个（`deploy/cfn/`）：
  - `site.yaml`（秘书自己的）：镜像仓库、任务安全组、目标组、应用库密钥、证书、主机名规则、数据库入站规则；秘书域名的解析记录由 `infra.sh` 维护。
  - `app.yaml`（应用）：日志和告警、IAM 角色（含可选的新闻桶只读权限）、Fargate 任务定义和服务。发版只改它。
  - `ops.yaml`（可选）：错误分诊的 Lambda、去重表、日志订阅和告警。
- **工作流**：`ci.yml` 在 PR 上按改动范围跑后端、前端、网页、部署脚本四条检查，汇总任务 `ci-ok` 是合并 `main` 的唯一必选检查（`deploy/branch-protection`）；`deploy-backend.yml` 在合并后依次测试、执行新增迁移、构建部署、发 release（`deploy/backend-pipeline`）；`release-android.yml` 构建签名 APK 并发布到 GitHub Releases（`deploy/android-pipeline`）。
- **上线路径**：后端或网页改动合并到 `main` 后自动部署，不依赖某一台本机；Android 安装包随前端改动自动构建发布，用户自己下载安装，没有自动推送。
- 部署步骤、脚本和回滚见 `deploy/README.md` 和 `docs/aws-deployment.md`。

## 7. 细节导览

| 想了解 | 看这里 |
|---|---|
| 登录会话、支付流程、前端结构、部署细节 | `docs/architecture.md` |
| 工具、系统提示词、防编造护栏、夜间排期、联网搜索 | `docs/agent-architecture.md` |
| 表和字段、迁移脚本 | `docs/database.md` |
| 配置项速查 | `docs/configuration.md` |
| 运维手册 | `backend/SETUP.md`、`frontend/SETUP.md`、`deploy/README.md` |
