# 使用统计 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development 和 superpowers:test-driven-development。

**Goal:** 自建业务埋点：一份事件清单，两端同名同字段，能按会话和序号还原操作路径，带开关，180 天删除。

**Spec:** 本目录 `specs/ops/usage-analytics/spec.md`；事件清单 `events.md`；决策 `design.md`。

## Global Constraints

- 事件里只有枚举、布尔、整数、页面模板、官方插件编号。绝不记任何用户写的内容、昵称、邮箱、用户编号、IP。自建插件一律记 `custom`。
- 没配 `analytics.subject_key`（空白或不到 32 个字符也算没配，太短时启动打一次 WARN）时整个功能关闭：不记任何事件、接口照收照丢（204）、不影响启动和任何业务。开关的读写照常。
- `analytics.enabled`（缺省 true）只管记不记：设成 false 时和没配密钥一样不记，但只要密钥还在，注销和关开关照样删旧事件。回滚用它，不清空密钥。
- 记事件的任何失败都不能影响业务：业务事务提交之后记，异常吞掉只打 WARN（不打 ERROR）。
- 测试账户、开发调试版、关掉开关的账号：不存。
- TDD：先红后绿。后端 `./node_modules/.bin/vitest run`（不用 npx）、`tsc --noEmit -p tsconfig.build.json`、`npm run lint`；编译目标旧，不用 `Array.prototype.at`。网页 `npm test && npm run lint && npm run build`。App `flutter test`、`dart analyze lib test`，界面文字中英文两份 ARB（改完 `flutter gen-l10n`），代码里不写死中文。前后端整套测试按顺序跑。
- 提交信息中文，结尾 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`；只 add 本任务文件；不推送。

## 接口契约

`backend/src/analytics/events.json` 是唯一清单：
```json
{ "events": { "screen_view": { "by": "client", "platforms": ["app","web"],
    "fields": { "screen": {"type":"page"}, "from": {"type":"page","optional":true} } },
  "message_sent": { "by": "server", "platforms": ["app","web"],
    "fields": { "entry": {"type":"enum","values":["chat","calendar_inline","task_inline","plugin_ask"]},
                "input": {"type":"enum","values":["text","voice"]},
                "length_bucket": {"type":"enum","values":["1_20","21_100","101_500"]} } } } }
```
字段类型只有 `enum`（列出取值）、`bool`、`int`（0 到 1e9）、`page`（带数字的段和 `u-` 开头的段换成 `:id` 之后，必须是 `events.json` 顶层 `pages` 里的页面模板，不在就丢掉这个字段；`pages` 是 App 和网页的全部路由，后端测试对照 `frontend/lib/main.dart` 和 `web/src/App.tsx`，新路由没加会红）、`plugin`（官方插件编号或 `custom`）。没有自由字符串类型。事件和字段以 `events.md` 为准逐条落进去。

`POST /api/events`（要登录，204）：
```json
{ "platform":"android|ios|web", "appVersion":"1.0.0", "language":"zh|en",
  "events":[ { "id":"<uuid>", "name":"screen_view", "at":"<ISO 8601>", "session":"<uuid>", "seq":12, "props":{} } ] }
