## Context

现状见归档变更 `split-login-service` 的 D7、D8、D9。2026-12-26 核对线上：三个常驻服务都不读 `mysecretary/db` 和 `mysecretary/jwt`；只有 `mysecretary-db-admin` 任务定义读主账号密钥；`mysecretary-base-JwtSecretArn` 没有任何栈引用。秘书服务和流水线迁移都用 `mysecretary_app`（表的属主）。

## Goals / Non-Goals

**Goals：** 给共用资源上锁；完成任务 7.5；每一步线上操作都能单独确认。

**Non-Goals：** 任务 7.6；其他两个仓库；`restart.sh` 误报。

## Decisions

### D1 删列放在普通迁移里
`2026-12-28-drop-login-legacy.sql`，全部 `IF EXISTS`，一个事务。流水线用 `mysecretary_app` 执行，它是表的属主，不需要主账号。现在线上的代码（切换版本）不映射这些列，注销流程是先查列在不在再清，所以「先迁移、后发新镜像」的空档里不会出错。放弃手工执行：和其他迁移两套做法。

### D2 撤授权做成 `db-split.js revoke`
只有主账号能撤，只有管理任务定义拿得到主账号。三个授权都撤：`curryxu_app`、`blog_app` 是第一步为了指定库属主授的，之后没有任何东西用主账号连库。撤完脚本自己查 `pg_has_role(..., 'USAGE'/'SET')`，还为真就报错。放弃让迁移撤：应用账号没有权限。

PostgreSQL 16 里，建账号的主账号另有一条撤不掉的 `ADMIN` 授权（不继承、不能切换），所以主账号以后仍能重新授给自己。这次清掉的是「平时就带着的权限」，不是硬隔离。

### D3 「收回读密钥权限」= 删线上任务栈
`curryxu/db` 的读权限在 `mysecretary-db-admin` 的执行角色上。第一步建账号仍要这个密码，所以模板里不能去掉；做完收尾直接删整个栈，权限、角色、任务定义一起没。放弃只改模板去掉 `curryxu/db`：以后重建环境建不了 `curryxu_app`。

### D4 删掉 `move-users`
只用一次，做完了；删列后它查的列也不存在了。`step1`、`step2` 留着给重建环境用。

### D5 JWT 密钥由 CloudFormation 删
从 `base.yaml` 去掉资源和导出后跑 `deploy/infra.sh`。执行前先建变更集给主人看：应当只有 `JwtSecret` 一项 `Remove`；出现 RDS、ALB、监听器、集群的任何改动或替换就停下。CloudFormation 删密钥带恢复期，期内可以 `restore-secret`。

### D6 上锁单独一个 PR、单独部署
两件事都改 `base.yaml`。放在一个版本里部署，变更集会同时带属性变化和删除，出问题分不清；所以上锁先合并先部署，清理的 PR 叠在它上面。19 个资源照登录模块 `refactor-shared-infra-ownership`（curryxu 提交 c32cd25）标「保」的清单；`JwtSecret` 不在里面，删得掉。放弃挂栈策略：以后要搬资源时会挡住。

### D7 拆除脚本遇到终止保护提前退出
现在 `teardown.sh` 删基础栈之前已经删了应用栈、关了数据库删除保护、清空了日志桶。终止保护开着时这一步必然失败，所以要在动任何东西之前检查。脚本不自己关保护。

## 影响范围

```mermaid
flowchart LR
  subgraph API["NestJS 后端"]
    Users["users 注销清除"]:::chg
  end
  DB[("mysecretary 库")]:::chg
  Admin["deploy 建库脚本与任务栈"]:::chg
  Base["deploy 基础栈"]:::chg
  Jwt["mysecretary/jwt 密钥"]:::del
  Login["登录服务"]:::same
  Users --> DB
  Admin --> DB
  Base --> Jwt
  Login --> DB2[("curryxu 库")]:::same
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef del fill:#FECACA,stroke:#DC2626,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| users 注销清除 | 删清旧身份列的过渡代码 | 1.2 |
| mysecretary 库 | 删身份列、两张表、编号默认值 | 1.1 |
| 建库脚本与任务栈 | 加 `revoke`、删 `move-users`；线上删栈 | 2.x、4.3 |
| 基础栈、JWT 密钥 | 共用资源加保护；删 JwtSecret 和导出 | 0.x、3.x、4.x |

## Risks / Trade-offs

- 删列不可逆 → 合并前手工打一个数据库快照，并用只读查询核对秘书库里「应搬账号数」等于当时搬账号日志里的数。
- 未搬走的账号（已注销、测试账户）的同意记录随列删除 → 已注销账号的身份本来就要清，接受。
- 删列后回退到切换前镜像会起不来 → 切换后的镜像照常可回退；切换前的回退路径本来就随这次清理结束。
- 有 `Retain` 之后，基础栈首次创建失败回滚会留下同名资源，重建前要手工清理 → 只在全新环境发生，接受。
- `Retain` 只有重新部署掉才能拆整套环境 → 写进 `deploy/README.md`。
- 别的工作树用旧模板跑 `infra.sh` 会把 `JwtSecret` 建回来（或因同名在删除期而失败）→ 合并后只从最新 `main` 跑。

## Migration Plan

| 顺序 | 操作 | 凭证 | 可回退 |
|---|---|---|---|
| 1 | 合并上锁 PR（不触发发布） | GitHub 合并 | 撤回提交 |
| 2 | 基础栈变更集（只沿用现有参数值）：只许属性变化，执行 | 管理员或本机部署身份 | 撤回后再部署 |
| 3 | 开基础栈终止保护 | 同上 | 关掉开关 |
| 4 | 打数据库快照，核对应搬账号数 | 同上 | — |
| 5 | 合并清理 PR（流水线自动迁移、发布） | GitHub 合并 | 数据只能从快照找回 |
| 6 | 在合并提交上 `deploy/db-split.sh revoke` | 管理员或本机部署身份 | 主账号可重新 `GRANT` |
| 7 | 删 `mysecretary-db-admin` 栈 | 同上 | `db-split.sh` 会重建 |
| 8 | 基础栈变更集：只许删 `JwtSecret` 和它的输出，确认后执行 | 同上 | 恢复期内 `restore-secret` |

## Open Questions

无。
