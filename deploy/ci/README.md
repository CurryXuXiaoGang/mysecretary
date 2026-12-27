# CI 部署角色的权限说明

GitHub Actions 通过 OIDC 扮演一个 AWS 角色（`mysecretary-github-deploy`）来发布后端，它没有长期访问密钥。需求见 `openspec/specs/deploy/ci-credentials`，设计见 `openspec/changes/add-ci-cd-pipeline/design.md` 决策 12。

- `github-deploy-policy.template.json`：角色的权限策略模板。
- `github-deploy-trust.template.json`：角色的信任策略模板，只接受本仓库 `production` Environment 的任务。`sub` 条件里带账号和仓库的数字 ID（`CurryXuXiaoGang@363370841/mysecretary@1487132900`），因为这个仓库用的是 GitHub 的不可变主体声明；按名字写会被 AWS 拒绝。换仓库或转让时用 `gh api repos/<仓库>/actions/oidc/customization/sub` 查看实际的前缀。
- 模板里的 `__ACCOUNT_ID__` 和 `__REGION__` 在创建角色时替换。账号 ID 不写进仓库：`sed -e "s/__ACCOUNT_ID__/<账号ID>/g" -e "s/__REGION__/ap-southeast-1/g" <模板>`。

## 权限从哪来

这些权限不是估出来的：核对依据是 2026-12-02 一次真实发版时你的账号在 CloudTrail 里的 API 调用记录（含 CloudFormation 代你发出的调用），再加上脚本里的命令。**查 CloudTrail 要同时看 `ap-southeast-1` 和 `us-east-1`**：IAM 是全局服务，它的事件只记录在 `us-east-1`；第一次只查了 `ap-southeast-1`，漏掉了 4 个只读 IAM 调用，第一次真实发布因此被拒绝。

**CloudTrail 只记录实际发出的 API 调用，看不到某个操作顺带校验的隐含权限**（比如注册任务定义时给它打标签需要 `ecs:TagResource`；管理员当时自然通过，也不留痕迹）。第二次真实发布就是因此被拒绝的。所以还要查 CloudFormation 资源类型注册表里各资源处理器**声明**的权限：`aws cloudformation describe-type --type RESOURCE --type-name AWS::ECS::TaskDefinition --query Schema --output text`，看 `handlers.create/update/read/delete.permissions`。以后 `deploy/cfn/app.yaml` 里增加会被更新的资源类型，要同样核对一遍。

| 语句 | 动作 | 来源 |
|---|---|---|
| `EcrLogin`、`EcrPushBackendImage` | 登录 ECR、查标签是否已存在、推送镜像 | `release.sh` 的 `ecr get-login-password`、`ecr describe-images`、`docker push` |
| `CfnUpdateAppStack`、`CfnReadStacks`、`CfnReadTemplateSummary` | 对应用栈建变更集并执行；读应用栈、共用栈、秘书自己的栈（`mysecretary-site`）的状态和输出 | `release.sh` 的 `cloudformation deploy`、`describe-stacks`；CloudTrail 里的 `GetTemplateSummary` |
| `EcsTaskDefinitionsAndReads` | 注册和注销任务定义、读集群和部署状态 | CloudFormation 更新任务定义时代发的调用（CloudTrail） |
| `EcsUpdateBackendService` | 更新并读取后端服务 | CloudFormation 更新服务；`ecs wait services-stable`、`describe-services` |
| `EcsRunOneOffTask`、`EcsDescribeTasks` | 在 `mysecretary` 集群里运行一次性任务并等它结束 | `common.sh` 的 `run_oneoff_task`（`admin-run-sql.sh` 用它执行迁移） |
| `ReadAppStackRolesForStackUpdate` | 只读应用栈的两个角色（`GetRole`、`GetRolePolicy`、`ListAttachedRolePolicies`、`ListRolePolicies`） | CloudFormation 替换任务定义时要解析执行角色的 ARN，代发的 4 个只读 IAM 调用（CloudTrail，在 `us-east-1`）。没有它，更新会在任何新任务启动之前失败并回滚 |
| `EcsTagsForStackUpdate` | 给后端服务和任务定义打标签、读标签（`TagResource`、`UntagResource`、`ListTagsForResource`），只覆盖这两类自己的资源 | CloudFormation 里 `AWS::ECS::TaskDefinition` 和 `AWS::ECS::Service` 的更新处理器声明的权限；注册任务定义时要给它打栈标签 `Project=mysecretary`。CloudTrail 看不到这类隐含权限 |
| `EcsStopServiceDeployment` | 中止后端服务自己的部署 | 同上（`AWS::ECS::Service` 更新处理器）。缺了会让回滚也失败，栈卡在 `UPDATE_ROLLBACK_FAILED` |
| `PassTaskRolesToEcsOnly` | 把应用栈的两个任务角色交给 ECS | 注册任务定义和运行任务时必需，只能传给 `ecs-tasks.amazonaws.com` |
| `ReadNetworkForStackUpdate` | 读 VPC、子网、安全组、负载均衡器目标组 | `lookup_network`；CloudTrail 里 CloudFormation 代发的只读调用 |
| `ReadOneOffTaskLogs` | 读一次性任务的日志 | `run_oneoff_task` 的 `logs get-log-events` |
| `DescribeAppConfigSecret` | 只查密钥是否存在，拿到 ARN | `release.sh` 的 `secretsmanager describe-secret` |

## 故意不给的权限

- **任何 IAM 写操作**（创建角色、改角色策略、改信任关系、挂托管策略）：一次正常发版（换镜像标签）用不到。给了就等于这个角色能给自己提权，所以不给。唯一的 IAM 权限是上表里对应用栈两个角色的 4 个只读动作，和只能把这两个角色传给 ECS 的 `PassRole`。
- **读取密钥内容**（`GetSecretValue`）：应用密钥只给运行中的容器，CI 只确认它存在。
- **删栈、改共用栈和秘书的栈**（`DeleteStack`、对 `mysecretary-base`、`mysecretary-site` 的任何变更）、**创建或删除服务**、**RDS、Route 53、SES、S3**。
- **新增或修改告警、日志组、指标过滤器**：这些资源在 `deploy/cfn/app.yaml` 里，改它们时 CloudFormation 会需要额外权限。

如果一个 PR 改了上述资源，自动部署会因 AccessDenied 失败，CloudFormation 自动回滚，线上不受影响；这时用本机的管理员凭证运行 `deploy/release.sh` 发布一次。
