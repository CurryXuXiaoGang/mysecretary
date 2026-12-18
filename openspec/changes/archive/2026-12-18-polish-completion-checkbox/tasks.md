## 1. 通知重排放到后台

- [x] 1.1 `CalendarNotifier.setTaskCompleted` 在服务端确认成功后不再等待 `refreshReminders()`，让它在后台执行（它本身已经吞掉所有错误）。验证：`cd frontend && flutter test test/calendar_task_completion_test.dart test/task_detail_completion_test.dart` 通过——新增「通知重排还没结束时 `setTaskCompleted` 已经返回」「详情页在通知重排还没结束时可以再次点击」两个用例，改动前它们失败（超时、第二次点击被忽略）；原有用例在等事件队列清空后断言通知重排仍然被调用一次、没有日历同步和同步确认

## 2. 勾选圈读屏标签

- [x] 2.1 `_CompletionCircle` 的读屏标签随状态变化：未完成「标记『标题』为已完成」，已完成「『标题』已完成，点击取消」。验证：`flutter test test/calendar_card_completion_test.dart` 通过——新增「读屏标签随勾选状态变化」用例，改动前已完成时标签仍是「标记…为已完成」而失败

## 3. 项目背景

- [x] 3.1 `openspec/config.yaml` 第 8 行补上勾选完成状态之后也会重排通知、但不重写系统日历。验证：`grep -n "勾选" openspec/config.yaml` 能看到这句；`python3 -c "import yaml; yaml.safe_load(open('openspec/config.yaml'))"` 能解析

## 4. 整体验证

- [x] 4.1 `cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings` 退出码为 0 且没有新增提示，`flutter test` 全部通过；`openspec validate polish-completion-checkbox --strict` 通过
