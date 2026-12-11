## Context

动机和范围见 proposal.md，行为要求见 specs/ops/error-triage。和方案直接相关的现状：

- 后端是 NestJS，日志走 Nest 自带的 `Logger`，在 Fargate 里输出到标准输出，由 `awslogs` 驱动写进日志组 `/ecs/mysecretary`（保留 14 天）。现状是带终端颜色码的纯文本：`\x1b[32m[Nest] 1  - \x1b[39m12/10/2026, 10:00:00 AM \x1b[31m  ERROR\x1b[39m \x1b[38;5;3m[LlmService] …消息`，不是 JSON（线上实测，见第 5 条）。
- 日志驱动没有配置多行合并（`app.yaml` 的 `LogConfiguration` 只有组、区域、前缀三项），所以一段多行堆栈会被拆成每行一条日志事件，续行里没有任何级别标记。
- 后端有 3 处 `console.error`（`chat.controller.ts:62` 大模型调用失败，`chat.service.ts:73` 扣点失败，`chat.service.ts:86` 存消息失败），输出没有 `ERROR` 级别标记。
- 已有的告警模式：`app.yaml` 里 `MetricFilter` + `Alarm` → `base.yaml` 的 SNS 主题 `${ProjectName}-alerts`（邮件订阅，通过 `${ProjectName}-base-AlertTopicArn` 导出）。
- CI 部署角色故意没有 IAM 写权限，也不能新增告警和日志组（`deploy/ci/README.md`）。Lambda 需要执行角色，所以不能走 CI 部署。
- 部署脚本约定：`deploy/*.sh` 加 `lib/common.sh`，用本机管理员凭证；`cfn_deploy` 用 `CAPABILITY_IAM`；个人密钥放被 git 忽略的 `*.local.*` 文件再由脚本上传 Secrets Manager。应用容器的两个角色只能读三个固定密钥和用 SES 发信。
- 仓库公开（见 proposal 的"不做什么"），所以 Issue 不能开在这里。

## Goals / Non-Goals

**Goals：**

- 一个新的 ERROR 日志在几分钟内变成私有收件箱里一个脱敏、去重的 Issue，并给你发一封邮件。
- 管道任何一环出故障都不影响线上服务，也不会悄悄坏掉：自身出错有告警，状态命令能看出是否在运行。
- 随时可以停、可以删，停的时候不丢记录。

**Non-Goals：**

- 不为阶段 2、3 预先做任何东西（GitHub App、worker、项目到代码仓库的映射），只把标签约定定下来。
- 不做精细的错误分类和严重度评分，类别由人手标。
- 不改变后端业务行为。

## Decisions

### 1. Issue 放进独立的私有仓库 `curry-issue`

仓库名是部署参数 `ISSUE_REPO`（默认 `CurryXuXiaoGang/curry-issue`），不写死在代码里。仓库里不放代码，只放 Issue；Lambda 代码仍在本仓库，随 PR 审查。

放弃的方案：
- 开在公开仓库加重脱敏：脱敏做不到万无一失（邮箱、订单号、SQL 参数、内部路径），一个未修复的报错公开出来也等于披露漏洞。
- 把本仓库改私有：Free 套餐的私有仓库没有规则集和 Environment，现有的分支保护和 `production` 环境会失效，OIDC 信任策略要求 `environment:production` 也会让部署整体失败。

### 2. 多项目约定从第一天起就写进格式

标签 `project:<名>`（程序识别，阶段 3 靠它找到代码仓库）、标题前缀 `[<名>]`（给人看，GitHub 通知邮件不显示标签）、正文第一行不可见标记 `<!-- triage project=<名> fp=<指纹> v=1 -->`（程序读取）。去重键带项目名。类别标签由你手工打，用统一前缀（如 `cat:bug`），和项目标签分开。

不做通用平台：Lambda、DynamoDB 只服务 mysecretary，别的项目要接就各部署一份或接别的来源，只要遵守同一套标签约定。

