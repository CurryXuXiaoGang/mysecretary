## 1. 共用资源保护

- [x] 1.1 先写测试（`deploy/tests/test_teardown.sh`、`test_infra.sh`）：别站栈存在、查询失败、密钥不强删、等待期、失败基础栈。验证：改脚本前新测试失败。
- [x] 1.2 改 `deploy/lib/common.sh`、`deploy/teardown.sh`。验证：`deploy/tests/run.sh` 全部通过，shellcheck 无新告警。
- [x] 1.3 更新 `deploy/README.md` 的销毁说明。验证：与脚本行为逐条对照。
