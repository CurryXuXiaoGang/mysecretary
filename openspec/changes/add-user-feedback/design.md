## Context

动机和范围见 `proposal.md`，行为要求见 `specs/feedback/` 下两份规格。这里只写做法和取舍。

现状里有几样东西决定了做法：

- 错误分诊是一个 Lambda（`deploy/lambda/error-triage/`，运维栈 `mysecretary-ops`），唯一入口是 CloudWatch Logs 订阅（过滤 `level = error`）。它自带：脱敏规则和兜底闸门（`redact.mjs`）、DynamoDB 条件占位和每日配额（`aws.mjs`）、公开仓库确认（`github.mjs`）、SNS 邮件通知、故障告警。GitHub 令牌只在它的 Secrets Manager 里，后端没有。
- Lambda 不连数据库（不在 VPC 里，也没有 RDS 权限），所以它没法把 Issue 编号写回 `user_feedback`。
- 后端在公网子网，任务角色只有发信权限。CI 的角色没有 IAM 写权限，改 `app.yaml` 里的角色必须用管理员凭证跑 `deploy/release.sh`（`deploy/README.md` 已写明）。
- 已有 `@Cron` 加 try/catch 的后台任务写法（`AccountPurgeService`），注销清除走一份统一的表清单 `PERSONAL_TABLES`。
- 前端没有读取 App 版本的手段：`pubspec.yaml` 里是 `1.0.0+2`，关于页写死 `1.0.0`。

## Goals / Non-Goals

**Goals:**

- 反馈先落库，GitHub 出任何问题都不丢反馈、不拖慢提交。
- 后端不持有 GitHub 令牌；脱敏、公开仓库确认、每日上限、通知、告警全部复用，不另写一份。
- 同一条反馈无论怎么重试、并发，最多一个 Issue。
- 反馈的原文只存在于数据库和（脱敏后的）Issue 里，不进任何日志。

**Non-Goals:**

- 不让 Lambda 连数据库，不为它建 VPC 或 RDS 权限。
- 不为反馈单独建一个 Lambda 或一个新栈：同一个函数加一个入口，函数名和栈名保持 `error-triage`。
- 不做反馈数据的自动过期：库里的反馈除注销外一直保留，需要时由运维人员处理。
- 不做对已开出 Issue 的修改、关闭或回写评论。

## Decisions

### 1. 后端同步调用 Lambda，而不是走日志订阅

后端的定时同步任务取出待同步的反馈，用 `lambda:Invoke`（同步，`RequestResponse`）调用分诊 Lambda 的新入口；Lambda 开好 Issue 后在返回值里带回 Issue 编号和链接，后端写回数据库。

放弃的方案：

- **走日志订阅**（后端打一行带反馈的 JSON 日志，订阅过滤器放行）：不用改应用栈 IAM，但反馈原文会进 CloudWatch 日志保留 14 天，与「反馈正文不进任何日志」冲突；订阅是异步的，失败只重试 1 次就丢，库里没有任何状态能对账；Lambda 无法写回 Issue 编号；还要改共享的订阅过滤器，写错会误伤错误分诊；`TRIAGE_ENABLED=false` 会连反馈一起停。
- **异步调用、不要定时任务**（`InvocationType: Event`）：代码最少，但「调用被接受」不等于「Issue 已开」，库里没有状态，之后无法知道哪几条没开成。
- **后端直连 GitHub**：要给面向公网的后端一个公开仓库的写令牌，还要在 TS 里另写一份会漂移的脱敏。
- **SQS 加死信队列**：这是更标准的做法，但要新增队列、策略和事件源映射，反馈量很小，不值得。
- **私有仓库收反馈**：没有公开披露问题，但要新建仓库和令牌，自动修复 agent 还要额外授权；已由你选择公开仓库加提交时单独同意，不再讨论。

### 2. 同步放在后端定时任务里，不放在提交请求里

`POST /api/feedback` 只做校验、限流、写库，立刻返回。每分钟一次的定时任务负责同步。这样提交永远不等 GitHub 或 Lambda，也满足「分诊管道任何环节出故障，不影响后端处理请求」（`ops/error-triage` 现有要求）。单个实例内用一个进程内标志防止上一轮没跑完就叠第二轮。

### 3. 表结构和状态流转

新表 `user_feedback`：

