## 1. 切换前：停分诊并清表（用现在的代码，改代码之前做）

- [x] 1.1 （已完成：订阅过滤器 0 个，`status.sh` 显示分诊已停止。）在还没改任何代码的工作区里运行 `TRIAGE_ENABLED=false deploy/deploy.sh ops`，让订阅过滤器被删除、分诊停止。验证：`aws logs describe-subscription-filters --log-group-name /ecs/mysecretary --query 'subscriptionFilters[].filterName'` 为空；`deploy/status.sh` 显示分诊未运行。
- [x] 1.2 （已完成：你确认后删除了 5 条记录，`Count` 为 0。）**清生产数据，动手前再和你确认一次：** 等 5 分钟（已排队的异步事件在重试窗口内处理完），然后删除 `mysecretary-triage` 表里的全部记录（先 `aws dynamodb scan --projection-expression pk` 取出主键，再逐条 `delete-item`）。验证：`aws dynamodb scan --table-name mysecretary-triage --select COUNT` 返回 `Count` 为 0。

## 2. Lambda：可见性确认支持显式放行公开仓库

- [x] 2.1 （已完成：先跑出 3 个按预期失败的新用例。）先改 `deploy/lambda/error-triage/github.test.mjs`：把现在断言"不是私有"的用例改成覆盖四种组合——私有（不管开关）能开 Issue 和追加评论；公开且未放行时两者都拒绝且没有任何写请求；公开且已放行时能开 Issue 和追加评论；查不到可见性（`GET /repos/{repo}` 返回 404，或响应里没有 `private` 字段）时，即使已放行也拒绝。再补一条：同一个实例里可见性只查一次。验证：改完先跑一遍，新用例按预期失败；对应规格场景「目标仓库被误配成公开仓库」「显式确认后写入公开仓库」「无法确认可见性时一律拒绝」「私有仓库不受确认开关影响」逐条有用例。
- [x] 2.2 （已完成：`github.test.mjs` 15/15 通过。）改 `deploy/lambda/error-triage/github.mjs`：`createGithub` 接收 `allowPublic`（默认 `false`）；可见性确认改成 `private === true` 放行，`private === false` 且 `allowPublic` 为真放行，其他一律抛错，错误信息区分"公开仓库未放行"和"无法确认"；顶部注释同步。验证：2.1 的用例全部通过。
- [x] 2.3 （已完成：Lambda 全部 93 个用例通过，`test_ops_lambda.sh` 通过。）改 `deploy/lambda/error-triage/index.mjs`：读环境变量 `ALLOW_PUBLIC_ISSUE_REPO`，只有恰好是 `true` 才算放行，缺失或其他值都是不放行，传给 `createGithub`。在 `index.test.mjs` 补用例：不设、设 `false`、设 `true` 三种情况下传进去的值分别是 `false`、`false`、`true`。验证：`deploy/tests/test_ops_lambda.sh` 通过。

## 3. 运维栈和部署脚本

- [x] 3.1 （已完成：`validate-template` 通过，无 `Resource: '*'` 和预留并发。）改 `deploy/cfn/ops.yaml`：新增参数 `AllowPublicIssueRepo`（只允许 `true`/`false`，默认 `false`）和 Lambda 环境变量 `ALLOW_PUBLIC_ISSUE_REPO`；`IssueRepo` 默认值改成 `CurryXuXiaoGang/mysecretary`；第 2、15、140、145、179 行的描述和告警说明去掉"私有收件箱仓库""必须是私有仓库"的措辞，告警说明里的原因改成"目标仓库是公开仓库但没有显式放行"。验证：`aws cloudformation validate-template --template-body file://deploy/cfn/ops.yaml` 通过；`grep -n "私有" deploy/cfn/ops.yaml` 只剩与新逻辑一致的表述。
- [x] 3.2 （已完成：`shellcheck` 通过。）改 `deploy/lib/common.sh`：`ISSUE_REPO` 默认值改成 `CurryXuXiaoGang/mysecretary`，新增 `ALLOW_PUBLIC_ISSUE_REPO`（默认 `false`）；`deploy/deploy.example.env` 同步改并写明含义。验证：`shellcheck` 通过。
- [x] 3.3 （已完成：先跑出 3 个按预期失败的断言，改完后 `test_ops.sh` 16/16、`test_teardown.sh` 8/8 通过。）改 `deploy/ops.sh`：和 `TRIAGE_ENABLED` 一样，开关不是 `true`/`false` 就在调用任何 AWS 命令之前退出；把 `AllowPublicIssueRepo=${ALLOW_PUBLIC_ISSUE_REPO}` 传进栈参数；第 15、141、162 行的"收件箱仓库"改成"Issue 仓库"。同步 `deploy/teardown.sh` 第 73 行的措辞。验证：`deploy/tests/test_ops.sh` 里第 93 行的断言改成 `IssueRepo=CurryXuXiaoGang/mysecretary`，并新增断言：默认传 `AllowPublicIssueRepo=false`、设为 `true` 时传 `true`、设为别的值时退出码非零且没有任何写调用；`deploy/tests/test_teardown.sh` 通过；`shellcheck --severity=warning` 通过。
- [x] 3.4 （已完成：`deploy/tests/run.sh` 全部通过。）跑完整的部署脚本测试。验证：`deploy/tests/run.sh` 全部通过。

## 4. 文档和主规格

