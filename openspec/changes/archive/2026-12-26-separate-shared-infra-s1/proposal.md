## Why

秘书的基础栈 `mysecretary-base` 里混着别的站也在用的资源（数据库、负载均衡、集群、发信、告警）和秘书自己的资源。主人 2026-12-26 决定「全部分干净」：共用资源归 curryxu 仓库管，秘书自己的搬到新栈 `mysecretary-site`。完整方案见 curryxu 仓库 `openspec/changes/refactor-shared-infra-ownership`。

本变更是搬家前必须先上线的一步（S1）：让秘书的模板和脚本在搬之前、搬之后都能用。现在应用层和运维层用 `ImportValue` 引用基础栈的导出，导出被引用时删不掉，也就搬不走。

## What Changes

- 应用栈、运维栈、拆库任务栈不再用 `ImportValue`，改成栈参数，由脚本读出值后传入。
- 秘书自己的 4 个值（镜像仓库、目标组、任务安全组、应用库密钥）先读 `mysecretary-site`，读不到再读 `mysecretary-base`；共用值读 `mysecretary-base`。
- `mysecretary-site` 存在时，基础设施脚本拒绝更新基础栈。
- 销毁脚本和公共脚本不再删 `mysecretary/db`、不关数据库删除保护、不清访问日志桶、不删基础栈；创建失败的基础栈不再自动删掉重建。
- **BREAKING**：`teardown.sh` 不再拆基础栈，也不再做数据库最终快照。整套关停时共用资源归 curryxu 仓库处理。
- 状态命令同时显示新栈。
- CI 部署角色能读 `mysecretary-site`（合并前由管理员先生效）。

不做什么：不新建 `mysecretary-site` 的模板（那是下一步 S2）；不碰线上任何资源；不改资源的物理名字。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `deploy/deploy-scripts`：销毁脚本的范围缩小；基础栈创建失败不再自动清理；新增「秘书自己的值从新旧两个栈读」和「新栈存在时不更新基础栈」。

## Impact

- `deploy/cfn/{app,ops,db-admin}.yaml`、`deploy/lib/common.sh`、`deploy/{release,ops,db-split,status,infra,teardown}.sh`、`deploy/ci/`、`deploy/README.md`、部署测试。
- 合并会触发自动发版（`app.yaml` 改了）。合并前要过方案「步 1 预先同意的范围」第 5、6 条；`ops.yaml` 不自动部署，合并后手动跑 `deploy.sh ops`。
- `openspec/prd.md`、`design.md` 不变。`openspec/arch.md` 的归属描述在 S2 一起改。
- 与未合并的 PR 130 改到同几个文件，后合的一方变基时解决。
