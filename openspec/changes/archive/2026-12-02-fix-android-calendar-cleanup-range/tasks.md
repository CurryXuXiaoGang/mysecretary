## 1. 实现

- [x] 1.1 `MainActivity.kt` 申请权限前记住 `rangeStart`、`rangeEnd`，授权通过后用它们同步，并清掉待处理状态；验证：改动前后的差异只有范围的传递
  - 实际：`MainActivity.kt` 新增 `pendingCalendarRangeStart/End` 两个字段，申请权限前和事件一起存下，授权通过后传给 `doSyncEvents`，原来的 `0L, Long.MAX_VALUE` 去掉了；差异只有这几行范围的传递。
- [x] 1.2 编译验证：`flutter build apk --debug` 通过
  - 实际：`flutter build apk --debug` 编译通过（生成 `app-debug.apk`）。

## 2. 验证和收尾

- [x] 2.1 `flutter test` 全量通过，`openspec validate fix-android-calendar-cleanup-range --strict` 通过
  - 实际：`flutter test` 73 个全过（本次没有改 Dart 代码）；`openspec validate fix-android-calendar-cleanup-range --strict` 通过。
- [x] 2.2 归档（同步进 `calendar/sync`）；验证：`openspec validate --specs` 通过
  - 实际：已把修改后的「Android 日历写入机制」同步进主规格 `calendar/sync`（要求数不变，新增 2 个场景），`openspec validate --specs` 全过。
- [x] 2.3 记录：没有真机验证首次授权流程；需要重新打包安装；建议装上新包后撤销日历权限试一次
  - 实际：没有在真机上走过「首次授权」流程（没有 Kotlin 测试，也没有设备自动化）；需要重新打包安装才生效。建议装上新包后撤销日历权限，再触发一次同步并授权，确认窗口外的旧事件还在。
