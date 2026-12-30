import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter/foundation.dart';
import '../models/task.dart';
import '../services/api_error.dart';
import '../services/api_service.dart';
import '../services/calendar_service.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';
import '../services/test_mode.dart';
import 'auth_provider.dart';

DateTime _dayOf(DateTime d) => DateTime(d.year, d.month, d.day);

class CalendarState {
  final DateTime selectedDate;
  final Map<DateTime, List<Task>> tasksByDate; // 取到过的日子才有
  final Map<String, int> calendarMarks;
  final String? error; // 选中的那天为什么没取到

  const CalendarState({
    required this.selectedDate,
    this.tasksByDate = const {},
    this.calendarMarks = const {},
    this.error,
  });

  List<Task> get selectedDateTasks => tasksByDate[_dayOf(selectedDate)] ?? [];

  /// 选中的那天取到过。没取到过、也没有 error 的，是还在取
  bool get selectedDateLoaded => tasksByDate.containsKey(_dayOf(selectedDate));

  CalendarState copyWith({
    DateTime? selectedDate,
    Map<DateTime, List<Task>>? tasksByDate,
    Map<String, int>? calendarMarks,
    String? error,
    bool clearError = false,
  }) =>
      CalendarState(
        selectedDate: selectedDate ?? this.selectedDate,
        tasksByDate: tasksByDate ?? this.tasksByDate,
        calendarMarks: calendarMarks ?? this.calendarMarks,
        error: clearError ? null : (error ?? this.error),
      );
}

class CalendarNotifier extends StateNotifier<CalendarState> {
  CalendarNotifier({
    Future<List<Task>> Function()? fetchUpcoming,
    Future<bool> Function(List<Task>)? syncCalendar,
    Future<bool> Function(List<Task>)? syncCalendarIfAllowed,
    Future<void> Function(List<Task>)? scheduleReminders,
    Future<void> Function(String date, int taskCount, int status)? reportAck,
    Future<Task> Function(String taskId, bool completed)? setCompletion,
    Future<List<Task>> Function(String date)? fetchDayTasks,
    Future<Map<String, int>> Function(String month)? fetchMarks,
    Future<void> Function(String taskId)? deleteRequest,
    DateTime Function() now = DateTime.now,
  })  : _now = now,
        _today = _dayOf(now()),
        _fetchUpcoming = fetchUpcoming ?? ApiService().getUpcomingTasks,
        _syncCalendar = syncCalendar ?? CalendarService().syncTasks,
        _syncCalendarIfAllowed = syncCalendarIfAllowed ?? ((tasks) => CalendarService().syncTasks(tasks, ask: false)),
        _scheduleReminders = scheduleReminders ?? TaskReminderScheduler.shared.reschedule,
        _reportAck = reportAck ?? ApiService().reportCalendarSyncAck,
        _setCompletion = setCompletion ?? ApiService().setTaskCompletion,
        _fetchDayTasks = fetchDayTasks ?? ApiService().getTasksByDate,
        _fetchMarks = fetchMarks ?? ApiService().getCalendarMarks,
        _deleteRequest = deleteRequest ?? ApiService().deleteTask,
        super(CalendarState(selectedDate: now()));

  final DateTime Function() _now;
  DateTime _today; // 上次看到的今天
  final Future<List<Task>> Function() _fetchUpcoming;
  final Future<bool> Function(List<Task>) _syncCalendar;
  final Future<bool> Function(List<Task>) _syncCalendarIfAllowed; // 没给过权限就不写，也不弹
  final Future<void> Function(List<Task>) _scheduleReminders;
  final Future<void> Function(String date, int taskCount, int status) _reportAck;
  final Future<Task> Function(String taskId, bool completed) _setCompletion;
  final Future<List<Task>> Function(String date) _fetchDayTasks;
  final Future<Map<String, int>> Function(String month) _fetchMarks;
  final Future<void> Function(String taskId) _deleteRequest;
  final Set<String> _completionInFlight = {};
  final Set<String> _deleteInFlight = {};
  int _asked = 0; // 第几次去取
  final _got = <String, int>{}; // 某一天、某个月、今后 30 天，用上的各是第几次的
  int _deletedAt = 0; // 最近一次删除，在第几次去取之后
  // 这里勾选、删除的（status 为 null 是删掉），doneAt 是办完时去取过几次，还在办的为 null
  final _edits = <String, ({int? status, int? doneAt})>{};

