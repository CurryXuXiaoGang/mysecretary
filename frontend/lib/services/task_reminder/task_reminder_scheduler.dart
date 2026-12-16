import 'package:flutter/foundation.dart';
import '../../models/task.dart';
import 'local_notifications_platform.dart';
import 'reminder_permissions.dart';
import 'reminder_platform.dart';
import 'reminder_preference.dart';
import 'reminder_rules.dart';

class TaskReminderScheduler {
  static final TaskReminderScheduler shared = TaskReminderScheduler(
    platform: LocalNotificationsPlatform(),
    permissions: const DevicePermissions(),
  );

  TaskReminderScheduler({
    required ReminderPlatform platform,
    required ReminderPermissions permissions,
    ReminderPreference preference = const ReminderPreference(),
    DateTime Function()? now,
  })  : _platform = platform,
        _permissions = permissions,
        _preference = preference,
        _now = now ?? DateTime.now;

  final ReminderPlatform _platform;
  final ReminderPermissions _permissions;
  final ReminderPreference _preference;
  final DateTime Function() _now;

  Future<void> _tail = Future.value();
  List<Task>? _queued;

  Future<void> reschedule(List<Task> tasks) {
    _queued = tasks;
    return _serial(() async {
      final next = _queued;
      if (next == null) return;
      _queued = null;
      await _apply(next);
    });
  }

  Future<void> clearAll() {
    _queued = null;
    return _serial(_platform.cancelAllIncludingShown);
  }

  Future<void> init({required void Function(String taskId) onTap}) => _platform.init(onTap: onTap);

  Future<String?> launchTaskId() => _platform.launchTaskId();

  Future<bool> exactAvailable() => _platform.canScheduleExact();

  Future<void> openExactAlarmSettings() => _permissions.openExactAlarmSettings();

  Future<void> _serial(Future<void> Function() job) {
    return _tail = _tail.then((_) async {
      try {
        await job();
      } catch (e, s) {
        debugPrint('任务通知调度失败: $e\n$s');
      }
    });
  }

  Future<void> _cancelPending() async {
    for (final id in await _platform.pendingIds()) {
      await _platform.cancel(id);
    }
  }

  Future<void> _apply(List<Task> tasks) async {
    final enabled = await _preference.isEnabled();
    final access = await _permissions.notificationAccess();
    await _cancelPending();
    if (!enabled || access != NotificationAccess.granted) return;
    final exact = await _platform.canScheduleExact();
    for (final task in remindableTasks(tasks, _now())) {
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