- [x] 4.1 （已完成：剩余命中为 0，文档默认值与 `common.sh` 一致。）把所有写着"私有仓库""私有收件箱仓库""必须是私有仓库""curry-issue"的文档改成新现状：`docs/architecture.md`（含 mermaid 图里的节点和"因为本仓库是公开的"那句）、`docs/aws-deployment.md`、`docs/configuration.md`（`ISSUE_REPO` 默认值和说明、新增 `ALLOW_PUBLIC_ISSUE_REPO` 一行、令牌说明）、`deploy/README.md`（建仓库和令牌步骤改成"令牌只授权本仓库的 Issues"、新增放行开关的说明、告警说明、验证步骤里的仓库名、第 166 行"私有仓库是第二道防线"改成"现在没有这道防线，更要定期抽检"、第 177 行销毁说明）、根 `README.md` 第 109 行。验证：`grep -rn "curry-issue\|私有收件箱\|私有仓库里" docs deploy/README.md README.md deploy/cfn deploy/ops.sh deploy/teardown.sh` 应没有命中（`curry-issue` 已被删除，文档里不该再出现）；`docs/configuration.md` 里的默认值和 `deploy/lib/common.sh` 一致。
- [x] 4.2 （已完成：无命中，change 校验通过。）改主规格 `openspec/specs/ops/error-triage/spec.md` 开头的 Purpose：把"写进专门的私有收件箱仓库"改成"写进配置的 Issue 仓库（默认是本仓库）"。验证：`grep -n "私有收件箱" openspec/specs/ops/error-triage/spec.md` 无命中；`openspec validate triage-issues-in-own-repo` 通过。

## 5. 需要你参与

- [x] 5.1 （已完成：令牌文件权限 600、被 git 忽略、`/rate_limit` 返回 200，与云上当前那版不同。）**需要你做：** 在 GitHub 的 Settings → Developer settings → Fine-grained personal access tokens 新建令牌：Repository access 只选 `mysecretary`；权限只给 Issues 的 Read and write；设一个你记得住的过期日期。写进 `deploy/github-issue-token.local`（只放令牌一行，直接覆盖旧内容：旧令牌授权的 `curry-issue` 已被删除，不需要保留）。验证：文件存在且 `git check-ignore deploy/github-issue-token.local` 有输出；用该令牌 `GET /rate_limit` 返回 200（令牌有效）；令牌创建页上 Repository access 只选了 `mysecretary`、权限只有 Issues 读写（API 反查不出范围，由你确认）。不要用 POST 去试写权限，写权限由任务 6.2 的端到端验证来确认。
- [x] 5.2 （已完成：`deploy.local.env` 第 15 行已是 `ALLOW_PUBLIC_ISSUE_REPO=true`，按 bash 加载后取值为 `true`。）**需要你做：** 在 `deploy/deploy.local.env` 里加一行 `ALLOW_PUBLIC_ISSUE_REPO=true`。验证：`grep -n ALLOW_PUBLIC_ISSUE_REPO deploy/deploy.local.env` 有命中。
- [x] 5.3 （已完成：你确认后建了 5 个标签，`gh label list` 核对无误。）在 `mysecretary` 里建标签 `auto-triage`、`project:mysecretary`、`cat:bug`、`cat:config`、`cat:ignore`（用 `gh label create`，执行前先和你确认）。验证：`gh label list -R CurryXuXiaoGang/mysecretary` 含这五个。

## 6. 部署和端到端验证

- [x] 6.1 （已完成：PR #14 合并后部署，栈 `UPDATE_COMPLETE`，Lambda 环境变量正确，订阅过滤器已重建，表仍是 0 条，云上令牌与本地文件一致。）PR 合并后在本机运行 `deploy/deploy.sh ops`（默认启用分诊）。验证：栈状态是 `UPDATE_COMPLETE`；`aws lambda get-function-configuration --function-name mysecretary-error-triage --query 'Environment.Variables'` 里 `ISSUE_REPO` 是 `CurryXuXiaoGang/mysecretary`、`ALLOW_PUBLIC_ISSUE_REPO` 是 `true`；订阅过滤器已重新出现；`deploy/status.sh` 显示分诊在运行；`aws dynamodb scan --table-name mysecretary-triage --select COUNT` 在这一步之前仍是 0。
- [x] 6.2 （已完成：Issue #15 约 20 秒内开出，带 `project:mysecretary`、`auto-triage`，作者是你的账号，正文第一行是机器标记，标题和正文没有假邮箱和订单号；第二条记录只把 `count` 累加到 2，没有新 Issue 和评论，`mysecretary` 里的 PR 没有被追加评论；#15 已打 `cat:ignore` 并关闭。告警邮件未逐封核对，请你看一下邮箱是否只收到 1 封。）端到端合成测试：往日志组 `/ecs/mysecretary` 的日志流 `triage-smoke` 用 `aws logs put-log-events` 写一条单行 JSON 的合成记录（`level` 为 `error`，`context` 为 `TriageSmoke`，消息里放一个假邮箱和一个 16 位假订单号；Issue 是公开的，只放假数据）。验证：几分钟内 `mysecretary` 出现新 Issue，标题以 `[mysecretary]` 开头，带 `project:mysecretary` 和 `auto-triage` 标签，正文第一行是机器标记，标题和正文里没有假邮箱和订单号原文；告警邮箱收到一封只含标题和链接的通知；再写一条订单号不同、其余相同的记录，没有新 Issue，表里该指纹的 `count` 为 2；`gh pr list -R CurryXuXiaoGang/mysecretary --state all` 里没有 PR 多出评论。验证完给这个 Issue 打 `cat:ignore` 并关闭。

> 提醒（不计入进度，不阻塞实施）：试跑满一周后，抽检 `mysecretary` 里的自动 Issue——脱敏有没有漏网（公开仓库，漏了就是公开泄露，要轮换相关密钥）、每天的数量、有没有该合并没合并的重复；在 GitHub 上撤销旧令牌（授权的仓库已被删除）；再决定要不要给公开仓库加更严的脱敏。
