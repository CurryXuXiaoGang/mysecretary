## 1. 实现

- [x] 1.1 `lib/common.sh`：加 `SITE_STACK`、读自己的值和共用值的两个函数；一次性任务改用它们。验证：新增测试用真的 jmespath 覆盖新栈不存在、没有输出、有输出、拒绝访问、两处都没有。
- [x] 1.2 `cfn/app.yaml`、`ops.yaml`、`db-admin.yaml` 用参数代替 `ImportValue`；`release.sh`、`ops.sh`、`db-split.sh` 传参。验证：测试检查模板里没有 `ImportValue`、每个无默认值的参数脚本都传了；`aws cloudformation validate-template` 或 cfn-lint。
- [x] 1.3 `status.sh` 显示新栈；`infra.sh` 在新栈存在时拒绝。验证：部署测试。
- [x] 1.4 `teardown.sh`、`lib/common.sh` 收窄删除范围。验证：部署测试里没有 `delete-stack mysecretary-base`、`modify-db-instance`、`s3 rm`、删 `mysecretary/db`。
- [x] 1.5 CI 角色模板和 `ci/README.md` 加 `mysecretary-site`；`deploy/README.md` 同步；CI 装 jmespath。验证：测试读策略模板。
- [x] 1.6 全量部署测试、shellcheck、与 PR 130 试合并。验证：命令退出码 0；冲突点写进 PR。

## 2. 合并前后（不在本 PR 里做）

- [ ] 2.1 管理员让 CI 角色的新权限生效。验证：`aws iam get-role-policy` 里有 `mysecretary-site`。
- [ ] 2.2 管理员按方案「步 1 预先同意的范围」生成应用栈变更集。验证：没有 IAM 改动和意外改动。
- [ ] 2.3 合并后手动跑 `deploy.sh ops`。验证：`list-imports` 查不到秘书栈引用。