```
一批最多 100 条，请求体上限 64KB；清单外的事件、`by` 为 server 的事件、不合规字段：丢掉那一条或那个字段，不整批失败；整个结构不对返回 400。版本号只收数字格式（`1.0.0`、`1.0.0+12`、`2026.12.29`），不合规当没带，事件照存。每账号每分钟 60 次，超出 429。`event_id` 冲突忽略。`at` 与接收时间差超过 7 天按接收时间。

客户端请求业务接口时带头 `X-Session-Id: <uuid>`、`X-Client-Platform: android|ios|web`、`X-App-Version`。后端事件从请求上下文取这三样（`i18n/language-context.ts` 的同款 AsyncLocalStorage 做法）；没有请求（定时任务）时为空；支付通知、授权回调不带这些头，也为空，订单事件的平台用订单上记的。请求没带平台时，事件语言取用户资料里的。开发调试版的客户端另带 `X-Usage: off`，后端对带它的请求不记任何事件。

聊天请求体加可选 `entry`（`chat|calendar_inline|task_inline|plugin_ask`，缺省 `chat`），`inputType` 2 表示语音。

`users` 加列 `usage_stats boolean not null default true`；`GET /users/me` 返回 `usageStats`，`PATCH /users/me/settings` 接受 `usageStats`。改成 false 时删该账号全部原始事件。

客户端队列：按账号分开（键带账号编号）；最多 1000 条、7 天（超过的启动时删掉并写回）；攒够 20 条、切后台、每 30 秒发；204/400 删，其余保留；退出登录清当前账号队列；开关关掉时清队列并停止入队。网页请求走现有 `api`（要登录），App 走现有带令牌的客户端。测试账户模式下不入队。

会话：App 启动或离开前台超过 30 分钟再回来开新会话编号，`seq` 从 0 递增；网页同理（页面隐藏超过 30 分钟）。

---

### Task 1: 后端底座（tasks.md 1.1–1.4）

`backend/migrations/2026-12-30-usage-analytics.sql`（可重复执行，建 `usage_events`、`usage_daily`，`users` 加 `usage_stats`；照现有迁移和迁移测试写法，并写进 `deploy/README.md`）；实体；`backend/src/analytics/`：`events.json`、清单校验、写入口 `record(userId | user, name, props)`（查密钥、开关、测试账户，算 `subject = HMAC-SHA256(key, userId)` 十六进制，失败吞掉只 WARN）、控制器（按账号限流，内存实现，时钟可注入）、请求上下文中间件、模块（其他模块能注入写入口）。设置接口读写开关；关时删事件。`AccountPurgeService` 的注销和补扫按 `subject` 删事件（`usage_events` 没有 user_id，不进 `PERSONAL_TABLES`；测试账户清空不涉及）。`config.example.yaml` 加注释掉的 `analytics.subject_key`。`nest-cli.json` 确认 `events.json` 打进 dist。

### Task 2: 后端结果事件（tasks.md 2.1–2.4）

按 `events.md` 里「记=服」的每一行找到唯一的记录点（业务事务提交后）：聊天（发消息、回复完成含 tool 数和输出量、点数不足、工具调用、扣点）、任务增删改勾和撤销、过期挪动、日历同步回执、插件装卸和动作和自建插件新建和记一条、账号连接、订单建/付/退（重复通知只记一次）、扣点（三种 kind）、设置修改（只记字段名枚举）、首次建资料、反馈。写入口要能在不建环依赖的情况下注入到 `billing`、`tasks`、`session`。清单测试：每个 `by: server` 的事件都有测试触发到它（维护一张「事件→测试」表或用写入口替身断言），少一个就红。聊天请求 DTO 加 `entry`。

### Task 3: App（tasks.md 3.1–3.3）

`frontend/lib/services/analytics/`：队列、会话、发送、事件常量；路由监听用现成的 `services/page_tracker.dart`；各界面事件按 `events.md`「记=客、端含 A」逐条接上；`app_error` 在崩溃上报处顺带记（只记种类）；请求头和聊天 `entry`、语音 `inputType`；「我的」页开关「使用数据统计」加副标题「记录用了哪些功能，不记内容」（design.md「设置页」线框编号 1、2；测试账户模式下不显示）。只在发布版发送。测试读 `../backend/src/analytics/events.json` 对照客户端事件常量（名字、字段、取值一致，多一个少一个都红）。注意 `deploy/ci/changes.sh`：改 `events.json` 时要能让 frontend 和 web 的测试也跑（加一条映射和它的 deploy 测试）。

### Task 4: 网页版（tasks.md 4.1–4.2）

同 Task 3 的规则，`web/src/analytics/`；`pageTemplate.ts` 现成；设置页开关放语言所在的那组；`app_error` 接 `crash.ts`；清单对照测试。`X-Session-Id` 等头在 `api.ts` 里加。只在生产构建发送。

### Task 5: 汇总、删除和报表（tasks.md 5.1–5.2、6.3）

每天 03:30（上海）定时：按北京日历日汇总进 `usage_daily`（可重复执行、漏跑补跑），删超过 180 天的原始事件（不管功能开没开都删）。`deploy/stats.sh <active|retention|events|funnel|hours|path> [起] [止]`：固定 SQL 走 `admin-run-sql.sh`（SQL 上限约 5KB）；`path` 按账号编号查：`deploy/docker/admin/usage-path.js` 在容器里读配置里的密钥算 `subject` 再查，密钥不出容器。参数要校验，不能 SQL 注入。在本机测试库用造数核对结果；`deploy/tests` 加测试。更新 prd.md、arch.md（模块、表、红线「事件里不放用户内容」）、design.md（设置页多一行）、docs/database.md、docs/architecture.md、config.yaml 里相关事实。
