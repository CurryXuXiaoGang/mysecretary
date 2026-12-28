import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/task.dart';
import '../services/api_service.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';
import '../services/test_mode.dart';

/// 点了还没打开的那条通知带的内容（任务编号，或者 `plugin:<插件编号>`）
final pendingTaskOpenProvider = StateProvider<String?>((ref) => null);

final taskReminderSchedulerProvider = Provider<TaskReminderScheduler>((ref) => TaskReminderScheduler.shared);

class ReminderStatusNotifier extends StateNotifier<ReminderStatus> {
  ReminderStatusNotifier(this._scheduler, {Future<List<Task>> Function()? fetchUpcoming})
      : _fetchUpcoming = fetchUpcoming ?? ApiService().getUpcomingTasks,
        super(ReminderStatus.unsupported);

  final TaskReminderScheduler _scheduler;
  final Future<List<Task>> Function() _fetchUpcoming;

  Future<void> refresh() async {
    final before = state;
    final next = await _scheduler.status();
    if (!mounted) return;
    state = next;
    if (before.active && !before.exactAvailable && next.active && next.exactAvailable) {
      await _reschedule();
    }
  }

  Future<ReminderStatus> enable() async {
    final next = await _scheduler.enable();
    if (!mounted) return next;
    state = next;
    if (next.active) await _reschedule();
    return next;
  }

  Future<void> disable() async {
    final next = await _scheduler.disable();
    if (mounted) state = next;
  }

  Future<void> _reschedule() async {
    if (TestMode.active) return;
    try {
      await _scheduler.reschedule(await _fetchUpcoming());
    } catch (e) {
      debugPrint('任务通知重排失败: $e');
    }
  }
}

final reminderStatusProvider = StateNotifierProvider<ReminderStatusNotifier, ReminderStatus>(
  (ref) => ReminderStatusNotifier(ref.watch(taskReminderSchedulerProvider)),
);
