## Why

错误分诊原先把 Issue 开在另一个私有仓库 `curry-issue` 里，这个仓库现在已被你删除，分诊的配置却还指着它。后面要接一个自动修复 agent（DeepSeek harness 的 super agent）：它读 Issue、改代码、提 PR，还要盯 PR 上的评论。Issue 和代码分在两个仓库，PR 就不能用 `Fixes #n` 关联并关闭 Issue，agent 也要管两个仓库、两套权限，很不方便。所以让分诊直接把 Issue 开进代码仓库 `CurryXuXiaoGang/mysecretary`。

现在做，是因为分诊刚上线，还在试跑期，`mysecretary-triage` 表里只有 5 条演练留下的记录，切换成本最低；旧仓库已经不在，分诊现在开不出任何 Issue。

代价要认下来：`mysecretary` 是公开仓库，Issue 也就公开了。原设计（`add-error-triage` 的决定 1）明确否掉过"开在公开仓库"，理由是脱敏做不到万无一失。这次是有意推翻它：代码本身就是公开的，堆栈里的文件路径不是秘密，真正的风险是日志消息里夹带的运行时数据，这一点靠现有脱敏、每日上限和试跑后的抽检来控制。

## What Changes

- 分诊的默认目标仓库从 `CurryXuXiaoGang/curry-issue` 改成 `CurryXuXiaoGang/mysecretary`。目标仓库仍由部署参数 `ISSUE_REPO` 决定。
- 「开 Issue 前确认目标仓库是私有的」改成「默认仍然只写私有仓库；目标是公开仓库时，必须由部署参数 `ALLOW_PUBLIC_ISSUE_REPO=true` 显式确认才写入」。默认值是不确认，所以别人 fork 后误配成公开仓库仍会被拦住；无法确认可见性时，开关打开也照样拒绝。
- 换一个只授权 `mysecretary` 的 Issues 读写的细粒度 PAT，替换 Secrets Manager 里的那份。
- 在 `mysecretary` 里补齐约定标签：`auto-triage`、`project:mysecretary`、`cat:bug`、`cat:config`、`cat:ignore`。
- 切换时先停分诊、清空 `mysecretary-triage` 表里的旧记录、再启用。旧记录存的是 `curry-issue` 的 Issue 编号，不清的话旧错误复发会把评论追加到 `mysecretary` 里同编号的 PR 上。
- 同步文档：`deploy/README.md`、`docs/aws-deployment.md`、`docs/configuration.md`、`docs/architecture.md`、根 `README.md`，以及主规格 `ops/error-triage` 开头 Purpose 里的"私有收件箱仓库"。

**不做什么：**

- 不做自动修复 agent 本身：怎么读 Issue、改代码、响应 PR 评论、不被评论里的提示词注入，都由 agent 那边负责。本次只保证 Issue 的格式稳定、可被程序识别（`auto-triage` 标签、正文第一行的机器标记、作者是你的账号）。
- 不收缩 Issue 正文：仍是脱敏后的错误消息加堆栈。要不要加更严的脱敏，等试跑一周后抽检再定。
- 不恢复 `curry-issue`，也不迁移它里面的旧 Issue：仓库已被你删除，里面只有演练数据。
- 不去掉 `project:<名>` 标签和 `[<名>]` 标题前缀这套约定，只是现在 `mysecretary` 的 Issue 都带同一个项目名。
- 不在部署时检查目标仓库的可见性：配错了会在第一次开 Issue 时被拒绝并发告警邮件，行为和现在一致。
- 不改脱敏、指纹、限流、通知、停止开关的行为。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ops/error-triage`: 把「只往私有仓库写 Issue」改成「默认只写私有仓库，公开仓库需显式确认」，并改名为对应的标题。其余要求不变。

## Impact

- 修改文件：`deploy/lambda/error-triage/github.mjs`（可见性确认）、`deploy/lambda/error-triage/index.mjs`（读取开关）及对应测试、`deploy/cfn/ops.yaml`（新增参数和环境变量，`IssueRepo` 默认值）、`deploy/ops.sh`、`deploy/lib/common.sh`、`deploy/deploy.example.env`、`deploy/tests/test_ops.sh`、`deploy/teardown.sh` 的提示文字、`deploy/README.md`、`docs/` 下的三份文档和根 `README.md`。
- 部署影响：只涉及运维栈 `mysecretary-ops` 和 Lambda 代码，不触发后端自动部署。切换需要你在本机用管理员凭证运行 `deploy/deploy.sh ops` 两次（先停、后启）。
- 需要你手工做的事：创建新的细粒度 PAT；在本机 `deploy.local.env` 里加 `ALLOW_PUBLIC_ISSUE_REPO=true`；新令牌生效后，在 GitHub 上撤销旧令牌（它授权的 `curry-issue` 已被删除，留着没有用）。
- 风险：Issue 公开，脱敏漏网会公开泄露（缓解：保留现有脱敏、每日新 Issue 上限、开关默认关、试跑一周后抽检）；日志里攻击者可控的文字会以你的名义公开出现（缓解：正文在代码围栏里，不触发 @ 通知、不渲染链接；agent 只信作者是你账号且带 `auto-triage` 标签的 Issue）。
