## Context

动机见 proposal.md。危险路径有三条：`teardown.sh`（删基础栈、强删密钥、删沙盒收件人身份、清访问日志桶、关删除保护）、`common.sh` 的 `purge_scheduled_secrets`（`infra.sh` 首次建栈前强删等待期密钥）、`common.sh` 的 `prepare_stack`（清理失败的基础栈时按名字关删除保护）。

## 流程

```mermaid
flowchart TD
  A[teardown.sh] --> B{账号里有 curryxu-com-* 或 curryxu-blog-* 栈}:::add
  B -->|有, 或查询失败| C[说明原因并退出, 什么都不删]:::add
  B -->|没有| D[输入项目名确认]
  D --> E[删运维/应用/任务/基础栈]
  E --> F[按名字删秘书自己的 5 个密钥]:::chg
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| 新增判断（绿） | `common.sh` 增加共用资源检查，`teardown.sh` 开头和 `prepare_stack` 清理基础栈前调用 | 1.2 |
| 删密钥（黄） | 列表去掉 `curryxu/db`、`blog/db` | 1.2 |

## Decisions

- **整个拒绝，而不是只跳过基础栈**：删一半（应用没了、基础栈还在）会让秘书下线却继续付大头费用，`app-config` 密钥还会被强删。放弃的方案：照删秘书的应用层、只保留基础栈。只想停秘书应用时可手工删 `mysecretary-app`。
- **在确认提示之前检查**：不让主人输完项目名才被拒。
- **按栈名前缀判断，查询失败即拒绝**。放弃的方案：加一个跳过检查的开关（误用代价太大）。
- **别站密钥在等待期时停下**：名字被占着，新建基础栈必然失败；是否彻底删除由主人决定。放弃的方案：照旧强删。
- 三个别站都下线后基础栈仍可照常删除；`curryxu/db`、`blog/db` 是基础栈的资源，由 CloudFormation 删除、保留默认恢复期。

## Risks / Trade-offs

- 旧 worktree 里的旧脚本不受保护 → 合并后提醒先更新到 main 再运行 `teardown.sh`、`infra.sh`。
- `ai-daily` 也用同一集群，但没有 CloudFormation 栈前缀可查 → 不在本次范围，汇报给主人。
