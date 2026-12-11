## Why

线上出错时，现在只有两条手挑的邮件告警（支付宝连不上、退款异常）。其他错误，比如 LLM 调用失败、扣点失败、存消息失败、未捕获的异常，只躺在 14 天后就会被删的日志里，没人去翻就没人知道。

现在做，是因为刚完成 CI/CD（合并即部署），上线变快了，需要一条对称的"发现问题"通道。它也是后续"智能体自动修复"（阶段 2、3）的输入：Issue 是前后两段之间的契约。所以先把阶段 1 单独做出来，跑一段时间看噪音有多大，再决定后面做不做、怎么做。

## What Changes

- 新增分诊管道：CloudWatch 日志订阅过滤器 → Lambda（脱敏、算指纹、限流）→ DynamoDB（去重和计数）→ 在私有仓库 `CurryXuXiaoGang/curry-issue` 开 GitHub Issue。同一个错误只开一个 Issue，重复出现只累加次数、按间隔追加评论。
- 新增独立的第三个栈 `mysecretary-ops`（`deploy/cfn/ops.yaml`），含 Lambda、DynamoDB 表、订阅过滤器、两条告警（分诊自身出错、当日 Issue 配额用尽）。用管理员凭证部署，**不**接入 CI 自动部署。
- 新增 `deploy/lambda/error-triage/`（Lambda 代码和测试）、`deploy/ops.sh`，`deploy.sh` 加 `ops` 子命令；`teardown.sh` 一并清理这个栈。
- GitHub 令牌（细粒度 PAT，只授权 `curry-issue` 一个仓库的 Issues）放在本地被 git 忽略的文件里，由脚本上传到 Secrets Manager 的**独立**密钥，不放进应用容器能读到的 `app-config`。
- Issue 约定从第一天起就对多项目友好：必须带 `project:<名字>` 标签、`[<名字>]` 标题前缀和正文头部的机器标记；去重键带项目名。你其他项目以后可以往同一个收件箱写。
- 开出新 Issue 后，向现有的告警主题发一封邮件（脱敏标题加链接）。用你自己的令牌开 Issue 时，GitHub 不一定会通知你本人，所以不能指望它。
- 后端小改（只改日志，不改行为）：`chat.controller.ts`、`chat.service.ts` 里 3 处 `console.error` 改成带级别的 `Logger.error`，否则聊天主链路的失败不会被抓到；云端后端日志改成单行 JSON（用环境变量 `LOG_FORMAT=json` 开启，本地开发不变），让一段堆栈和错误成为同一条日志。
- 同步文档：`docs/architecture.md`、`docs/aws-deployment.md`、`docs/configuration.md`、`deploy/README.md`。

**不做什么：**

- 不做阶段 2、3：不起 EC2、不让智能体改代码或开 PR、不创建 GitHub App。
- 不抓 WARN 级别日志（里面多是支付宝查单失败这类噪音，现有邮件告警已覆盖）。
- 不自动给 Issue 分类，类别由你手工打标签。
- 不改现有两条邮件告警。
- 不做通用的多项目平台：Lambda 和 DynamoDB 只服务 mysecretary，只是 Issue 的约定留好了位置。
- 不自动重开已关闭的 Issue，复发只在原 Issue 下追加评论。
- 不把本仓库改成私有（Free 套餐的私有仓库没有规则集和 Environment，会让现有流水线失效）。
- 不改后端的业务行为和接口。

## Capabilities

### New Capabilities

- `ops/error-triage`: 生产错误日志变成去重、脱敏、限流后的 GitHub Issue 的可观察行为，含约定标签、配额、通知、停止开关和自身故障告警。

### Modified Capabilities

- `deploy/deploy-scripts`: 新增运维栈的部署命令、GitHub 令牌的提供方式，以及销毁脚本对运维栈的清理。均为新增要求，不改已有要求。

## Impact

- 新增文件：`deploy/cfn/ops.yaml`、`deploy/lambda/error-triage/`、`deploy/ops.sh`、`deploy/tests/` 下的桩测试、`.gitignore` 里令牌文件一行、`deploy/deploy.example.env` 新增配置项。
- 修改文件：`backend/src/chat/chat.controller.ts`、`backend/src/chat/chat.service.ts`、`backend/src/main.ts`（日志）、`deploy/cfn/app.yaml`（设置 `LOG_FORMAT=json`）、`deploy/deploy.sh`、`deploy/status.sh`、`deploy/teardown.sh`、上面列的四份文档。
- 部署影响：改后端日志和 `app.yaml` 会触发一次正常的自动部署；ops 栈和 Lambda 代码的改动不触发后端部署。
- AWS 费用：DynamoDB 按需计费、Lambda 调用量很小，预计每月不到 1 美元。
- 需要你手工做的两件事（别人替不了）：新建私有仓库 `curry-issue`；创建细粒度 PAT。
- 风险：脱敏漏网（缓解：Issue 在私有仓库，且 Lambda 开 Issue 前会确认目标仓库是私有的，不是就拒绝）；Issue 噪音（缓解：只抓 ERROR、指纹去重、每日新 Issue 上限）。
