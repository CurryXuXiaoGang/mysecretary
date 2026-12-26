## 0. 上锁（单独 PR）

- [x] 0.1 `base.yaml` 19 个资源加两种 `Retain`，负载均衡开删除保护；验证：新增部署测试核对这 19 个，模板校验通过
- [x] 0.2 `infra.sh` 补开终止保护，`teardown.sh` 开着时提前退出，更新 `deploy/README.md`；验证：`deploy/tests/run.sh` 通过

## 1. 删旧身份数据

- [x] 1.1 加迁移 `backend/migrations/2026-12-28-drop-login-legacy.sql`；验证：新增迁移测试（删干净、资料不变、重跑成功、不带编号插入被拒、文件小于 5000 字节）在真实 Postgres 上通过
- [x] 1.2 删掉 `account-purge.service.ts` 的过渡代码和对应测试；验证：注销相关测试通过

## 2. 建库脚本

- [x] 2.1 `db-split.js`、`db-split.sh` 加 `revoke`，删 `move-users`；验证：`db-split.test.js` 在一次性 PostgreSQL 16 上通过（撤后主账号不继承、不能切换，可重复执行，应用账号照常读写），`deploy/tests/run.sh` 通过
- [x] 2.2 修 `db-tools.test.js` 里对已删表和列的引用；验证：该测试通过

## 3. 模板和说明

- [x] 3.1 `base.yaml` 删 `JwtSecret` 和导出，`common.sh`、`teardown.sh`、部署测试同步；验证：模板校验和 `deploy/tests/run.sh` 通过
- [x] 3.2 更新 `deploy/README.md`、`docs/database.md`、`deploy/secrets.example.yaml`；验证：搜不到把旧列、旧表、`move-users`、`mysecretary/jwt` 当现状写的地方
- [x] 3.3 全量测试、类型检查、构建和 `openspec validate --all --strict`；验证：命令全部成功

## 4. 上线（每一步先说清楚，等主人确认）

- [ ] 4.1 合并上锁 PR，部署上锁变更集，开终止保护；验证：变更集只有属性变化，终止保护为开，三站健康检查 200
- [ ] 4.2 打数据库快照，只读核对应搬账号数；验证：快照 available，数目和搬账号日志一致
- [ ] 4.3 合并清理 PR；验证：流水线迁移和发布成功，主人登录、聊天正常
- [ ] 4.4 执行 `db-split.sh revoke`，然后删 `mysecretary-db-admin` 栈；验证：日志显示三个授权已撤，栈不存在，线上聊天照常
- [ ] 4.5 基础栈变更集确认后执行；验证：只删了 `JwtSecret` 和它的输出，别的资源没变，线上照常
