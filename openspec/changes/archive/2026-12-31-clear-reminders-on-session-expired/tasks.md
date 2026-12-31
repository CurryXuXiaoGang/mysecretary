## 1. 实现

- [x] 1.1 改 `frontend/test/auth_logout_reminders_test.dart`：原来「`sessionExpired` 不清除通知」换成接真实调度器的测试（任务通知、每天和每周的插件提醒、已弹出的都清掉），再加一条走 `ApiService` 续期 401 / 断网的测试。验证：改实现前运行，清除相关的用例失败
- [x] 1.2 `sessionExpired()` 调 `_onSignedOut()`。验证：该测试文件通过
- [x] 1.3 更新 `docs/architecture.md` 里清除提醒的那句。验证：读改后的段落和行为一致

## 2. 整体验证

- [x] 2.1 `flutter test` 全绿、`dart analyze` 没有新问题、`openspec validate --strict` 通过
