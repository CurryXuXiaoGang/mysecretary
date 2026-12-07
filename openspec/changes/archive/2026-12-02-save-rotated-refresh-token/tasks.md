## 1. 先写失败的测试

- [x] 1.1 给 `ApiService.init` 加可选的 `httpClientAdapter`、`_dio` 改成 `late`，写测试：刷新成功后访问令牌和刷新令牌都被保存、下一次刷新用的是新刷新令牌、重试请求带新的访问令牌；验证：改代码前这些测试失败
  - 实际：新增 `frontend/test/api_service_refresh_test.dart`（4 个用例：两个令牌都保存并用新访问令牌重试、下一次刷新用的是新刷新令牌、响应缺少刷新令牌时不删本地旧令牌、刷新被 401 拒绝时清令牌并通知会话失效）；改代码前「两个令牌都保存」和「下一次刷新用新令牌」两个用例失败（本地刷新令牌一直是 `old-refresh`），另外两个用例本来就通过（守住不退化）。`ApiService.init` 加了可选的 `httpClientAdapter`，`_dio` 改成 `late`。

## 2. 实现

- [x] 2.1 `_refreshToken` 在响应里有非空 `refreshToken` 时一并保存；验证：新测试通过
  - 实际：`_refreshToken` 在响应里有非空 `refreshToken` 时一并写入；4 个用例全过。
- [x] 2.2 变异检查：去掉保存刷新令牌的那一行、或改成无条件写入，测试都会变红；验证：恢复后全绿
  - 实际：变异 1（去掉保存刷新令牌）2 个用例变红；变异 2（无条件写入，响应没有刷新令牌时写 null）1 个用例变红；恢复后与备份逐字一致，4 个全绿。

## 3. 验证和收尾

- [x] 3.1 `flutter test` 全量通过；`openspec validate save-rotated-refresh-token --strict` 通过
  - 实际：`flutter test` 63 个全过（原来 59 个加 4 个），`flutter analyze` 这两个文件无问题；`openspec validate save-rotated-refresh-token --strict` 通过。
- [x] 3.2 归档（同步进 `auth/session-guard`）；验证：`openspec validate --specs` 通过，主规格里该要求包含新场景
  - 实际：已把修改后的「客户端 401 单次刷新机制」同步进主规格 `auth/session-guard`，要求数不变（6 条），新增 2 个场景，`openspec validate --specs` 全过；变更已归档。
- [x] 3.3 记录：客户端需要重新打包安装才生效（本次不打包）
  - 实际：本次没有打包；已写进记忆和最终说明——旧版本用户升级到新包后，第一次刷新就能拿到有效期重新计算的令牌。
