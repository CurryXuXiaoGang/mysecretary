import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter/foundation.dart';
import '../models/task.dart';
import '../services/api_service.dart';
import '../services/calendar_service.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';
import '../services/test_mode.dart';

class CalendarState {
  final DateTime selectedDate;
  final Map<DateTime, List<Task>> tasksByDate;
  final Map<String, int> calendarMarks;
  final bool isLoading;
  final String? error;

  const CalendarState({
    required this.selectedDate,
    this.tasksByDate = const {},
    this.calendarMarks = const {},
    this.isLoading = false,
    this.error,
  });

  List<Task> get selectedDateTasks => tasksByDate[_normalizeDate(selectedDate)] ?? [];

  CalendarState copyWith({
    DateTime? selectedDate,
    Map<DateTime, List<Task>>? tasksByDate,
    Map<String, int>? calendarMarks,
    bool? isLoading,
    String? error,
  }) =>
      CalendarState(
        selectedDate: selectedDate ?? this.selectedDate,
        tasksByDate: tasksByDate ?? this.tasksByDate,
        calendarMarks: calendarMarks ?? this.calendarMarks,
        isLoading: isLoading ?? this.isLoading,
        error: error,
      );

  static DateTime _normalizeDate(DateTime d) => DateTime(d.year, d.month, d.day);
}

class CalendarNotifier extends StateNotifier<CalendarState> {
  CalendarNotifier({
    Future<List<Task>> Function()? fetchUpcoming,
    Future<bool> Function(List<Task>)? syncCalendar,
    Future<void> Function(List<Task>)? scheduleReminders,
    Future<void> Function(String date, int taskCount, int status)? reportAck,
    Future<Task> Function(String taskId, bool completed)? setCompletion,
    Future<List<Task>> Function(String date)? fetchDayTasks,
    Future<Map<String, int>> Function(String month)? fetchMarks,
    Future<void> Function(String taskId)? deleteRequest,
  })  : _fetchUpcoming = fetchUpcoming ?? ApiService().getUpcomingTasks,
        _syncCalendar = syncCalendar ?? CalendarService().syncTasks,
        _scheduleReminders = scheduleReminders ?? TaskReminderScheduler.shared.reschedule,
        _reportAck = reportAck ?? ApiService().reportCalendarSyncAck,
        _setCompletion = setCompletion ?? ApiService().setTaskCompletion,
        _fetchDayTasks = fetchDayTasks ?? ApiService().getTasksByDate,
        _fetchMarks = fetchMarks ?? ApiService().getCalendarMarks,
        _deleteRequest = deleteRequest ?? ApiService().deleteTask,
        super(CalendarState(selectedDate: DateTime.now()));

  final Future<List<Task>> Function() _fetchUpcoming;
  final Future<bool> Function(List<Task>) _syncCalendar;
  final Future<void> Function(List<Task>) _scheduleReminders;
  final Future<void> Function(String date, int taskCount, int status) _reportAck;
  final Future<Task> Function(String taskId, bool completed) _setCompletion;
  final Future<List<Task>> Function(String date) _fetchDayTasks;
  final Future<Map<String, int>> Function(String month) _fetchMarks;
  final Future<void> Function(String taskId) _deleteRequest;
  final Set<String> _completionInFlight = {};
  final Set<String> _deleteInFlight = {};

  Future<void> init() async {
    await loadMonthMarks();
    await loadDateTasks(state.selectedDate);
    await syncTodayIfNeeded();
  }

  Future<void> selectDate(DateTime date) async {
    state = state.copyWith(selectedDate: date);
    await loadDateTasks(date);
  }

  Future<void> loadDateTasks(DateTime date) async {
    final dateStr = _dateToStr(date);
    final tasks = await _fetchDayTasks(dateStr);
    final normalized = DateTime(date.year, date.month, date.day);
    state = state.copyWith(
      tasksByDate: {...state.tasksByDate, normalized: tasks},
      isLoading: false,
    );
  }

  Future<void> loadMonthMarks({DateTime? month}) async {
    final target = month ?? state.selectedDate;
    final monthStr = '${target.year}-${target.month.toString().padLeft(2, '0')}';
    final marks = await _fetchMarks(monthStr);
    // 服务端不会返回没有任务的日子，所以先清掉这个月的旧值再合并，否则最后一条任务被删的那天圆点不会消失
    final prefix = '$monthStr-';
    final kept = {
      for (final entry in state.calendarMarks.entries)
        if (!entry.key.startsWith(prefix)) entry.key: entry.value,
    };
    state = state.copyWith(calendarMarks: {...kept, ...marks});
  }

  // 聊天回复结束后，重取选中日期的列表和这个月的圆点；失败就保留现有内容，不清空也不报错。
  // marksMonth：页面上月历正显示的月份（用户可能翻到了别的月），默认是选中日期所在的月
  Future<void> refreshSelectedDay({DateTime? marksMonth}) async {
    final date = state.selectedDate;
    try {
      final tasks = await _fetchDayTasks(_dateToStr(date));
      final normalized = DateTime(date.year, date.month, date.day);
      state = state.copyWith(tasksByDate: {...state.tasksByDate, normalized: tasks});
      await loadMonthMarks(month: marksMonth ?? date);
    } catch (e) {
      debugPrint('回复结束后刷新日历失败: $e');
    }
  }

  Future<void> syncTodayIfNeeded() async { await syncToday(); }

