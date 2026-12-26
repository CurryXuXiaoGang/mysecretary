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

## 阶段模板怎么用（管理员，栈名 `mysecretary-site`，标签 `Project=mysecretary`）

| 步 | 模板 | 方式 | 要传的参数（值取自现有栈输出和监听器） |
|---|---|---|---|
| 6 | `migration/site-step6.yaml` | 新建栈 | `HttpsListenerArn`、`TargetGroupArn` |
| 8 | `migration/site-step8.yaml` | 更新 | 加 `DbSecurityGroupId`、`TaskSecurityGroupId` |
| 9 导入 | `migration/site-step9-import.yaml` | 导入变更集：`Repository`、`TaskSecurityGroup`、`TargetGroup`、`AppDbSecret` | 加 `VpcId`、`AlbSecurityGroupId`、`ProjectName` |
| 9 补输出 | `migration/site-step9.yaml` | 更新 | 同上 |
| 10 | `deploy/cfn/site.yaml` | `deploy/infra.sh` | 脚本自己取 |

## Decisions

- **4 个导入的资源在最终模板里去掉 `Retain`** —— 总方案 D11：它们是秘书自己的，删秘书栈就该一起删。导入那一步必须带 `Retain`。
- **解析记录脚本管** —— 总方案 D5：`RecordSet` 不能导入。一致性比较忽略大小写和末尾的点。
- **`own_output` 保留「读不到新栈再读共用栈」** —— 删掉它 S2 在切换前就完全不能用，留着无害。
- **阶段模板整份写开** —— 和 curryxu 的共用栈阶段模板同样做法；测试逐项核对相邻两份只差这一步。总方案只把 A 的中间模板分给了 curryxu，B 的放这里。放弃的方案：让管理员现场手改最终模板——导入要求属性和线上完全一致，手改容易错。
- **`teardown.sh` 删解析记录用线上现值** —— 值对不上时删除会失败，不会误删别的。
- **`BUDGET_EMAIL` 保留为可选** —— `ses-access.sh` 用它当 SES 申请的联系邮箱。预算本身归共用栈。
