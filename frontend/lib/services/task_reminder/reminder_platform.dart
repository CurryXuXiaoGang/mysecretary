abstract class ReminderPlatform {
  // 系统同时保留的待发通知条数上限；null 表示没有上限
  int? get pendingLimit;
  Future<void> init({required void Function(String payload) onTap});
  Future<String?> launchPayload();
  Future<bool> canScheduleExact();
  /// 还没响的通知：编号 → payload
  Future<Map<int, String>> pendingPayloads();
  Future<void> schedule({
    required int id,
    required String title,
    required DateTime at,
    required String taskId,
    required bool exact,
  });
  /// 每天这个时间响，[weekly] 时是每周这一天的这个时间。系统只取 [first] 的几点几分和星期几，所以 first 要给最近一次该响的时刻，
  /// 不能用来推迟到以后某天才开始。[timezone] 是手机所在的时区名
  Future<void> repeat({
    required int id,
    required String title,
    required String body,
    required String payload,
    required DateTime first,
    required bool weekly,
    required String timezone,
    required bool exact,
  });
  Future<void> cancel(int id);
  Future<void> cancelAllIncludingShown();
  Future<void> updateChannelNames({required String tasks, required String plugins});
}