  /// 打开日历页。各取各的，一个没取到不影响另外两个。marksMonth：页面上月历正显示的月份
  Future<void> init({DateTime? marksMonth}) {
    _followToday();
    return Future.wait([retry(marksMonth: marksMonth), syncTodayIfNeeded()]);
  }

  // 过了零点：选中的是「今天」的，换成新的今天
  void _followToday() {
    final today = _dayOf(_now());
    if (today == _today) return;
    if (_dayOf(state.selectedDate) == _today) state = state.copyWith(selectedDate: today, clearError: true);
    _today = today;
  }

  Future<void> selectDate(DateTime date) async {
    state = state.copyWith(selectedDate: date, clearError: true);
    await loadDateTasks(date);
  }

  /// 点了「重试」
  Future<void> retry({DateTime? marksMonth}) async {
    state = state.copyWith(clearError: true);
    await Future.wait([loadDateTasks(state.selectedDate), loadMonthMarks(month: marksMonth)]);
  }

  /// 没取到时写原因；quiet 是没人点、自动重取的，页面上有旧内容就不提
  Future<void> loadDateTasks(DateTime date, {bool quiet = false}) async {
    final day = _dateToStr(date);
    final turn = ++_asked;
    try {
      final tasks = await _fetchDayTasks(day);
      if (_outdated(day, turn)) return;
      _got[day] = turn;
      state = state.copyWith(
        tasksByDate: {...state.tasksByDate, _dayOf(date): _withEdits(tasks, turn)},
        clearError: day == _dateToStr(state.selectedDate),
      );
    } catch (e) {
      debugPrint('取 $day 的任务失败: $e');
      if (_outdated(day, turn) || day != _dateToStr(state.selectedDate) || (quiet && state.selectedDateLoaded)) return;
      state = state.copyWith(error: failureReasonOf(e));
    }
  }

  /// 后去取的已经用上了，或者已经换了人：先去取的这份晚到，不要
  bool _outdated(String what, int turn) => !mounted || (_got[what] ?? 0) > turn;

  // 在勾选、删除办完之前就去取的，取回来还是旧样子：照着再改一遍，不让勾弹回去、删掉的又出来
  List<Task> _withEdits(List<Task> tasks, int turn) => [
        for (final t in tasks)
          if (_edits[t.id] case final edit? when (edit.doneAt ?? turn) >= turn) ...[
            if (edit.status != null) t.copyWith(status: edit.status),
          ] else
            t,
      ];

