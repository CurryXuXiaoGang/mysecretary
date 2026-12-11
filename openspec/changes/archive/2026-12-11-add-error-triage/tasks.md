## 1. 前置核对

- [x] 1.1 确认 Lambda 运行时 `nodejs24.x` 在新加坡区域可用：`aws cloudformation describe-type --type RESOURCE --type-name AWS::Lambda::Function --query Schema --output text` 里 `Runtime` 的取值是否含 `nodejs24.x`。验证：在 design.md 第 13 条后补一句结论；不可用就把设计和后续任务里的运行时统一改成 `nodejs22.x`。
- [x] 1.2 用只读命令看线上日志的真实格式（有无终端颜色码、级别头部长什么样、续行怎么处理）。日志里有用户信息，只统计格式，不把内容贴到对话或文档里。验证：design.md 第 5 条记录了实测结论；与最初设想不同处已更新设计（结论：带颜色码、行首不是 `[Nest]`，改用云端单行 JSON，见第 4、5 条）。

## 2. 后端日志改动（PR A，会触发一次正常的自动部署）

- [x] 2.1 `backend/src/chat/chat.controller.ts` 里大模型调用失败那处 `console.error` 改成带上下文和堆栈的 `Logger.error`，用户收到的 SSE 错误事件保持不变。验证：新增一条单元测试，让聊天服务抛出普通错误，断言响应里仍写出原来的 `LLM 服务调用失败，请稍后重试` 错误事件，且日志记录器以 ERROR 级别被调用一次；`cd backend && npm test` 通过。
- [x] 2.2 `backend/src/chat/chat.service.ts` 里扣点失败和存消息失败两处 `console.error` 改成 `Logger.error`，仍然只吞掉异常、不影响回复流程。验证：补测试，让扣点和存消息分别抛错，断言回复流程照常结束且各产生一条 ERROR 日志；`npm test` 通过；`grep -rn "console.error" backend/src --include='*.ts'` 在非测试代码里不再有命中。
- [x] 2.3 `backend/src/main.ts`：环境变量 `LOG_FORMAT=json` 时给应用传入 `new ConsoleLogger({ json: true })`，没有该变量时保持默认日志器。把"根据环境变量选日志器"抽成一个可测试的小函数。验证：新增单元测试，`LOG_FORMAT=json` 时返回的日志器输出的每条记录是单行合法 JSON，含 `level`、`message`、`context`，错误记录含堆栈；未设置时返回 `undefined`（即沿用默认日志器）；`npm test` 通过。
- [x] 2.4 `deploy/cfn/app.yaml` 任务定义的 `Environment` 加 `{ Name: LOG_FORMAT, Value: json }`；现有两个 `MetricFilter` 的模式不改。验证：`git diff` 只多了这一项；`aws cloudformation validate-template --template-body file://deploy/cfn/app.yaml` 通过；用 `aws logs test-metric-filter` 拿 JSON 格式的样例（含 `ALIPAY_OUTBOUND_DOWN`、`ALIPAY_REFUND_FAILED`、`ALIPAY_REFUND_STUCK` 的单行 JSON 日志）逐条确认现有过滤模式仍匹配；`deploy/tests/test_alert_keywords.sh` 仍通过。

## 3. 发布 PR A 并在真实环境验证 JSON 日志

- [x] 3.1 为 2.1–2.4 开 PR，等 `ci-ok` 通过后合并，等自动部署完成（合并会部署到生产，执行前先和你确认）。验证：`gh run list --workflow deploy-backend.yml` 最新一次成功；出现新的 `backend-<标签>` release；`deploy/status.sh` 显示新镜像标签，`GET /health` 返回 200；`aws ecs describe-task-definition` 里能看到 `LOG_FORMAT=json`。（已完成：PR #10，镜像 `fc0b3568`，release `backend-fc0b3568`。本机 `curl /health` 被本地网络重置，以 ALB 目标 `healthy` 且 ALB 5XX 指标为空代替，见 design 第 5 条。）
- [x] 3.2 在真实环境验证线上日志：用只读命令取合并后的新日志流，确认记录是单行合法 JSON、不再带颜色码；用一次性 Fargate 任务（覆盖启动命令）以同样的日志器打印一条带堆栈的合成 error 记录。验证：在日志组里该记录是**一个**日志事件，`level` 为 `error`，`stack` 字段里有多行堆栈；现有三条告警的 `MetricFilter` 指标在合并后仍能被触发（用 `aws logs test-metric-filter` 对着这条真实记录再测一遍）。把结论记进 design.md 第 5 条。

