## Context

步骤和验收见 curryxu 仓库 `refactor-shared-infra-ownership/design.md`（0a8607f）。本文只记秘书侧 S2 的决定。

```mermaid
flowchart LR
  infra[infra.sh]:::chg --> site[(mysecretary-site)]:::add
  infra --> dns[秘书域名解析记录]:::chg
  teardown[teardown.sh]:::chg --> site
  site -->|证书、主机名规则| lb[共用监听器]:::same
  site -->|入站规则| db[共用数据库安全组]:::same
  app[应用栈]:::same -->|参数| site
  base[base.yaml]:::del
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef del fill:#FECACA,stroke:#DC2626,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

| 改动点 | 改什么 | 任务 |
|---|---|---|
| `mysecretary-site` | 新模板和 4 份阶段模板 | 1.1 |
| `infra.sh`、解析记录 | 部署秘书的栈、脚本维护记录 | 1.2 |
| `teardown.sh` | 删秘书自己的全部 | 1.3 |
| `base.yaml` | 删除 | 1.4 |

## 切换时段的操作（管理员，仓库根目录，逐步做）

每一步都先列变更集、输入 `yes` 才执行；清单和预期不符时脚本删掉变更集并退出，这时停下告诉协调方。阶段模板在 `deploy/cfn/migration/`。

| 步 | 命令 | 变更清单必须恰好是 |
|---|---|---|
| 6 | `deploy/site-migrate.sh step6` | Add `Certificate`、`ListenerCertificate`、`HostRule` |
| 8 | 临时规则 → curryxu 的 U3 → `deploy/site-migrate.sh step8` → 撤临时规则 | Add `DbIngress` |
| 9 | curryxu 的 U4 → `deploy/site-migrate.sh step9-import` | Import `Repository`、`TaskSecurityGroup`、`TargetGroup`、`AppDbSecret` |
| 9 | `deploy/site-migrate.sh step9` | 没有资源变更（只加 4 个输出） |
| 10 | 合并 S2 后 `deploy/infra.sh` | 见下 |

导入时每个资源用的标识：

| 逻辑 ID | 类型 | 标识属性 | 值从哪来 |
|---|---|---|---|
| `Repository` | `AWS::ECR::Repository` | `RepositoryName` | `mysecretary-backend` |
| `TaskSecurityGroup` | `AWS::EC2::SecurityGroup` | `Id` | 本栈参数 `TaskSecurityGroupId`（步 8 记下的） |
| `TargetGroup` | `AWS::ElasticLoadBalancingV2::TargetGroup` | `TargetGroupArn` | 本栈参数 `TargetGroupArn`（步 6 记下的） |
| `AppDbSecret` | `AWS::SecretsManager::Secret` | `Id` | `describe-secret mysecretary/app-db` 的 ARN |

`step9-import` 先用只读命令核对 4 个资源的线上属性（`site-migrate.sh check` 可单独跑），有一项不一致就不导入；导入后做漂移检查（`site-migrate.sh drift` 可单独再跑）。密钥的内容不读，只核对名字和描述。

步 8 的临时规则（来源仍是任务安全组，端口写成 5432–5433 好和原规则并存）。`<数据库安全组>`、`<任务安全组>` 是共用栈输出 `DbSecurityGroupId`、`TaskSecurityGroupId` 的值：

```bash
# 加临时规则（做 U3 之前）
aws ec2 authorize-security-group-ingress --group-id <数据库安全组> \
  --ip-permissions 'IpProtocol=tcp,FromPort=5432,ToPort=5433,UserIdGroupPairs=[{GroupId=<任务安全组>}]'
# 撤临时规则（step8 执行成功、确认有 5432 规则之后）
aws ec2 revoke-security-group-ingress --group-id <数据库安全组> \
  --ip-permissions 'IpProtocol=tcp,FromPort=5432,ToPort=5433,UserIdGroupPairs=[{GroupId=<任务安全组>}]'
```

**步 10 的 `DbIngress`**：最终模板把 `DbIngress` 的来源和 `HostRule` 的目标组从参数改成引用本栈资源。登录模块用这几份模板实测（R7）：变更集把 `DbIngress` 标成 `Replacement=True`（`SourceSecurityGroupId` 只能在创建时设置），`HostRule` 标 `False`；实际执行两者都没有事件，规则编号不变。所以 `infra.sh` 遇到 `DbIngress` 标替换时自己核对现有规则：所在安全组和这次要传的一致、来源是栈里的 `TaskSecurityGroup`、tcp 5432，且恰好一条。全部一致才列给运维看、单独问一次 `yes`，再照常问一次执行的 `yes`；执行后核对规则编号没变，变了就报错。有一样不一致，或任何别的资源标成替换，停下告诉协调方。

## Decisions

- **改栈之前看变更集** —— 秘书的栈里有接流量和放行数据库的规则。任何删除、任何资源的替换（含有条件替换）都拒绝执行，只有核对通过的 `DbIngress` 例外。放弃的方案：`cloudformation deploy` 直接执行。
- **4 个导入的资源在最终模板里去掉 `Retain`** —— 总方案 D11：它们是秘书自己的，删秘书栈就该一起删。导入那一步必须带 `Retain`。
- **解析记录脚本管** —— 总方案 D5：`RecordSet` 不能导入。一致性比较忽略大小写和末尾的点。
- **`own_output` 保留「读不到新栈再读共用栈」** —— 删掉它 S2 在切换前就完全不能用，留着无害。
- **阶段模板整份写开** —— 和 curryxu 的共用栈阶段模板同样做法；测试逐项核对相邻两份只差这一步。总方案只把 A 的中间模板分给了 curryxu，B 的放这里。放弃的方案：让管理员现场手改最终模板——导入要求属性和线上完全一致，手改容易错。
- **`teardown.sh` 删解析记录用线上现值** —— 值对不上时删除会失败，不会误删别的。
- **`BUDGET_EMAIL` 保留为可选** —— `ses-access.sh` 用它当 SES 申请的联系邮箱。预算本身归共用栈。