  /// 没取到就保留原来的圆点，不提示：任务照常看得到
  Future<void> loadMonthMarks({DateTime? month}) async {
    final target = month ?? state.selectedDate;
    final monthStr = '${target.year}-${target.month.toString().padLeft(2, '0')}';
    final turn = ++_asked;
    final Map<String, int> marks;
    try {
      marks = await _fetchMarks(monthStr);
    } catch (e) {
      debugPrint('取 $monthStr 的圆点失败: $e');
      return;
    }
    if (_outdated(monthStr, turn)) return;
    if (_deletedAt > turn) return loadMonthMarks(month: target); // 等的时候删了一条，这份里可能还算着它
    _got[monthStr] = turn;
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
  Future<void> refreshSelectedDay({DateTime? marksMonth}) =>
      Future.wait([loadDateTasks(state.selectedDate, quiet: true), loadMonthMarks(month: marksMonth)]);

  /// 打开聊天页、每次回复结束：在后台同步，今天的任务也先取好，切到日历马上看得到
  Future<void> syncFromChat() => Future.wait([syncTodayIfNeeded(), loadDateTasks(_now(), quiet: true)]);

  /// 从后台切回来：不弹权限请求，没给过权限的只排提醒
  Future<void> comeBack() {
    _followToday();
    return syncTodayIfNeeded(ask: false);
  }

  /// 在后台同步一次，没成功也不打扰
  Future<void> syncTodayIfNeeded({bool ask = true}) async {
    try {
      await syncToday(ask: ask);
    } catch (e) {
      debugPrint('同步日历失败: $e');
    }
  }

  // 同步今天起 30 天内的所有任务到系统日历，返回同步条数（-1=失败）
  Future<int> syncToday({bool ask = true}) async {
    // 测试模式：不写系统日历、不排通知，真实日历和提醒不受影响（user/test-account-mode）
    if (TestMode.active) return 0;
    final tasks = await _upcoming();
    if (tasks == null) return -1;
    final reminders = _runReminders(tasks);
    var success = false;
    try {
      success = await (ask ? _syncCalendar : _syncCalendarIfAllowed)(tasks);
    } finally {
      await reminders;
    }

    if (success) {
      final today = _dateToStr(_now());
      final withTime = tasks.where((t) => t.startTime != null && t.endTime != null).length;
      await _reportAck(today, withTime, 1);
      return withTime;
    }
    return -1;
  }

  /// 今天起 30 天的任务。晚到的、换了人的返回 null：别拿去写系统日历、排提醒
  Future<List<Task>?> _upcoming() async {
    final turn = ++_asked;
    final tasks = await _fetchUpcoming();
    if (_outdated('upcoming', turn)) return null;
    _got['upcoming'] = turn;
    return tasks;
  }

  // 用户勾选完成状态之后：只重取任务并重排通知，不同步系统日历，也不上报同步确认
  Future<void> refreshReminders() async {
    if (TestMode.active) return;
    try {
      final tasks = await _upcoming();
      if (tasks != null) await _runReminders(tasks);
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
    _edits[taskId] = (status: target, doneAt: null);
    try {
      await _setCompletion(taskId, completed);
      _edits[taskId] = (status: target, doneAt: ++_asked);
    } catch (_) {
      _edits.remove(taskId);
      if (previous != null) _patchTaskStatus(taskId, previous);
      rethrow;
    } finally {
      _completionInFlight.remove(taskId);
    }
    // 重排通知放到后台，不让调用方（详情页的「正在处理」标记）等它；refreshReminders 自己吞掉所有错误
    unawaited(refreshReminders());
  }

  // 日历页滑动删除和详情页的删除按钮共用的入口：先从所有日期列表里拿掉并把当天圆点减一，再发请求；
  // 失败时按原位置还原并把错误抛给调用方。同一任务有请求在途时忽略再次删除。
  // 必须在第一个 await 之前就完成「拿掉」：Dismissible 要求松手后条目马上离开组件树
  Future<void> deleteTask(String taskId) async {
    if (!_deleteInFlight.add(taskId)) return;
    final removed = _removeLocally(taskId);
    _edits[taskId] = (status: null, doneAt: null);
    _deletedAt = ++_asked;
    try {
      await _deleteRequest(taskId);
      _edits[taskId] = (status: null, doneAt: _deletedAt = ++_asked);
    } catch (_) {
      _edits.remove(taskId);
      if (removed != null) _restoreLocally(removed);
      rethrow;
    } finally {
      _deleteInFlight.remove(taskId);
    }
    // 删除之后系统日历里的事件和待发提醒也要清掉；放到后台，不让调用方等，失败不影响删除结果
    unawaited(syncTodayIfNeeded());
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
  ref.watch(authProvider.select((s) => s.user?.id)); // 换了人就整个重来：上一个人的任务不能留着
  return CalendarNotifier();
});
