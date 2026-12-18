import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter/foundation.dart';
import '../models/task.dart';
import '../services/api_service.dart';
import '../services/calendar_service.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';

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
  })  : _fetchUpcoming = fetchUpcoming ?? ApiService().getUpcomingTasks,
        _syncCalendar = syncCalendar ?? CalendarService().syncTasks,
        _scheduleReminders = scheduleReminders ?? TaskReminderScheduler.shared.reschedule,
        _reportAck = reportAck ?? ApiService().reportCalendarSyncAck,
        _setCompletion = setCompletion ?? ApiService().setTaskCompletion,
        super(CalendarState(selectedDate: DateTime.now()));

  final _api = ApiService();
  final Future<List<Task>> Function() _fetchUpcoming;
  final Future<bool> Function(List<Task>) _syncCalendar;
  final Future<void> Function(List<Task>) _scheduleReminders;
  final Future<void> Function(String date, int taskCount, int status) _reportAck;
  final Future<Task> Function(String taskId, bool completed) _setCompletion;
  final Set<String> _completionInFlight = {};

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
    final tasks = await _api.getTasksByDate(dateStr);
    final normalized = DateTime(date.year, date.month, date.day);
    state = state.copyWith(
      tasksByDate: {...state.tasksByDate, normalized: tasks},
      isLoading: false,
    );
  }

  Future<void> loadMonthMarks({DateTime? month}) async {
    final target = month ?? state.selectedDate;
    final monthStr = '${target.year}-${target.month.toString().padLeft(2, '0')}';
    final marks = await _api.getCalendarMarks(monthStr);
    state = state.copyWith(calendarMarks: {...state.calendarMarks, ...marks});
  }

  Future<void> syncTodayIfNeeded() async { await syncToday(); }

  // 同步今天起 30 天内的所有任务到系统日历，返回同步条数（-1=失败）
  Future<int> syncToday() async {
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

final calendarProvider = StateNotifierProvider<CalendarNotifier, CalendarState>((ref) {
  return CalendarNotifier();
});