### 3. 独立的第三个栈 `mysecretary-ops`，管理员凭证部署

模板 `deploy/cfn/ops.yaml`，脚本 `deploy/ops.sh`，`deploy.sh` 加 `ops` 子命令。

放弃的方案：
- 放进 `app.yaml`：CI 角色不能改告警、日志组和 IAM，一改 CI 自动部署就会 AccessDenied 并回滚。
- 放进 `base.yaml`：它"很少改"，而且生命周期不同（分诊要随时开关、随时迭代）。

订阅过滤器也放在 ops 栈里，通过日志组名引用 `/ecs/mysecretary`，所以必须先有应用栈。`ops.sh` 开头检查它，没有就在修改任何东西之前退出。

### 4. 订阅过滤器直连 Lambda，只放行 JSON 里 `level` 为 `error` 的记录

过滤器用 JSON 过滤语法 `{ $.level = "error" }`：只有合法 JSON 且 `level` 等于 `error` 的事件才会调用 Lambda，其他事件（含非 JSON 的杂项输出）在 CloudWatch 一侧就被挡掉，调用量最小。Lambda 里再解析一次并校验，不符合的丢弃。

放弃的方案：
- 复用现有"告警 → SNS → Lambda"：告警只能处理预先写死的关键字，而且拿不到日志正文，做不了通用分诊。
- 子串模式 `"ERROR"`：线上实测它会命中对象多行打印里的 `severity: 'ERROR'` 这类续行，噪音多。

### 5. 让后端日志适合被分诊：云端输出单行 JSON，3 处 `console.error` 改 `Logger.error`

- `main.ts` 在环境变量 `LOG_FORMAT=json` 时给应用传入 `new ConsoleLogger({ json: true })`；没有这个变量时保持现在的默认日志器，本地开发不变。云端在 `app.yaml` 任务定义的 `Environment` 里设 `LOG_FORMAT=json`。用环境变量而不是 `config.yaml`，因为日志器在配置加载之前就要创建。
- 3 处 `console.error` 改成 `Logger.error(消息, 堆栈, 上下文)`，这样才会作为 `level=error` 的 JSON 记录输出。用户看到的提示不变。
- 单行 JSON 里 `level`、`context`、`message` 是独立字段，堆栈在 `stack` 字段里（换行转义），或者像异常处理器那样直接写在 `message` 里。一条记录就是一个日志事件，不依赖驱动怎么合并多行。三条现有 `MetricFilter` 是子串匹配，对 JSON 文本仍然有效，由测试覆盖。

放弃的方案：
- 保留文本格式，加 `NO_COLOR=1` 并用 `awslogs-multiline-pattern` 合并多行：依赖驱动的缓冲行为，安静的服务上最后一条记录可能要等到下一行日志才发出；而且对象多行打印的续行仍会变成没有头部的孤立事件。
- 在 Lambda 里按时间戳把相邻事件拼回去：续行不含 `ERROR`，被订阅过滤器挡在外面，拼不起来。

**已知限制：** 不经过 Nest 日志器的输出不是 JSON，也不会进分诊：进程级崩溃（未被捕获的异常直接写标准错误）、`main.ts` 里启动时的两句 `console.log`、第三方库自己打印的内容。崩溃会让 ECS 重启任务，部署回滚和健康检查已经覆盖，不在本变更范围内。

