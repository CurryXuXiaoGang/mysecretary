import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_platform.dart';
import 'package:mysecretary/services/task_reminder/task_reminder_scheduler.dart';

class ScheduledReminder {
  const ScheduledReminder({
    required this.id,
    required this.title,
    required this.at,
    required this.taskId,
    required this.exact,
  });
  final int id;
  final String title;
  final DateTime at;
  final String taskId;
  final bool exact;
}

class FakeReminderPlatform implements ReminderPlatform {
  @override
  int? pendingLimit;
  bool exactAvailable = true;
  Object? failScheduleWith;
  String? launchId;
  void Function(String taskId)? onTap;
  final pending = <int, ScheduledReminder>{};
  final shown = <int>{};
  final scheduleLog = <int>[];
  final cancelCalls = <int>[];
  var cancelAllCalls = 0;
  var calls = 0;
  final channelNames = <String>[];

  @override
  Future<void> init({required void Function(String taskId) onTap}) async {
    calls++;
    this.onTap = onTap;
  }

  @override
  Future<String?> launchTaskId() async {
    calls++;
    return launchId;
  }

  @override
  Future<bool> canScheduleExact() async {
    calls++;
    return exactAvailable;
  }

  @override
  Future<List<int>> pendingIds() async {
    calls++;
    return pending.keys.toList();
  }

  @override
  Future<void> schedule({
    required int id,
    required String title,
    required DateTime at,
    required String taskId,
    required bool exact,
  }) async {
    calls++;
    if (failScheduleWith != null) throw failScheduleWith!;
    scheduleLog.add(id);
    pending[id] = ScheduledReminder(id: id, title: title, at: at, taskId: taskId, exact: exact);
  }

  @override
  Future<void> cancel(int id) async {
    calls++;
    cancelCalls.add(id);
    pending.remove(id);
  }

  @override
  Future<void> updateChannelName(String name) async => channelNames.add(name);

  @override
  Future<void> cancelAllIncludingShown() async {
    calls++;
    cancelAllCalls++;
    pending.clear();
    shown.clear();
  }

  void fire(int id) {
    if (pending.remove(id) != null) shown.add(id);
  }
}

class FakeReminderPermissions implements ReminderPermissions {
  NotificationAccess access = NotificationAccess.granted;
  NotificationAccess requestResult = NotificationAccess.granted;
  var requestCalls = 0;
  var openNotificationSettingsCalls = 0;
  var openExactAlarmSettingsCalls = 0;

  @override
  Future<NotificationAccess> notificationAccess() async => access;

  @override
  Future<NotificationAccess> requestNotification() async {
    requestCalls++;
    access = requestResult;
    return access;
  }

  @override
  Future<void> openNotificationSettings() async {
    openNotificationSettingsCalls++;
  }

  @override
  Future<void> openExactAlarmSettings() async {
    openExactAlarmSettingsCalls++;
  }
}

TaskReminderScheduler makeScheduler(
  FakeReminderPlatform platform, {
  FakeReminderPermissions? permissions,
  DateTime? now,
  bool supported = true,
}) =>
    TaskReminderScheduler(
      platform: platform,
      permissions: permissions ?? FakeReminderPermissions(),
      supported: supported,
      now: () => now ?? DateTime(2026, 12, 16, 14),
    );
