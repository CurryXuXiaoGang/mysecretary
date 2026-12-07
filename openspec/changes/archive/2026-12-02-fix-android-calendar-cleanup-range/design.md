## Context

`MainActivity.kt` 的 `syncEvents` 方法收到 Dart 传来的事件列表和 `rangeStart`、`rangeEnd`（毫秒时间戳）。已有日历权限时，直接 `doSyncEvents(events, rangeStart, rangeEnd)`。没有权限时，把 `result` 和 `events` 存进 `pendingCalendarResult`、`pendingCalendarEvents`，申请权限，在 `onRequestPermissionsResult` 里授权通过后调用 `doSyncEvents(events, 0L, Long.MAX_VALUE)`——范围丢了。

## Goals / Non-Goals

**Goals**
- 授权后继续的同步和直接同步用同一个时间范围。

**Non-Goals**
- 不改 Dart 代码、同步窗口、事件格式。
- 不加 Kotlin 测试基础设施。

## Decisions

### D1：把范围和事件一起存成待处理状态
新增 `pendingCalendarRangeStart`、`pendingCalendarRangeEnd` 两个字段，和 `pendingCalendarEvents` 在同一个地方写入、同一个地方读取并清掉。放弃的方案：授权后让 Dart 重新发起一次同步——要改 Dart 和通道协议，改动更大，而且 Dart 那边的 `await` 已经在等这次调用的结果。

### D2：不新增测试，改用编译验证
项目里没有 Kotlin 测试（也没有仪器测试），为一个两行的改动搭一套不划算。验证方式：`flutter build apk --debug` 能编译通过，加上改动前后差异只有范围的传递。真机上「撤销日历权限 → 打开 App 触发同步 → 授权」的流程我没有走过，会在最终说明里写清楚，建议你装上新包后顺手试一次。

## Risks / Trade-offs

- 没有自动化测试，回归只能靠人工。改动很小，逻辑直白。
- 之前因为这个路径被删掉的窗口外旧事件不会自动恢复（它们本来就已经过去了）。
