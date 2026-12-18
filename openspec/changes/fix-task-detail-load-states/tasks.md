## 1. 详情页区分取回失败与任务不存在

- [x] 1.1 `task_detail_page.dart` 的取回逻辑分成三种结果：取回失败时显示失败原因和「重试」，不再显示「任务不存在」；服务端返回 `error` 时显示「任务不存在」且不崩溃、不显示「重试」；页面关闭后不再更新界面。验证：`cd frontend && flutter test test/task_detail_load_test.dart` 通过（断网、点重试、任务已被删除三个用例）；这三个用例在改代码之前都失败（前两个找不到网络提示和「重试」，第三个抛出 `type 'Null' is not a subtype of type 'String'`），改完后通过
- [x] 1.2 补一条断网勾选的测试，把已经正确的行为固定住。验证：`flutter test test/task_detail_completion_test.dart` 通过，其中包含「断网时勾选：勾选行回到点击之前，并提示网络连接失败」

## 2. 整体验证

- [x] 2.1 前端整体通过。验证：`cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test` 全部成功（227 个测试通过，analyze 没有新增提示），原有测试不回归
- [ ] 2.2 真机手动验证：断网后从日历卡片打开任务详情，看到网络提示和「重试」而不是「任务不存在」；恢复网络后点「重试」显示详情；删除某任务后点击它还在通栏里的提醒通知，看到「任务不存在」且 App 不崩溃。验证：在记录里写下每一步看到的结果
