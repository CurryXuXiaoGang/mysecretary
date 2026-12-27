import 'dart:io' show Platform;
import 'package:flutter/foundation.dart';
import '../../models/task.dart';
import 'local_notifications_platform.dart';
import 'reminder_permissions.dart';
import 'reminder_platform.dart';
import 'reminder_preference.dart';
import 'reminder_rules.dart';

class ReminderStatus {
  const ReminderStatus({
    required this.supported,
    required this.enabled,
    required this.access,
    required this.exactAvailable,
  });

  final bool supported;
  final bool enabled;
  final NotificationAccess access;
  final bool exactAvailable;

  static const unsupported = ReminderStatus(
    supported: false,
    enabled: false,
    access: NotificationAccess.denied,
    exactAvailable: false,
  );

  bool get active => supported && enabled && access == NotificationAccess.granted;
}

class TaskReminderScheduler {
  static final TaskReminderScheduler shared = TaskReminderScheduler(
    platform: LocalNotificationsPlatform(),
    permissions: const DevicePermissions(),
  );

  TaskReminderScheduler({
    required ReminderPlatform platform,
    required ReminderPermissions permissions,
    ReminderPreference preference = const ReminderPreference(),
    bool? supported,
    DateTime Function()? now,
  })  : _platform = platform,
        _permissions = permissions,
        _preference = preference,
        _supported = supported ?? (Platform.isAndroid || Platform.isIOS),
        _now = now ?? DateTime.now;

  final ReminderPlatform _platform;
  final ReminderPermissions _permissions;
  final ReminderPreference _preference;
  final bool _supported;
  final DateTime Function() _now;

  Future<void> _tail = Future.value();
  List<Task>? _queued;

  Future<void> reschedule(List<Task> tasks) {
    if (!_supported) return Future.value();
    _queued = tasks;
    return _serial(() async {
      final next = _queued;
      if (next == null) return;
      _queued = null;
      await _apply(next);
    });
  }

  Future<void> clearAll() {
    if (!_supported) return Future.value();
    _queued = null;
    return _serial(_platform.cancelAllIncludingShown);
  }

  Future<void> init({required void Function(String payload) onTap}) async {
    if (_supported) await _platform.init(onTap: onTap);
  }

  Future<String?> launchPayload() async => _supported ? _platform.launchPayload() : null;

  Future<bool> exactAvailable() async => _supported && await _platform.canScheduleExact();

  Future<ReminderStatus> status() async {
    if (!_supported) return ReminderStatus.unsupported;
    return ReminderStatus(
      supported: true,
      enabled: await _preference.isEnabled(),
      access: await _permissions.notificationAccess(),
      exactAvailable: await _platform.canScheduleExact(),
    );
  }

  Future<ReminderStatus> enable() async {
    if (!_supported) return ReminderStatus.unsupported;
    var access = await _permissions.notificationAccess();
    if (access == NotificationAccess.denied) access = await _permissions.requestNotification();
    if (access == NotificationAccess.granted) await _preference.setEnabled(true);
    return status();
  }

  Future<ReminderStatus> disable() async {
    if (!_supported) return ReminderStatus.unsupported;
    await _preference.setEnabled(false);
    await _serial(_cancelTasks);
    return status();
  }

  Future<void> openNotificationSettings() => _permissions.openNotificationSettings();

  Future<void> openExactAlarmSettings() => _permissions.openExactAlarmSettings();

  Future<void> onLanguageChanged({required String tasks, required String plugins}) {
    if (!_supported) return Future.value();
    return _platform.updateChannelNames(tasks: tasks, plugins: plugins);
  }

  Future<void> _serial(Future<void> Function() job) {
    return _tail = _tail.then((_) async {
      try {
        await job();
      } catch (e, s) {
        debugPrint('任务通知调度失败: $e\n$s');
      }
    });
  }

  /// 只清任务的；插件的提醒由插件那边自己管
  Future<void> _cancelTasks() async {
    for (final MapEntry(key: id, value: payload) in (await _platform.pendingPayloads()).entries) {
      if (pluginIdOf(payload) == null) await _platform.cancel(id);
    }
  }

  Future<void> _apply(List<Task> tasks) async {
    final enabled = await _preference.isEnabled();
    final access = await _permissions.notificationAccess();
    await _cancelTasks();
    if (!enabled || access != NotificationAccess.granted) return;
    final exact = await _platform.canScheduleExact();
    var due = remindableTasks(tasks, _now());
    final limit = _platform.pendingLimit;
    if (limit != null && due.length > limit) {
      due = (due.toList()..sort((a, b) => a.startAt!.compareTo(b.startAt!))).take(limit).toList();
    }
    for (final task in due) {
      await _platform.schedule(
        id: reminderIdOf(task.id),
        title: task.title,
        at: task.startAt!,
        taskId: task.id,
        exact: exact,
      );
    }
  }
}
