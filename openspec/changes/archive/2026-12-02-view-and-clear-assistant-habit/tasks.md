## 1. 先写失败的测试

- [x] 1.1 后端 HTTP 测试（真实登录守卫）`users.habit.http.spec.ts`：查看有内容/没内容、清除后查看为空且库里为空、重复清除成功、只作用于自己、未登录 401 且不清除；验证：实现前失败
  - 实际：`users.habit.http.spec.ts` 8 个用例（真实登录守卫）；实现前 7 个失败（接口不存在），第 8 个（`GET /users/me` 不返回习惯文字）本来就通过。
- [x] 1.2 Flutter 对话框测试 `habit_dialog_test.dart`：有内容显示全文和清除按钮、空状态、清除成功后关闭并提示、清除失败时提示并保留内容、加载失败；验证：实现前失败
  - 实际：`habit_dialog_test.dart` 7 个用例（转圈、有内容、空状态、清除成功并提示、清除失败保留内容可重试、加载失败可重试、关闭不清除）；实现前整个文件失败。

## 2. 实现

- [x] 2.1 `UsersService.getPromptHabit` / `clearPromptHabit`，`UsersController` 增加 `GET` 和 `DELETE /users/me/habit`；验证：后端测试通过
  - 实际：`UsersService.getPromptHabit` / `clearPromptHabit`，控制器增加 `GET`、`DELETE /users/me/habit`；28 个 users 用例全过。
- [x] 2.2 `ApiService.getHabit` / `clearHabit`，`habit_dialog.dart`，设置页增加「助手记住的习惯」一行；验证：Flutter 测试通过，`flutter analyze` 对改动的文件没有新问题
  - 实际：`ApiService.getHabit` / `clearHabit`，`habit_dialog.dart`，设置页「助手设置」里增加「助手记住的习惯」一行；`flutter analyze` 仍是原来的 8 条旧提示，没有新增；`flutter test` 73 个全过。
- [x] 2.3 变异检查：不清除、清除所有人、不做登录校验、对话框清除失败时仍关闭、空状态仍显示清除按钮，对应用例变红；验证：恢复后全绿
  - 实际：后端 3 个变异（清除不做事、清除波及所有人、查看返回别人的）各有 1–3 个用例变红；对话框 4 个变异（清除失败也关闭、空状态也显示清除、不调用清除、失败不提示）各让 1–2 个用例变红；恢复后全绿。

## 3. 验证和发布

- [x] 3.1 后端 `vitest` 全量和前端 `flutter test` 全量通过，类型检查通过，`openspec validate view-and-clear-assistant-habit --strict` 通过
  - 实际：后端 407 个、前端 73 个用例全过，类型检查通过，`--strict` 校验通过。
- [x] 3.2 随同批后端变更一起 `deploy/release.sh` 发布；验证：滚动完成、`/health` 200、不带令牌访问两个新接口返回 401
  - 实际：已发布（用户确认后执行），镜像 `e5583a3e-dirty-130f691a`，运行 1/期望 1，滚动完成；`/health` 200。不带令牌访问 `GET`、`DELETE /api/users/me/habit` 都返回 401。
- [x] 3.3 归档（同步进 `user/profile-settings` 和 `chat/assistant-behavior`）；验证：`openspec validate --specs` 通过
  - 实际：新增要求「查看和清除助手记住的习惯」同步进 `user/profile-settings`（现在 7 条要求），修改后的「习惯记忆」同步进 `chat/assistant-behavior`，`openspec validate --specs` 全过；变更已归档。
- [x] 3.4 记录：设置页入口要重新打包客户端才可见
  - 实际：设置页入口要重新打包安装客户端才可见；后端接口已经上线，旧版客户端不受影响。
