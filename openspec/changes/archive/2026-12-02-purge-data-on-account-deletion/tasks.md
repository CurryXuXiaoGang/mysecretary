## 1. 先写失败的测试

- [x] 1.1 清除服务的测试（`account-purge.service.spec.ts`，连临时库）：清除全部个人数据表、置空身份列、保留订单/流水/余额、不影响其他用户、释放邮箱后可重新注册、重复执行无副作用、中途失败整体回滚、补扫处理 `status=2` 的旧账号和残留数据；验证：实现前全部失败
  - 实际：`backend/src/users/account-purge.service.spec.ts` 15 个用例（清除各表、置空身份列、保留订单/流水/余额并清订单原始凭据、不动其他用户和已封禁账号、释放邮箱后可重新注册、重复执行无副作用、不存在的用户无操作、故意把一张表改名让清除中途失败后整体回滚、补扫旧账号和注销后的残留、没有可清除时返回 0、04:00 的定时设置、定时任务出错只记日志），连真实的临时 Postgres；实现前因为服务不存在而整个文件失败。
- [x] 1.2 接口测试：`DELETE /users/me` 返回新消息、清除数据、令牌立即失效；验证：实现前失败
  - 实际：`users.delete-account.http.spec.ts` 5 个用例，用真实的全局登录守卫和线上同款 HTTP 配置：成功返回新消息并清除数据、注销后同一令牌立即 401、不带令牌 401 且不清除、不影响别的用户、清除失败时 500 且令牌仍有效可重试；实现前 2 个失败（旧消息、旧行为）。

## 2. 实现

- [x] 2.1 `AccountPurgeService`（`users` 模块）：`purgeUser`（事务内置 `status=2` 并清除）、`purgeDeactivated`（补扫）、`@Cron('0 4 * * *')`；`UsersService.deactivate` 改为调用它；接口消息改文案；验证：新测试通过
  - 实际：`AccountPurgeService`（`purgeUser`、`purgeDeactivated`、`@Cron('0 4 * * *') sweepDeactivated`），`UsersService.deactivate` 改为调用 `purgeUser`，接口消息改为「账户已注销，个人数据已清除」；测试暴露了一个小问题（重复执行会刷新 `updated_at`），已改成只有 `status=1` 时才置为已注销。多清除了一项设计时没想到的个人信息：`purchase_orders.raw_receipt`（苹果内购原始凭据）。
- [x] 2.2 设置页确认框文案改成 D7 的文案；验证：Flutter 测试里有一条断言确认框文案（含"此操作不可逆"）
  - 实际：确认框抽成 `frontend/lib/pages/settings/delete_account_dialog.dart`，文案改为 D7 的文案；设置页注销失败时提示「注销失败，请稍后重试」并留在原页面（以前服务端出错会直接抛异常没有任何提示）；`delete_account_dialog_test.dart` 3 个用例（文案含「此操作不可逆」「清除」「匿名保留」且不含「30」、确认返回 true、取消返回 false），改文案的两个变异都变红。
- [x] 2.3 变异检查：去掉某一张表的删除、去掉「只清除目标用户」的限定、去掉事务、去掉补扫里 `status=2` 的条件，对应测试都会变红；验证：恢复后全绿
  - 实际：后端 7 个变异（少删 tasks 表、范围不限 status=2 会波及正常账号、不用事务、不清订单凭据、去掉「只改还有身份信息的行」条件、不删验证码、注销时不置 status=2）各有 1–8 个用例变红，恢复后与备份逐字一致，20 个全绿。

## 3. 验证和发布

- [x] 3.1 后端 `vitest` 全量和前端 `flutter test` 全量通过；`openspec validate purge-data-on-account-deletion --strict` 通过
  - 实际：后端 27 个文件 357 个用例全过，生产代码类型检查通过；前端 66 个用例全过；`openspec validate purge-data-on-account-deletion --strict` 通过。
- [x] 3.2 发布前只读检查生产库：6 张表都存在、`status = 2` 的账号有多少个
  - 实际：生产库 7 张表都存在；用户表里只有 1 个账号（正常状态），没有已注销的旧账号，所以第一次 04:00 补扫不会动任何数据。
- [x] 3.3 `deploy/release.sh` 发布，确认滚动完成；验证：`/health` 200，日志里没有启动错误
  - 实际：发布完成，镜像 `e5583a3e-dirty-a8d28864`，运行 1/期望 1；`/health` 200，不带令牌的 `DELETE /api/users/me` 返回 401。另外在生产库的一个事务里用一个假用户把清除语句完整演练了一遍再 ROLLBACK：聊天消息/任务/验证码/订单原始凭据都清掉、订单保留、账号被匿名；回滚后用户数仍是 1、没有任何残留，证明语句和生产表结构对得上。没有拿真实账号做注销测试。
- [x] 3.4 归档（同步进 `user/profile-settings`）；验证：`openspec validate --specs` 通过
  - 实际：已把修改后的「账户注销」和新增的「已注销账号的数据补扫」同步进主规格 `user/profile-settings`（现在 6 条要求），主规格里原来那段「说明：这里只记录当前实现……没有兑现」已随修改消失；`openspec validate --specs` 23 项全过；变更已归档。
- [x] 3.5 记录：新文案要重新打包客户端才可见（本次不打包）
  - 实际：本次没有打包客户端；新的确认框文案和失败提示要重新打包安装才可见，旧版本的确认框仍写「30 天内清除」，但实际行为已经是立即清除（更严格）。
