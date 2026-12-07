## MODIFIED Requirements

### Requirement: Android 日历写入机制

在 Android 上，客户端 SHALL 通过 CalendarContract ContentProvider 操作系统日历；若未持有 `READ_CALENDAR` 和 `WRITE_CALENDAR` 权限，SHALL 在首次同步时动态申请；删除旧事件时 SHALL 按 `DESCRIPTION LIKE '%[mysecretary:%'` 且 `DTSTART` 在窗口范围内的条件精确匹配，仅删除本 App 写入的记录。授权通过后继续执行的同步 MUST 使用与申请权限之前同一次同步的时间窗口，SHALL NOT 清理窗口之外的事件。

#### Scenario: Android 权限申请后继续同步

- **WHEN** Android 用户首次触发同步，系统弹出权限请求并用户授权
- **THEN** 授权完成后 SHALL 自动继续执行挂起的同步操作，将事件写入系统日历

#### Scenario: 授权后继续的同步只清理窗口内的旧事件

- **WHEN** 日历里有本 App 写入的、日期在同步窗口之外的旧事件，用户首次同步时授权了日历权限
- **THEN** 授权后继续的同步 SHALL 只删除窗口内的旧事件，窗口之外的事件 SHALL 保持不变

#### Scenario: 权限被拒绝

- **WHEN** 用户在权限弹窗里拒绝了日历权限
- **THEN** 同步 SHALL 以 `PERMISSION_DENIED` 失败，不删除也不写入任何事件
