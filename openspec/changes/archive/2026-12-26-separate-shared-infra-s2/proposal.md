## Why

S1（`separate-shared-infra-s1`）让秘书的脚本在搬家前后都能用。本变更（S2）在切换时段里合并：秘书自己的资源有了自己的模板和脚本，共用栈的模板交给 curryxu 仓库。主人 2026-12-26 批准了总方案（curryxu 仓库 `refactor-shared-infra-ownership`）。

## What Changes

- 新模板 `deploy/cfn/site.yaml`：镜像仓库、任务安全组、目标组、应用库密钥（不带 `Retain`）、证书、监听器证书、优先级 120 的主机名规则、数据库入站规则；输出 4 个值。
- 迁移用的 4 份阶段模板（步 6、8、9 导入、9 补输出），放在本变更的 `migration/` 里，由管理员手动用。
- `infra.sh` 改为部署 `mysecretary-site` 并用脚本维护秘书域名的解析记录。
- **BREAKING**：删 `deploy/cfn/base.yaml`；`infra.sh` 不再管预算、数据库、负载均衡。
- `teardown.sh` 删运维、应用、拆库任务、秘书四个栈和解析记录；不再要求别的站先下线。
- 共用栈里还有秘书的资源时，`infra.sh` 和 `teardown.sh` 拒绝运行。

不做什么：不改共用栈（归 curryxu）；不删 ai-daily 对任务安全组的借用；不改线上（本 PR 只是代码，上线步骤在总方案里）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `deploy/deploy-scripts`：基础设施部署、销毁、数据保护的范围改成只管秘书自己的资源。
- `deploy/backend-pipeline`：不自动部署的模板从基础栈模板换成秘书的栈模板。

## Impact

- `deploy/` 的模板、脚本、测试和手册；`backend/src/app.setup.ts` 的注释和 `app.setup.spec.ts`；`README.md`、`docs/`。
- `openspec/arch.md` 更新（云端栈的归属和一条新决策）；`prd.md`、`design.md` 不变。
- 合并会改到 `backend/src/app.setup.ts`，属于自动部署路径：切换时段里 `deploy-backend` 工作流是停用的，恢复后下一次发版带上。
- 依赖 S1；归档顺序先 S1 后 S2。