**实测（任务 1.2，取自线上日志组最近 14 天的前 2000 条，只统计格式，不看内容）：**
- 2000 条里 1629 条带终端颜色码。真实的 ERROR 行头部是 `\x1b[32m[Nest] 1  - \x1b[39m12/10/2026, 10:00:00 PM \x1b[31m  ERROR\x1b[39m \x1b[38;5;3m[上下文]`，**行首是颜色码而不是 `[Nest]`**，所以最初设想的多行合并正则 `^\[Nest\]` 匹配不到。
- 级别分布：LOG 973、WARN 532、ERROR 2，WARN 占 27%，印证"只抓 ERROR"。
- 子串模式 `"ERROR"` 在带颜色码的文本上能匹配，但也会命中对象多行打印里的 `severity: 'ERROR'` 这类续行（每行一条日志事件，没有 Nest 头部）。
- 没有任何一条日志事件含换行，证实现在每行都是独立事件。
- 本地用后端依赖的 NestJS 12 验证：`ConsoleLogger` 加 `{ json: true }` 时每条记录只输出一行 JSON，字段为 `level`、`pid`、`timestamp`、`message`、`context`、`stack`，不带颜色码；`level` 取值为小写的 `error`、`warn`、`log` 等。

**线上验证（任务 3.2，PR #10 合并并部署之后，镜像 `fc0b3568`）：**
- 新任务写出的日志是单行 JSON，没有颜色码。
- 用一次性 Fargate 任务（同一个镜像、同一个日志器）打了一条带堆栈的合成 error：它在日志组里是**一个**事件，`stack` 字段含 10 行；订阅过滤器用的 `{ $.level = "error" }` 在真实日志上命中恰好这一条，`{ $.level = "warn" }` 一条都不命中。
- 拿这条真实记录的结构，把 `message` 换成三个告警关键字，用 `aws logs test-metric-filter` 测现有的三条告警模式：`"ALIPAY_OUTBOUND_DOWN"` 命中，`?"ALIPAY_REFUND_FAILED" ?"ALIPAY_REFUND_STUCK"` 命中两条，无关消息不命中。
- 本机 `curl https://mysecretary.curryxu.com/health` 被重置（HTTP 请求回了 503），但 ALB 目标是 `healthy`，ALB 的 5XX 指标（ELB 和目标两种）为空，所以不是线上问题，而是本机网络（公司网络拦截，见 `deploy/README.md` 常见问题）。这一条没有从外部网络独立验证过。

### 6. 脱敏发生在 Lambda 里，先于一切存储和发送

按顺序做：去掉终端颜色码；整块 PEM 私钥和数据库报错里 `PARAMETERS: [...]` 的查询参数（找不到结束标记就一直替换到末尾，宁可多删）；JWT 和 `Bearer` 令牌；bcrypt 哈希；AWS 访问密钥、GitHub 令牌和 `sk-` 密钥；邮箱（含非 ASCII）；`Authorization` 头（认证方案和凭证一起替换）；键值对里敏感键（名字以 `password`、`secret`、`token`、`api_key`、`private_key`、`authorization` 结尾，如 `client_secret`、`access_token`，但不含 `output_tokens` 这类）的值；IP 地址（IPv4 和 IPv6）；24 位以上、同时含字母和数字的长串；带分隔符的 16 位编号和手机号；11 位以上的数字串（订单号、商户号、手机号）。UUID 和文件路径不脱敏：UUID 是排查影响面要用的内部标识，路径是指纹要用的堆栈帧。消息保留前 2000 个字符，堆栈保留前 40 行，超出就截断并注明。脱敏之前先把输入限制在 8000 个字符、100 行以内，并丢掉被切断的那个词：既避免正则在超大日志上变慢，也避免把半截密钥留在输出里。所有"一串字符后面跟着某个标记"的正则都用 `(?<!…)` 限定只从这串字符的开头匹配，耗时随输入线性增长（独立的对抗性审查在 50 KB 字母串上复现过平方级的 ReDoS，要 5 秒，已修复并有耗时测试）。原文只存在于处理这一批日志的内存里，不进 DynamoDB、不进 Issue、不进 Lambda 自己的日志。

这是纵深防御的第一层；第二层是 Issue 在私有仓库，第三层是开 Issue 前确认仓库是私有的（见 10）。

### 7. 指纹：位置加归一化后的首行