| 列 | 说明 |
|---|---|
| `id` | 自增主键，就是对外的反馈编号 |
| `user_id` | 用户编号，普通列加索引 `(user_id, created_at)`，不加外键（与现有个人数据表一致） |
| `category` | `bug`、`idea`、`other`，库里加 CHECK |
| `content` | 用户原文，库里加 CHECK（1 到 2000） |
| `platform`、`app_version` | 可空 |
| `status` | `pending`、`syncing`、`created`、`failed` |
| `attempts`、`next_attempt_at` | 失败次数和下次可尝试的时间 |
| `claimed_at` | 进入 `syncing` 的时间 |
| `issue_number`、`issue_url`、`synced_at` | 同步成功后填 |
| `created_at` | 提交时间 |

流转：

```
 POST -> pending --取走--> syncing --成功--> created
            ^                 |
            |   失败: attempts+1, next_attempt_at = now + min(60, 2^(attempts-1)) 分钟
            +-----------------+
            |   额度用完: next_attempt_at = 次日北京时间 00:00，attempts 不变
            +   created_at 超过 24 小时仍未成功 --> failed（并写 ERROR 日志）
```

取行用 `FOR UPDATE SKIP LOCKED`，每轮最多 5 条，多个 ECS 实例不会取到同一行。`syncing` 超过 10 分钟没有结果的行视为被中断，可被重新取走；因为 Lambda 对同一个反馈编号是幂等的（见决策 5），重新取走是安全的。回写结果用「`WHERE id = ? AND status = 'syncing'`」的条件更新：行已被注销清除时更新 0 行，不报错。

### 4. 限流用数据库计数加事务内的用户级锁

每用户每天 5 条：在一个事务里先取该用户的咨询锁（`pg_advisory_xact_lock`，以用户编号为键），再数当天（`Asia/Shanghai` 日界，显式换算，不依赖会话时区）的行数，未满再插入。没有锁的话两个并发请求可能同时数到 4 条、都插入，变成 6 条，而规格写的是「最多 5 条」。不用 Redis（项目约定）。

### 5. Lambda 新入口：按事件形状分流，反馈用自己的占位键和配额

`index.mjs` 的处理函数：事件里有 `awslogs` 走现有日志路径；`type = "feedback"` 走新的反馈路径；其他形状直接抛错。反馈路径：

1. 校验负载（反馈编号是正整数、分类在枚举内、平台是 `android`/`ios` 或空、版本号只含字母数字和 `.+_-` 且不超过 32 个字符或空、内容 1 到 2000 个字符），不合法就抛错，不占配额。版本号是客户端写的自由文本，会出现在 Issue 正文的表格里（表格不在代码围栏内），所以字符集必须收紧，否则能夹带 Markdown 链接或破坏表格。
2. `redactRecord`、`withholdIfSuspicious`（现有函数，原样复用）处理内容。
3. 占位键 `fb#<项目>#<反馈编号>`：已是 `open` 就直接返回已有的编号和链接；是 `creating` 且没过期就返回 `in_progress`（让后端稍后再来，不抛错，免得误触 Lambda 的错误告警）。
4. 配额键 `quota#<项目>#feedback#<北京日期>`，上限来自环境变量 `DAILY_FEEDBACK_LIMIT`；用完就释放占位并返回 `quota_exceeded`。
5. 开 Issue（`buildFeedbackIssue`，见下），记录 `state=open`、Issue 编号、链接，再发通知邮件；失败时释放占位和配额并抛错（触发现有的 Lambda 错误告警）。

返回值是 `{ status: 'created' | 'exists' | 'in_progress' | 'quota_exceeded', issueNumber?, issueUrl? }`。真正的失败（GitHub 不可用、令牌失效、公开仓库未放行）抛错，由后端当作一次失败重试，同时 Lambda 的 `Errors` 指标让现有告警发邮件。

占位键用反馈编号而不是内容指纹：两条一模一样的反馈是两个用户的两次表达，应该各自成 Issue，不能像错误那样合并计数。

`buildFeedbackIssue`：标题 `[<项目>] [反馈] <脱敏后首行>`（超长截断，沿用现有的 120 字上限；被扣留时首行是「已扣留：疑似含敏感信息」）；正文第一行 `<!-- feedback project=<项目> id=<编号> v=1 -->`；一张表（分类、平台、版本、提交时间，空值显示 `-`）；`### 反馈内容` 后是代码围栏里的脱敏内容（沿用 `fenceSafe`，内容里的三个反引号会被换成三个单引号，围栏不会被提前关闭）。如果脱敏时发生截断，追加一行说明。标签 `user-feedback`、`project:<项目>`、`feedback:<分类>`，没有 `auto-triage`。

