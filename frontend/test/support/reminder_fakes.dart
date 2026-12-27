import 'dart:async';
import 'package:mysecretary/models/plugin.dart';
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

/// 排好的一条插件提醒：从 first 起，每天或每周重复
class RepeatingReminder {
  const RepeatingReminder({
    required this.title,
    required this.body,
    required this.payload,
    required this.first,
    required this.weekly,
    required this.timezone,
    required this.exact,
  });
  final String title, body, payload, timezone;
  final DateTime first;
  final bool weekly, exact;
}

class FakeReminderPlatform implements ReminderPlatform {
  @override
  int? pendingLimit;
  bool exactAvailable = true;
  Object? failScheduleWith;
  String? launchId;
  void Function(String payload)? onTap;
  final pending = <int, ScheduledReminder>{};
  final repeating = <int, RepeatingReminder>{};
  final shown = <int>{};
  final scheduleLog = <int>[];
  final cancelCalls = <int>[];
  var cancelAllCalls = 0;
  var calls = 0;
  final channelNames = <String>[];
  /// 待响的最多的时候有几条（iPhone 上超过 64，系统会自己丢掉一些）
  var mostWaiting = 0;

  void _count() {
    final n = pending.length + repeating.length;
    if (n > mostWaiting) mostWaiting = n;
  }

  @override
  Future<void> init({required void Function(String payload) onTap}) async {
    calls++;
    this.onTap = onTap;
  }

  @override
  Future<String?> launchPayload() async {
    calls++;
    return launchId;
  }

  @override
  Future<bool> canScheduleExact() async {
    calls++;
    return exactAvailable;
  }

  @override
  Future<Map<int, String>> pendingPayloads() async {
    calls++;
    return {
      for (final r in pending.values) r.id: r.taskId,
      for (final MapEntry(:key, :value) in repeating.entries) key: value.payload,
    };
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
    _count();
  }

  @override
  Future<void> repeat({
    required int id,
    required String title,
    required String body,
    required String payload,
    required DateTime first,
    required bool weekly,
    required String timezone,
    required bool exact,
  }) async {
    calls++;
    if (failScheduleWith != null) throw failScheduleWith!;
    scheduleLog.add(id);
    repeating[id] = RepeatingReminder(
        title: title, body: body, payload: payload, first: first, weekly: weekly, timezone: timezone, exact: exact);
    _count();
  }

  @override
  Future<void> cancel(int id) async {
    calls++;
    cancelCalls.add(id);
    pending.remove(id);
    repeating.remove(id);
    shown.remove(id); // 两个系统都会把已经弹出的那条一起收走
  }

  @override
  Future<void> updateChannelNames({required String tasks, required String plugins}) async =>
      channelNames.addAll([tasks, plugins]);

  @override
  Future<void> cancelAllIncludingShown() async {
    calls++;
    cancelAllCalls++;
    pending.clear();
    repeating.clear();
    shown.clear();
  }

  /// 到点了：任务的只响一次，插件的响完还在待响列表里
  void fire(int id) {
    if (repeating.containsKey(id) || pending.remove(id) != null) shown.add(id);
  }
}

class FakeReminderPermissions implements ReminderPermissions {
  NotificationAccess access = NotificationAccess.granted;
  NotificationAccess requestResult = NotificationAccess.granted;
  var requestCalls = 0;
  var allowCalls = 0;
  /// 给了就停在系统弹窗上，完成了才算用户点了
  Completer<void>? popup;
  var openNotificationSettingsCalls = 0;
  var openExactAlarmSettingsCalls = 0;

  @override
  /// 给了就先停在这里，直到 [releaseAccess]（模拟还没查出来）
  Completer<void>? _gate;
  void holdAccess() => _gate = Completer<void>();
  void releaseAccess() => _gate?.complete();

  @override
  Future<NotificationAccess> notificationAccess() async {
    await _gate?.future;
    return access;
  }

  @override
  Future<NotificationAccess> requestNotification() async {
    requestCalls++;
    await popup?.future;
    access = requestResult;
    return access;
  }

  @override
  Future<void> allowNotification() async {
    allowCalls++;
    access = requestResult;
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
  String Function()? timezone,
}) =>
    TaskReminderScheduler(
      platform: platform,
      permissions: permissions ?? FakeReminderPermissions(),
      supported: supported,
      now: () => now ?? DateTime(2026, 12, 16, 14),
      timezone: () async => timezone?.call() ?? 'Asia/Shanghai',
    );

/// 装着、设了提醒的插件；默认每天 21:00 问体重
PluginSummary remindingPlugin(
  String id, {
  String name = '体重记录',
  List<String> times = const ['21:00'],
  List<int> days = const [1, 2, 3, 4, 5, 6, 7],
  String text = '今天体重多少？',
  bool installed = true,
}) =>
    PluginSummary(
      id: id,
      name: name,
      intro: '',
      icon: const PluginIcon(glyph: '重', color: '#4F6AF0'),
      needsAccount: false,
      hasDailyCard: false,
      installed: installed,
      mine: true,
      reminder: PluginReminder(times: times, days: days, text: text, schedule: '每天 21:00'),
    );