## 4. 分诊程序（`deploy/lambda/error-triage/`，零 npm 依赖，`node --test`）

- [x] 4.1 日志解析：把每个日志事件按 JSON 解析，取出 `level`、`context`、`message`、`stack`；只有 `level` 等于 `error` 的记录通过；不是合法 JSON、没有 `level`、或级别不是 `error` 的一律丢弃。`message` 里自带堆栈（异常处理器的写法）和 `stack` 字段两种形式都要支持，合并成统一的"消息加堆栈"。仍然先去掉终端颜色码再解析，防止本地文本格式的输出混进来。验证：测试覆盖 error、warn、log、`stack` 字段形式、堆栈写在 `message` 里的形式、非 JSON 文本、带颜色码的文本、`message` 里含 "error" 字样的 warn 共八种输入，`node --test deploy/lambda/error-triage/*.test.mjs` 通过。
- [x] 4.2 脱敏：按 design 第 6 条的顺序处理 PEM 私钥、数据库报错里的查询参数、邮箱、JWT、`Bearer` 令牌、bcrypt 哈希、IP、长随机串、敏感键值、11 位以上数字串（含手机号），并做消息 2000 字符、堆栈 40 行的截断和"已截断"标注。验证：测试覆盖 spec 里邮箱、令牌、订单号、超长堆栈四个场景；再加本仓库真实日志样式的回归样例（`验证码邮件发送失败 to=…`、`通知入账失败 … order=…`、带参数的数据库报错）；断言脱敏两次与一次结果相同，且原文片段在输出里不出现。（独立对抗性审查后追加并已修复：`Authorization: Basic`、带分隔符的 16 位编号和手机号、AWS 访问密钥、GitHub 令牌、非 ASCII 邮箱、被转义两次的 JSON 密码；以及平方级耗时的 ReDoS、截断边界上的半截密钥、没有结束标记的私钥块和查询参数。）
- [x] 4.3 指纹：按 design 第 7 条计算。验证：测试断言——只有订单号或数字不同 → 指纹相同；堆栈行列号变化 → 相同；上下文、消息首行或首个应用帧不同 → 不同；项目名不同 → 不同；输出是 12 位十六进制。
- [x] 4.4 GitHub 调用：读取并缓存令牌、查询并缓存目标仓库是否私有、开 Issue（标题 `[项目] …`、标签 `project:<名>` 和 `auto-triage`、正文第一行机器标记）、追加评论；请求带超时，非 2xx 一律抛错。验证：用假的 `fetch` 测试：私有 → 通过；公开或查不到 → 抛错且不发出开 Issue 的请求；返回 401 → 抛错；标题超长被截断；正文第一行符合 `<!-- triage project=… fp=… v=1 -->`；缺项目名时拒绝。
- [x] 4.5 分诊主流程（DynamoDB、GitHub、SNS 通过参数注入，测试里用内存假实现），按 design 第 9 条。验证：每个 spec 场景对应至少一条测试，并在测试名里写明场景名：新错误开 Issue；批内重复只开一个且次数如实；同错误再现只累加；1 小时内不评论、超过 6 小时才评论；已关闭的 Issue 只评论、不调用重开；配额达到上限后不开、记 `TRIAGE_QUOTA_EXCEEDED`、已有 Issue 照常累加、北京时间日界前后（UTC 15:59 与 16:00）配额分属不同的天；配额拒绝的错误不留记录；占位被占用时不重复开；GitHub 失败时占位删除、配额回退、抛错；重复送达只有一个 Issue；90 天后记录过期按新错误处理；不同项目同文本各开一个；新 Issue 发通知、评论不发；通知里没有正文。`node --test` 全部通过。
- [x] 4.6 入口：解码 CloudWatch Logs 的 gzip 加 Base64 负载，用环境变量和真实 AWS SDK 客户端装配，再调用 4.5。分诊自己的日志只输出指纹、次数和事件编号，不输出日志原文。验证：用构造的负载调用入口（注入假客户端），捕获标准输出，断言其中不含任何原文片段；负载损坏时抛错而不是静默成功。
- [x] 4.7 新增 `deploy/tests/test_ops_lambda.sh`，包一层调用 `node --test ./*.test.mjs`。验证：`deploy/tests/run.sh` 全部通过且包含它；`shellcheck --severity=warning deploy/tests/test_ops_lambda.sh` 无输出。