### 6. 反馈有自己的每日上限，0 表示暂停

运维栈新增参数 `DailyFeedbackLimit`（默认 30，下限 0）和环境变量 `DAILY_FEEDBACK_LIMIT`，`deploy.sh ops` 里对应 `FEEDBACK_DAILY_LIMIT`。允许设为 0：此时每条反馈都会被「额度用完」挡住并留在 `pending`，相当于不删栈、不动 IAM 就能暂停反馈开 Issue，补上 `运维人员能停止分诊` 在反馈这边的对应物。这个值也会马上触发额度告警，是有意的：暂停期间你应当知道。

额度用完时 Lambda 打一行 `TRIAGE_QUOTA_EXCEEDED ... kind=feedback ...`，复用现有的指标过滤器和告警，不新建资源；只把告警描述改成「错误或反馈」。后端收到 `quota_exceeded` 就把这行推迟到次日北京时间 00:00，不增加失败次数，也就不会每分钟敲一次 Lambda。

### 7. 调用方式和日志约束

后端用 `@aws-sdk/client-lambda`（新依赖）的 `InvokeCommand`，客户端超时 35 秒（略大于 Lambda 的 30 秒超时）。后端日志只记反馈编号、结果状态、SDK 错误名和 `FunctionError` 类别，不记返回体、不记 Lambda 的 `errorMessage`：它是 Lambda 内部错误文本，虽然不含反馈正文，但没有必要带出来，排查看 Lambda 自己的日志。Lambda 自己的日志只写反馈编号、Issue 编号和被扣留的检查类别名。

### 8. 函数名由部署自动注入

应用栈 `app.yaml` 同时做两件事：给任务角色加 `lambda:InvokeFunction`，资源限定为 `arn:...:function:${ProjectName}-error-triage`（应用栈不能引用运维栈的输出，运维栈反过来依赖应用栈，所以按命名约定拼 ARN）；并给容器加环境变量 `FEEDBACK_SYNC_FUNCTION`。容器入口 `deploy/docker/entrypoint.js` 把它映射成配置项 `feedback.sync_function`。这样「有权限」和「知道函数名」在同一个栈里一起生效，不会只配了一半，也不需要你再往 `secrets.local.yaml` 里手填。放弃的方案是写进 `secrets.local.yaml`：多一个手工步骤，且容易和 IAM 不一致。本地开发和 `dev_test` 模式没有这个环境变量，配置项为空，后端不尝试同步（规格「没有配置同步目标时只存库」）。

### 9. 字符数口径：UTF-16 码元，三处一致

2000 字上限在 Flutter（`String.length`）、后端（`string.length`）和 Lambda（`string.length`）三处都按 UTF-16 码元计数，一个 emoji 算 2。这样任何一层都不会出现「这一层放行、下一层又截断」。数据库里的 CHECK 按 `char_length`（码点数），比三处都宽松，不会误拒。

### 10. 前端

- 路由 `/feedback` 加在 `main.dart` 里，与 `/about` 同级（不在底部标签的壳里）。
- 页面 `frontend/lib/pages/feedback/feedback_page.dart`，样式一律用 `context.colors`、`AppText`、`AppRadius`。分类用 `ChoiceChip`；提交按钮旁固定放公开提示，不放在可滚动区域里。
- `ApiService.submitFeedback(...)`。后端的 429 带中文 `message`，现有的 `errorMessageOf` 会直接展示它，不用单独处理。
- 平台用 `dart:io` 的 `Platform`；版本号新增依赖 `package_info_plus`。这会带来一个原生插件（iOS 的 `Podfile.lock` 会变）。**这是本变更里唯一一处你没有明确点头的新依赖**：不想要的话，可以删掉「带 App 版本」这一项，反馈里就只有平台。

### 11. 注销清除

把 `user_feedback` 加进 `AccountPurgeService` 的 `PERSONAL_TABLES`。注销事务和每天 04:00 的补扫共用同一份清单，所以补扫自动覆盖；测试用的 `PURGE_ENTITIES` 也要加上这个实体。

## 与旧文档、旧设计不一致的地方