  // 同步今天起 30 天内的所有任务到系统日历，返回同步条数（-1=失败）
  Future<int> syncToday() async {
    // 测试模式：不写系统日历、不排通知，真实日历和提醒不受影响（user/test-account-mode）
    if (TestMode.active) return 0;
    final tasks = await _fetchUpcoming();
    final reminders = _runReminders(tasks);
    var success = false;
    try {
      success = await _syncCalendar(tasks);
    } finally {
      await reminders;
    }

    if (success) {
      final today = _dateToStr(DateTime.now());
      final withTime = tasks.where((t) => t.startTime != null && t.endTime != null).length;
      await _reportAck(today, withTime, 1);
      final now = DateTime.now();
      final todayNorm = DateTime(now.year, now.month, now.day);
      final todayTasks = tasks.where((t) {
        final d = DateTime.tryParse(t.periodStart);
        return d != null && DateTime(d.year, d.month, d.day) == todayNorm;
      }).toList();
      state = state.copyWith(
        tasksByDate: {...state.tasksByDate, todayNorm: todayTasks},
      );
      return withTime;
    }
    return -1;
  }

  // 用户勾选完成状态之后：只重取任务并重排通知，不同步系统日历，也不上报同步确认
  Future<void> refreshReminders() async {
    if (TestMode.active) return;
    try {
      await _runReminders(await _fetchUpcoming());
    } catch (e) {
      debugPrint('任务通知重排失败: $e');
    }
  }

  // 把内存里所有日期列表中这条任务的状态改成 status，返回改之前的状态；没有这条任务时返回 null
  int? _patchTaskStatus(String taskId, int status) {
    int? previous;
    final updated = state.tasksByDate.map((date, list) => MapEntry(
          date,
          list.map((t) {
            if (t.id != taskId) return t;
            previous ??= t.status;
            return t.copyWith(status: status);
          }).toList(),
        ));
    if (previous != null) state = state.copyWith(tasksByDate: updated);
    return previous;
  }

  // 详情页和日历卡片勾选日级任务的唯一入口；失败时还原并把错误抛给调用方，由调用方提示
  Future<void> setTaskCompleted(String taskId, bool completed) async {
    if (!_completionInFlight.add(taskId)) return;
    final target = completed ? 2 : 1;
    final previous = _patchTaskStatus(taskId, target);
    try {
      await _setCompletion(taskId, completed);
    } catch (_) {
      if (previous != null) _patchTaskStatus(taskId, previous);
      rethrow;
    } finally {
      _completionInFlight.remove(taskId);
    }
    _patchTaskStatus(taskId, target);
    // 重排通知放到后台，不让调用方（详情页的「正在处理」标记）等它；refreshReminders 自己吞掉所有错误
    unawaited(refreshReminders());
  }

  // 日历页滑动删除和详情页的删除按钮共用的入口：先从所有日期列表里拿掉并把当天圆点减一，再发请求；
  // 失败时按原位置还原并把错误抛给调用方。同一任务有请求在途时忽略再次删除。
  // 必须在第一个 await 之前就完成「拿掉」：Dismissible 要求松手后条目马上离开组件树
  Future<void> deleteTask(String taskId) async {
    if (!_deleteInFlight.add(taskId)) return;
    final removed = _removeLocally(taskId);
    try {
      await _deleteRequest(taskId);
    } catch (_) {
      if (removed != null) _restoreLocally(removed);
      rethrow;
    } finally {
      _deleteInFlight.remove(taskId);
    }
    // 删除之后系统日历里的事件和待发提醒也要清掉；放到后台，不让调用方等，失败不影响删除结果
    unawaited(_syncAfterDelete());
  }

  Future<void> _syncAfterDelete() async {
    try {
      await syncToday();
    } catch (e) {
      debugPrint('删除任务后同步失败: $e');
    }
  }

  _RemovedTask? _removeLocally(String taskId) {
    for (final entry in state.tasksByDate.entries) {
      final index = entry.value.indexWhere((t) => t.id == taskId);
      if (index < 0) continue;
      final task = entry.value[index];
      final markKey = _dateToStr(entry.key);
      final marks = {...state.calendarMarks};
      final markBefore = marks[markKey];
      // 已取消的任务本来就不计入圆点
      if (markBefore != null && task.status != 3) {
        if (markBefore <= 1) {
          marks.remove(markKey);
        } else {
          marks[markKey] = markBefore - 1;
        }
      }
      final list = [...entry.value]..removeAt(index);
      state = state.copyWith(tasksByDate: {...state.tasksByDate, entry.key: list}, calendarMarks: marks);
      return _RemovedTask(entry.key, index, task, markKey, markBefore);
    }
    return null;
  }

  void _restoreLocally(_RemovedTask removed) {
    final current = state.tasksByDate[removed.date] ?? const <Task>[];
    final list = [...current]..insert(removed.index.clamp(0, current.length), removed.task);
    final marks = {...state.calendarMarks};
    if (removed.markBefore == null) {
      marks.remove(removed.markKey);
    } else {
      marks[removed.markKey] = removed.markBefore!;
    }
    state = state.copyWith(tasksByDate: {...state.tasksByDate, removed.date: list}, calendarMarks: marks);
  }

  Future<void> _runReminders(List<Task> tasks) async {
    try {
      await _scheduleReminders(tasks);
    } catch (e) {
      debugPrint('任务通知调度失败: $e');
    }
  }

  String _dateToStr(DateTime d) =>
      '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

// 删除时记下被拿掉的任务在哪一天、第几个、圆点原来是几，失败时好原样放回去
class _RemovedTask {
  const _RemovedTask(this.date, this.index, this.task, this.markKey, this.markBefore);
  final DateTime date;
  final int index;
  final Task task;
  final String markKey;
  final int? markBefore;
}

final calendarProvider = StateNotifierProvider<CalendarNotifier, CalendarState>((ref) {
  return CalendarNotifier();
});