## 5. 运维栈模板

- [x] 5.1 新增 `deploy/cfn/ops.yaml`：参数（`ProjectName`、`IssueRepo`、`TriageEnabled`、`DailyNewIssueLimit`）；按需计费的 DynamoDB 表（主键 `pk`，TTL 属性 `expires_at`）；函数（`nodejs24.x` 或 1.1 的结论、arm64、256 MB、超时 30 秒、内联占位处理程序、环境变量）；执行角色（只允许读写这张表、读 `${ProjectName}/github-issue-token*`、向告警主题发布、写自己的日志组）；14 天保留的 Lambda 日志组；允许日志服务调用函数的权限；按 `TriageEnabled` 条件创建的订阅过滤器（JSON 过滤模式 `{ $.level = "error" }`，目标日志组 `/ecs/${ProjectName}`）；异步调用配置（重试 1 次、事件保留 3600 秒）；`triage-errors` 告警；`TRIAGE_QUOTA_EXCEEDED` 的 `MetricFilter` 和 `triage-quota` 告警（告警动作和恢复动作都用 `${ProjectName}-base-AlertTopicArn`）。验证：`aws cloudformation validate-template` 通过；模板里没有 `Resource: '*'` 和预留并发设置；逐条对照 design 第 14 条无遗漏。

## 6. 部署脚本

- [x] 6.1 `deploy/lib/common.sh` 的 `load_config` 增加 `OPS_STACK`、`TOKEN_SECRET_NAME`、`ISSUE_REPO`（默认 `CurryXuXiaoGang/curry-issue`）、`TRIAGE_ENABLED`（默认 true）、`TRIAGE_DAILY_LIMIT`（默认 10）、`GITHUB_TOKEN_FILE`（默认 `deploy/github-issue-token.local`）；`deploy/deploy.example.env` 补对应说明。验证：`shellcheck` 通过；`deploy/tests/run.sh` 里现有测试仍全部通过。
- [x] 6.2 新增 `deploy/ops.sh`：先 `preflight`；应用栈未就绪或日志组不存在就在修改任何资源之前退出并说明先发布应用；检查并上传令牌（文件被 git 跟踪、不存在、以 `YOUR_` 开头都拒绝；与云上相同就不写）；`cfn_deploy` 部署 ops 栈；确定性打包（固定时间戳和文件顺序，排除 `*.test.mjs` 和 `test-helpers.mjs`），与函数 `CodeSha256` 比较，不同才更新并等待完成；最后打印栈状态和分诊是否在运行。验证：新增桩测试 `deploy/tests/test_ops.sh`，覆盖 spec 的场景：第二次运行无变更且退出码为 0；应用栈不存在时退出码非零且没有任何写调用；只改了 Lambda 代码时只调用更新代码；令牌文件被跟踪、缺失、占位符、内容未变四种情况；`TRIAGE_ENABLED=false` 时把参数传给栈。`deploy/tests/run.sh` 与 `shellcheck` 通过。
- [x] 6.3 `deploy/deploy.sh` 加 `ops` 子命令和用法说明；`all` 不包含它（ops 依赖应用栈和令牌，且是可选的）。验证：`deploy/deploy.sh` 无参数时用法里有 `ops`；`deploy/tests/test_deploy_order.sh` 仍通过，且断言 `all` 不调用 `ops.sh`。
- [x] 6.4 `deploy/status.sh` 增加运维栈状态和分诊是否在运行（用 `describe-subscription-filters` 判断订阅是否存在）；栈不存在时写"未部署"、退出码 0。验证：桩测试覆盖"栈在、订阅在""栈在、订阅不在""栈不存在"三种情况；`status.sh` 现有测试仍通过。
- [x] 6.5 `deploy/teardown.sh` 先于应用栈删除运维栈（它导入了基础栈的告警主题），`delete_secrets` 加上令牌密钥，开头的确认提示里写明会删除这些；运维栈不存在时跳过。验证：`deploy/tests/test_teardown.sh` 新增场景：运维栈存在时删除调用的顺序是运维栈、应用栈、基础栈；运维栈不存在时不报错；令牌密钥被删除；收件箱仓库没有被触碰（桩里没有任何 `gh` 或 GitHub 调用）。
- [x] 6.6 `.gitignore` 加 `deploy/github-issue-token.local`。验证：`git check-ignore deploy/github-issue-token.local` 有输出；`git ls-files deploy/github-issue-token.local` 无输出。
- [x] 6.7 确认运维栈和分诊代码的改动不会触发后端自动部署，也不会漏掉 PR 检查：`deploy/tests/test_ci_changes.sh` 增加用例——只改 `deploy/cfn/ops.yaml` 或 `deploy/lambda/**` 时，只有 `deploy_scripts=true`、`backend=false`。验证：`deploy/tests/run.sh` 通过；`grep -nE "ops\.yaml|deploy/lambda" .github/workflows/deploy-backend.yml` 没有命中。