指纹 = sha256(项目名 + 日志上下文（如 `LlmService`）+ 归一化后的消息首行 + 堆栈里第一个应用代码帧的"文件名加函数名"（不含行列号））取前 12 位十六进制。归一化指：脱敏之后再把剩余的数字串、UUID、十六进制串替换成占位符。

初始偏细一点：宁可对同一个错误偶尔多开一个 Issue，也不要把两个不同的错误合并成一个而被遮住。试跑一段时间后再按实际情况调粗。

### 8. DynamoDB 单表，主键只有一个字符串

表名 `${ProjectName}-triage`，按需计费，主键 `pk`，TTL 属性 `expires_at`。两类记录：

| `pk` | 内容 |
|---|---|
| `fp#<项目>#<指纹>` | `state`（creating 或 open）、`issue_number`、`count`、`first_seen`、`last_seen`、`last_commented_at`、`last_commented_count`、脱敏后的标题、`expires_at`（最后一次出现加 90 天） |
| `quota#<项目>#<北京日期>` | `new_issues`、`expires_at`（7 天后） |

DynamoDB 的 TTL 删除最多滞后 48 小时，所以代码自己比较 `expires_at`，过期的记录当作不存在。北京日期按 UTC+8 手算，不依赖 Lambda 的 `TZ` 环境变量（它是保留变量）。

### 9. 开 Issue 的顺序：先占位，再配额，再调 GitHub，失败就回滚

对一批日志里每个互不相同的指纹（先在批内合并计数）：

```
记录已存在且 open -> 次数累加；距上次评论 >= 6 小时 -> 追加评论
记录不存在或已过期 ->
  1. 条件写入 state=creating 占位（已有占位且不超过 10 分钟 -> 放弃，别人在开）
  2. 配额 +1（条件：当日 < 上限）；超限 -> 删占位，记一行 TRIAGE_QUOTA_EXCEEDED，结束
  3. 确认目标仓库私有（每个冷启动查一次，结果缓存）
  4. 调 GitHub 开 Issue；成功 -> 占位改 open 并写 issue_number，发通知邮件
     失败 -> 删占位、配额 -1、抛出错误（触发告警和一次重试）
```

占位和条件写入保证并发或重复投递时最多一个 Issue。占位超过 10 分钟视为上次崩溃遗留，可被接管。次数在 Lambda 重试时可能略偏多，是近似值，不影响判断。

放弃的方案：先开 Issue 再记录：并发时会重复开，GitHub 上的重复 Issue 删不干净。

### 10. 开 Issue 前确认目标仓库是私有的

调 `GET /repos/{ISSUE_REPO}`，`private` 不是 `true`（或查不到）就抛错，不开 Issue。这是对"配置写错成公开仓库"的最后一道防线，代价是每个冷启动多一次 API 调用。

### 11. GitHub 令牌：细粒度 PAT，独立密钥，本地文件上传

细粒度 PAT 只授权 `curry-issue` 一个仓库，权限只给 Issues 读写（元数据读是默认附带的）。存 Secrets Manager 的 `${ProjectName}/github-issue-token`，**不**放进 `app-config`（容器启动时会读它）。本地文件 `deploy/github-issue-token.local`（被 `.gitignore` 忽略，只有令牌一行），上传逻辑照 `secrets.sh`：被 git 跟踪就拒绝，内容和云上一致就不写。密钥由脚本在部署栈之前创建，Lambda 角色按名称前缀授权读取。

放弃的方案：GitHub App。阶段 3 需要它，但阶段 1 要你手工建 App、装到仓库、保管私钥，签 JWT 换令牌也多一块代码，"试跑看看"阶段不值得。换成 App 时只需要换取令牌的那一小块。

用 PAT 开 Issue，作者是你本人，GitHub 默认不会为你自己的操作发通知，所以新 Issue 的通知不能依赖 GitHub（见 12）。PAT 会过期，过期后表现为 GitHub 返回 401，由 Lambda 报错告警发现。

### 12. 新 Issue 通知走现有告警主题

每开出一个新 Issue 向 `${ProjectName}-alerts` 发一封邮件，只含脱敏标题和链接。不新建主题、不新增订阅。被每日上限（默认 10）限制住，最坏每天 10 封。评论不发邮件。

### 13. Lambda 代码的交付：栈里放占位，脚本更新真代码

CloudFormation 的内联代码上限 4 KB，放不下；放弃的方案：
- 新建 S3 桶做制品：多一个先有鸡还是先有蛋的资源。
- 做成容器镜像放 ECR：要改基础栈加仓库，且 Lambda 镜像和后端镜像的构建链路不同。

做法：模板里函数用一个几行的内联占位处理程序创建；`ops.sh` 把 `deploy/lambda/error-triage/` 确定性打包（固定时间戳、固定文件顺序，排除 `*.test.mjs` 和 `test-helpers.mjs`），和函数当前的 `CodeSha256` 比较，不同才调用 `update-function-code` 并等待更新完成。模板本身没变时 CloudFormation 不会覆盖脚本更新的代码。

代码用 Node.js ESM，**零 npm 依赖、没有构建步骤**：AWS SDK v3 由运行时自带，GitHub 调用用内置 `fetch`。运行时用 `nodejs24.x`，新加坡区域不可用时降到 `nodejs22.x`，不影响其他设计。实测（任务 1.1）：`aws lambda list-layers --compatible-runtime nodejs24.x` 在 `ap-southeast-1` 被服务端接受，按 `nodejs24.x` 实施。

### 14. 告警、开关和限制

- `${ProjectName}-triage-errors`：Lambda 的 `Errors` 指标 ≥ 1（5 分钟）→ 告警主题。覆盖令牌失效、GitHub 不可用、仓库不是私有、写记录失败。
- `${ProjectName}-triage-quota`：Lambda 自己的日志组（模板里显式创建，保留 14 天）上对 `TRIAGE_QUOTA_EXCEEDED` 建 `MetricFilter` 和告警，模式和现有两条一致。
- 开关：部署参数 `TRIAGE_ENABLED`（默认 true）。设为 false 时模板里的订阅过滤器按条件不创建，函数和表保留。应急时也可以直接 `aws logs delete-subscription-filter` 立即停。
- 异步调用配置：最多重试 1 次，事件最长保留 1 小时。
- **不设预留并发**：新开的 AWS 账号并发上限可能很低，预留并发要求账号保留足够的未预留额度，设了可能失败。并发安全靠第 9 条的占位来保证，不靠并发度。

### 15. 目录与测试

代码在 `deploy/lambda/error-triage/`，按职责分文件：解析日志、脱敏、指纹、分诊主流程（外部依赖通过参数注入）、GitHub 调用、入口。测试用内置的 `node --test`（传 `*.test.mjs` 文件列表，Node 22 以后不再递归目录），主流程用内存版的记录存储和假 GitHub（放在 `test-helpers.mjs`，和 `*.test.mjs` 一起不打包进 Lambda），AWS 适配层用假的 SDK 命令类核对条件表达式。`deploy/tests/test_ops_lambda.sh` 包一层去调用它，这样 `deploy/tests/run.sh` 和 CI 的"部署脚本"这一组（`deploy/**` 变化时就会跑）自动覆盖到，不用改 CI 工作流。部署脚本照现有方式用桩 `aws` 命令测试。

## 与现有文档和设计不一致的地方

- `docs/architecture.md`、`docs/aws-deployment.md` 现在都写"两个栈"，改后是三个，要同步改，并在监控一节补上分诊。
- `openspec/specs/deploy/aws-hosting` 的"密钥不出现在镜像、模板和代码仓库中"只列了 API 密钥、JWT 密钥、数据库密码和支付私钥，没有 GitHub 令牌。本变更不改它，令牌的要求写在 `deploy-scripts` 新增的要求里。
- 之前和你讨论时提到的"把 Lambda 预留并发设为 0 当紧急开关"这条退路已放弃，原因见第 14 条。
- 阶段图里没有的三样东西：私有仓库检查、新 Issue 邮件通知、多项目标签约定。
- 云端日志格式从带颜色码的文本变成单行 JSON：`deploy/README.md` 和 `docs/` 里凡是写了"看日志"的地方要补上读法；`docs/architecture.md` 的监控一节要注明云端日志是 JSON、本地是文本。
- `deploy/teardown.sh` 现在的删除顺序是应用栈、基础栈。运维栈导入了基础栈的告警主题，不先删它会让基础栈删除失败，所以要把运维栈排到最前面。

## Risks / Trade-offs

- [脱敏漏网] → 私有仓库加开前确认私有；用邮箱、令牌、订单号、SQL 参数等典型样例写测试；试跑第一周你抽检 Issue 内容并把漏网的样式补进规则。
- [生产日志变成 JSON 后人读起来费劲] → `deploy/README.md` 写明读法（用 `jq` 取 `message` 和 `stack` 字段，写文档时实测命令后再写进去）；本地开发不受影响，因为开关只在云端任务定义里设。
- [现有三条邮件告警对 JSON 文本失效] → 它们是子串匹配，理论上仍有效；用 `aws logs test-metric-filter` 拿 JSON 样例逐条验证，写进 PR A 的测试和验收。
- [噪音和重复 Issue] → 只抓 ERROR、指纹去重、每日上限、评论节流；指纹初始偏细，试跑后调整。
- [PAT 过期或被撤销] → 表现为 `Errors` 告警邮件；创建时设一个你能记住的过期日期。
- [日志组被重建后订阅过滤器消失] → 应用栈只有 `teardown.sh` 会删，它已经先删运维栈。万一发生，`status.sh` 会显示"分诊未运行"。
- [DynamoDB TTL 滞后] → 代码自己比较过期时间。
- [分诊记录只存脱敏后的内容] → 好处是 DynamoDB 里没有敏感数据；代价是排查脱敏问题时拿不到原文，要去 14 天内的原始日志里按时间找。

## Migration Plan

两个 PR，按顺序：

1. **PR A（会触发后端自动部署）：** 后端 3 处日志改动、`main.ts` 的 JSON 日志开关、`app.yaml` 里设置 `LOG_FORMAT=json`。合并后用 `aws logs tail` 确认线上日志已经是单行 JSON，并用 `aws logs test-metric-filter` 确认现有三条告警模式仍匹配 JSON 样例。这一步没有分诊也能独立验证，出问题直接回滚这个 PR。
2. **你手工做：** 建私有仓库 `curry-issue`、预先建好标签 `auto-triage`、`project:mysecretary`、`cat:bug`、`cat:config`、`cat:ignore`、创建只授权该仓库的细粒度 PAT、写进 `deploy/github-issue-token.local`。
3. **PR B（不触发后端部署）：** ops 栈、Lambda、脚本、文档。合并后在本机运行 `deploy/deploy.sh ops`。用 `aws logs put-log-events` 往日志组里写一条格式正确（单行 JSON，`level` 为 `error`）的合成记录，验证整条链路，再把这个测试 Issue 关掉。
4. **试跑一周**，抽检 Issue，调整指纹和脱敏，再决定阶段 2、3。

回滚：停分诊用 `TRIAGE_ENABLED=false` 重新运行 `deploy.sh ops`（或直接删订阅过滤器）；彻底移除用 `aws cloudformation delete-stack` 删 `mysecretary-ops`；日志改动单独 `git revert` PR A。已开的 Issue 留在收件箱里，不会被删。

## Open Questions

以下都可以推迟，不影响规格、方案和任务拆分：

- 新 Issue 邮件是否太吵：试跑后看每天实际数量，必要时只发汇总。
- Issue 关闭后复发是否应该自动重开：先只评论，看试跑里关闭后复发的比例。
- 何时换成 GitHub App：阶段 3 开工时。