- `docs/architecture.md`、`deploy/README.md`「错误分诊」一节、`deploy/cfn/ops.yaml` 的 Description 把分诊描述成只处理日志，要补上反馈入口。
- `deploy/README.md` 的「暂停分诊」（`TRIAGE_ENABLED=false`）现在只停日志订阅，反馈同步不受影响；要停反馈用 `FEEDBACK_DAILY_LIMIT=0`，要写明。
- `ops.yaml` 里 `FunctionEventInvokeConfig` 的「最多重试 1 次、保留 1 小时」只管异步调用（日志订阅），同步调用不受它影响，注释里要说清。
- 归档提案 `triage-issues-in-own-repo` 里写的「agent 只信作者是你账号且带 `auto-triage` 标签的 Issue」是本变更的前提：反馈 Issue 与错误 Issue 用同一个令牌开，作者一样，只有标签能区分。
- 项目约定「所有按用户的数据查询都必须带 `user_id`」：提交和限流的查询都带；同步任务是系统任务，按状态批量取行，不是用户发起的查询。
- 主规格 `ops/error-triage` 的 Purpose 仍只提 ERROR 日志，这次不改：反馈的行为写在 `feedback/` 下，只在两条会被字面冲突的要求上做了增量。

## Risks / Trade-offs

- [反馈文字公开，脱敏漏网会泄露] → 复用分诊的脱敏和兜底闸门，漏网和误扣的概率与错误日志同级；被扣留时 Issue 只写占位，原文留在库里；提交时有单独同意的常驻提示；每日 30 个的上限；反馈页明确提示请勿填写个人信息。自由文本比日志更容易触发闸门（例如贴了带长 ID 的链接），误扣方向是安全的，代价是你要去库里按编号看原文（`deploy/admin-run-sql.sh`）。
- [反馈里的提示词注入，影响自动修复 agent] → 反馈 Issue 不带 `auto-triage`，正文在代码围栏里，agent 只信 `auto-triage`。agent 那一侧是否遵守这一条，不在本变更范围内。
- [两个 Issue 来自同一个令牌，作者一样，agent 配置错了就会混] → 这是已知的依赖点（见上一节），写进了规格要求；agent 那边需要显式忽略 `user-feedback`。
- [Lambda 开好 Issue 但后端没写回] → 下一轮同步同一个反馈编号，Lambda 返回已有编号，后端补记，不会多开。
- [Lambda 的 DynamoDB 占位记录 90 天后过期，之后同一个编号再被同步会开出重复 Issue] → 反馈 24 小时内没成功就被放弃，不会拖到 90 天；人工重投失败的旧反馈前要先看 Issue 仓库里有没有该编号。
- [额度打满的反馈被推迟，两天都满则超过 24 小时被标为失败] → 30 条的上限和每用户 5 条的限流之下需要持续两天的灌水；失败会写 ERROR 日志、触发分诊开 Issue 提醒你，反馈仍在库里。
- [登录用户批量刷反馈] → 每用户每天 5 条；全局 30 个 Issue；设置 `FEEDBACK_DAILY_LIMIT=0` 可以立刻停止开 Issue。
- [后端与 Lambda 多一层耦合] → 函数名由同一个栈注入，函数不存在时调用失败，按失败处理，24 小时后放弃并告警；没有注入时只存库。
- [`package_info_plus` 新增原生依赖] → 见决策 10，可以去掉。

## Migration Plan

1. `deploy/deploy.sh ops`（管理员凭证）：运维栈加 `DailyFeedbackLimit`，Lambda 换成支持反馈入口的新代码。没有调用方时无害，错误分诊照常。
2. 合并 PR。CI 的迁移任务先执行 `backend/migrations/<日期>-user-feedback.sql`（可重复执行，`CREATE TABLE IF NOT EXISTS`）；随后部署任务会因为 `app.yaml` 改了 IAM 而 AccessDenied 并自动回滚，线上不受影响。
3. `deploy/release.sh`（管理员凭证）：应用栈加权限和环境变量，新镜像上线。从这一刻起后端才开始同步反馈。
4. 在 `mysecretary` 仓库里补建标签：`user-feedback`、`feedback:bug`、`feedback:idea`、`feedback:other`。
5. 发 Android 包（走现有的 `release-android` 流程）。

回滚：后端回到上一个镜像即可，`pending` 的反馈留在库里不丢；Lambda 的改动是加法，旧代码不认识反馈事件但也不会有人再发；`user_feedback` 表保留，不需要删。要立刻停止开 Issue，把 `FEEDBACK_DAILY_LIMIT` 设为 0 再 `deploy.sh ops`。