## 7. 文档同步

- [x] 7.1 同步四份文档：`docs/architecture.md`（三个栈、云端组件表加 Lambda 和 DynamoDB、监控一节补分诊）、`docs/aws-deployment.md`（部署步骤里加可选的分诊一步）、`docs/configuration.md`（新增配置项）、`deploy/README.md`（`deploy.sh ops`、令牌文件、令牌轮换、停止和恢复分诊、标签约定、紧急停止的 CLI 命令、不由 CI 部署的说明）。验证：`grep -rn "两个栈" docs deploy/README.md` 不再有指"应用栈和基础栈只有两个"的残留；文档里每条命令和配置项名与 `deploy/ops.sh`、`deploy.example.env` 逐一一致；与 openspec 有冲突的地方以 openspec 为准并已改正。

## 8. 发布 PR B 与端到端验证

- [x] 8.1 **需要你参与：**（已完成：仓库私有，5 个标签已建，令牌已写入 `deploy/github-issue-token.local`；实测令牌对 `curry-issue` 可读写 Issues，对 `mysecretary` 创建 Issue 返回 403，无 Contents 写权限。） 新建私有仓库 `CurryXuXiaoGang/curry-issue`（我可以用 `gh` 执行，执行前先和你确认）；预先建好标签 `auto-triage`、`project:mysecretary`、`cat:bug`、`cat:config`、`cat:ignore`；在 GitHub 网页上创建细粒度 PAT（只选这一个仓库、Issues 读写、设一个你记得住的过期日期），**这一步只有你能做**，把令牌写进 `deploy/github-issue-token.local`。验证：`gh repo view CurryXuXiaoGang/curry-issue --json isPrivate` 为 `true`；`gh label list -R CurryXuXiaoGang/curry-issue` 含上述标签；令牌文件存在且被 git 忽略；用该令牌 `curl` 对本仓库 `CurryXuXiaoGang/mysecretary` 创建 Issue 会被拒绝（确认权限只限收件箱仓库）。
- [x] 8.2 为第 4–7 组开 PR B，`ci-ok` 通过后合并。验证：合并后 `gh run list --workflow deploy-backend.yml` 没有新的运行，没有新的 `backend-*` release。（已完成：PR #11 合并，最新一次部署仍是 `fc0b3568`，没有新的 release。#11 合并时漏掉了审查后的两个修复提交，已另开 PR #12 补上，部署运维栈之前必须先合并它。）
- [x] 8.3 本机运行 `deploy/deploy.sh ops`。（已完成：首次部署先建栈（订阅关）、换好代码再打开订阅，所以最终状态是 `UPDATE_COMPLETE` 而不是 `CREATE_COMPLETE`，这是设计内的两步；重跑输出"No changes to deploy"和"分诊程序代码没有变化"，退出码 0；`status.sh` 显示分诊运行中。）验证：`mysecretary-ops` 栈为 `CREATE_COMPLETE`；`deploy/status.sh` 显示分诊在运行；再运行一次，输出"没有变化"且退出码为 0；`aws lambda get-function-configuration` 里的 `CodeSha256` 与本地打包的值一致。
- [x] 8.4 （已完成：Issue #1 约 6 秒内开出，标题、正文无假邮箱和订单号原文，第二条记录只累加 `count` 到 2、没有新 Issue 和评论；告警邮箱只收到 1 封通知、无重复；#1 已标 `cat:ignore` 并关闭。）端到端合成测试：往日志组 `/ecs/mysecretary` 新建一个日志流 `triage-smoke`，用 `aws logs put-log-events` 写一条格式正确的合成记录（单行 JSON，`level` 为 `error`，`context` 为 `TriageSmoke`，消息里放一个假邮箱和一个 16 位假订单号）。验证：几分钟内 `curry-issue` 出现新 Issue，标题以 `[mysecretary]` 开头，带 `project:mysecretary` 和 `auto-triage` 标签，正文第一行是机器标记，正文和标题里没有假邮箱和订单号原文；告警邮箱收到一封只含标题和链接的通知；再写一条订单号不同、其余相同的记录，没有新 Issue，DynamoDB 里该指纹的 `count` 为 2。验证完用 `cat:ignore` 标注并关闭这个 Issue。
- [x] 8.5 （已完成：四项预期现象都出现，邮件均已收到，演练后令牌与本地一致、上限回到 10、订阅在、演练 Issue #3/#5/#6 已标 `cat:ignore` 并关闭。(c) 因当天额度已用 3 个，上限设为「已用数 + 1」即 4，而不是 1；收件箱仓库被 `ai-daily` 项目共用，检查时按 `auto-triage` / `project:mysecretary` 过滤。）故障和开关演练，每项都用新的合成记录，做完恢复原状：(a) 临时把令牌密钥改成无效值，写一条新错误，验证 `triage-errors` 告警邮件、DynamoDB 里没有遗留的占位记录，恢复令牌后同一错误再写能开出 Issue；(b) `TRIAGE_ENABLED=false deploy/deploy.sh ops` 后写一条错误，验证没有新 Issue、表里记录没变，改回后再写一条能开出 Issue；(c) `TRIAGE_DAILY_LIMIT=1` 重新部署后写两条不同的新错误，验证只开出一个 Issue、`triage-quota` 告警邮件到达，恢复为 10；(d) 按 `deploy/README.md` 里「立即停止（应急）」的命令手工删掉日志订阅，验证分诊确实停了、`deploy/status.sh` 显示「未运行」，再按文档写的恢复步骤（先 `TRIAGE_ENABLED=false` 部署一次、再改回 `true`）恢复，验证订阅重新出现。验证：四项的预期现象都出现，且结束后 `deploy/status.sh` 显示分诊在运行、`TRIAGE_DAILY_LIMIT` 是 10。
- [x] 8.6 （已完成：`openspec validate add-error-triage --strict` 通过，本机默认 Node 16 跑不起 openspec，用 Node 24 执行；两份增量规格已同步，主规格校验 30 项全部通过，随后归档。）OpenSpec 校验与收尾：`openspec validate add-error-triage --strict` 通过；把本变更里的新规格同步进主规格并归档（用 `/opsx:archive`）。验证：命令通过；`openspec/specs/ops/error-triage/spec.md` 存在；`deploy/deploy-scripts` 主规格里出现新增的四条要求。

> 提醒（不计入进度，不阻塞实施）：试跑满一周后，请抽检 `curry-issue` 里的 Issue——脱敏有没有漏网、每天的数量、有没有该合并没合并的重复——并把结论写下来，再决定阶段 2 和 3 要不要做、指纹要不要调粗、新 Issue 邮件要不要改成汇总。这些问题已列在 design.md 的 Open Questions 里。
