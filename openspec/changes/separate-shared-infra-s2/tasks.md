## 1. 实现

- [x] 1.1 `cfn/site.yaml` 和 `migration/` 下 4 份阶段模板。验证：cfn-lint 通过；测试核对相邻两份只差一步、最终模板没有 `Retain`；4 个导入资源的属性和原 `base.yaml` 逐字相同。
- [x] 1.2 `infra.sh` 部署秘书的栈、维护解析记录。验证：部署测试用真 jmespath 覆盖首次创建、记录一致、记录过期、切换没做完。
- [x] 1.3 `teardown.sh`。验证：部署测试里没有删共用栈、数据库、数据库密钥的调用。
- [x] 1.4 删 `cfn/base.yaml`，清掉只为它服务的代码和测试；`app.setup.spec.ts` 不再读它。验证：`deploy/tests/run.sh`、shellcheck、后端测试与构建。
- [x] 1.5 手册、`docs/`、`README.md`、`openspec/arch.md`。验证：`git grep base.yaml` 只剩归档和本仓库外的引用说明。

## 2. 切换时段（不在本 PR 里做）

- [ ] 2.1 管理员按 design.md「阶段模板怎么用」做步 6、8、9。验证：总方案各步的「怎么验证」。
- [ ] 2.2 步 10 合并后运行 `deploy/infra.sh`。验证：变更集只有去掉 `Retain`；解析记录值前后一致。
- [ ] 2.3 归档时先归档 S1 再归档 S2。验证：`openspec validate --strict`。
