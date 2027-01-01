# 日历同步的模拟器检查

    flutter build apk --debug --target-platform android-arm64 -t tool/calendar_check/main.dart
    flutter build ios --simulator --debug -t tool/calendar_check/main.dart

装到模拟器、给日历权限、启动。每一步在日志（`CHECK STEP …`，iOS 另写在应用的 `tmp/check.log`）之后停 12 秒，
这时查系统日历里带 `[mysecretary:` 的事件：first/same/changed 各 150 条且 same 的事件编号不变，fewer 149 条，
overlap 150 条且标题含「最后一次」，restore 把外面删掉的补回 150 条，empty 为 0；不带标记的事件自始至终不变。
