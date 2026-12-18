## Why

`add-task-completion-checkbox` 上线后做的验证和评审留下三处小问题，都不影响数据，但用起来不顺：

1. **详情页勾完之后一小会儿点不动。** 设计里写的是「成功后在后台取回并重排通知」，实现却是 `await` 等它做完，详情页的「正在处理」标记要等到通知重排结束才放开。网络慢时，用户刚勾上想马上取消，这次点击被悄悄忽略，没有任何提示。
2. **日历卡片勾选圈的读屏标签不随状态变。** 已完成的任务读屏仍然是「标记『开会』为已完成」，和「已勾选」的状态自相矛盾。
3. **`openspec/config.yaml` 的项目背景少了一句。** 第 8 行说通知只在聊天页打开、AI 回复结束、日历页初始化时重排，现在勾选完成状态之后也会重排。

## What Changes

- 勾选成功后，通知重排在后台进行，`setTaskCompleted` 不再等它；用户可以在重排还没结束时再次点击同一个勾选框。服务端请求还在进行时的重复点击仍然被忽略，这一点不变。
- 卡片勾选圈的读屏标签随状态变化：未完成读「标记『标题』为已完成」，已完成读「『标题』已完成，点击取消」。
- `openspec/config.yaml` 第 8 行补上「用户勾选日级任务完成状态后也会重新安排通知，但不重写系统日历」。

不做的事：

- 不改通知调度的规则本身，也不改重排的触发时机和内容。
- 不给被忽略的重复点击加提示，也不改单任务在途保护的逻辑。
- 不改详情页勾选行的读屏语义：它本身有可见文字「标记为已完成」「已完成」，读屏读的就是这些。
- 不碰「日历页汇总把已取消任务算进总数」等已有行为。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `task/hierarchy`: 新增两条要求——「勾选后的通知重排不阻塞再次点击」和「勾选圈的读屏标签随状态变化」。已有要求不改。

## Impact

- 前端：`frontend/lib/providers/calendar_provider.dart`（`setTaskCompleted` 末尾不再等待重排）、`frontend/lib/pages/calendar/calendar_page.dart`（读屏标签）；对应测试 `calendar_task_completion_test.dart`、`task_detail_completion_test.dart`、`calendar_card_completion_test.dart`。
- 文档：`openspec/config.yaml` 第 8 行。
- 后端、数据库、接口都不动。合并后会触发一次 Android 发布，用户需要装新包才生效。
