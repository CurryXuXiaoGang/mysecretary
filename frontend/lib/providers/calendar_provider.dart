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
  int _turn = 0; // 去取、办完一件事，各记一次，用来比先后
  final _got = <String, int>{}; // 某一天、某个月、系统日历、提醒，用上的各是第几次去取的
  int _tapped = 0; // 人自己点开、点重试的，最近是第几次
  final _days = <DateTime, List<Task>>{}; // 每天取回来的原样
  var _marks = <String, int>{}; // 圆点取回来的原样
  final _edits = <_Edit>[]; // 在这里勾选、删除的，按先后；没办成的拿掉

  /// 打开日历页。各取各的，一个没取到不影响另外两个。marksMonth：页面上月历正显示的月份
  Future<void> init({DateTime? marksMonth}) {
    _followToday();
    // 先让页面有内容、能滑，再去写系统日历、排提醒
    return retry(marksMonth: marksMonth).then((_) => syncTodayIfNeeded());
  }

  // 过了零点：选中的是「今天」的，换成新的今天
  void _followToday() {
    final today = _dayOf(_now());
    if (today == _today) return;
    if (_dayOf(state.selectedDate) == _today) state = state.copyWith(selectedDate: today, clearError: true);
    _today = today;
  }

  // 用户自己点的是几号：翻月时被缩到月底的不改它。只认还选着的那一天，别处换了日子（过了零点）就不作数
  ({DateTime date, int day})? _picked;

  Future<void> selectDate(DateTime date) {
    _picked = (date: _dayOf(date), day: date.day);
    return _select(date);
  }

  /// 翻到 [month] 这个月：选同一个号数，没有这一号的选最后一天；不出月历能翻的 [first]、[last]
  Future<void> selectSameDayIn(DateTime month, {required DateTime first, required DateTime last}) {
    final selected = _dayOf(state.selectedDate);
    final day = _picked?.date == selected ? _picked!.day : selected.day;
    final end = DateTime(month.year, month.month + 1, 0).day;
    var date = DateTime(month.year, month.month, day < end ? day : end);
    if (date.isBefore(_dayOf(first))) date = _dayOf(first);
    if (date.isAfter(_dayOf(last))) date = _dayOf(last);
    _picked = (date: date, day: day);
    return _select(date);
  }

  Future<void> _select(DateTime date) async {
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
    final turn = ++_turn;
    if (!quiet) _tapped = turn;
    try {
      final tasks = await _fetchDayTasks(day);
      if (_outdated(day, turn)) return;
      _got[day] = turn;
      _days[_dayOf(date)] = tasks;
      _show(clearError: day == _dateToStr(state.selectedDate));
    } catch (e) {
      debugPrint('取 $day 的任务失败: $e');
      if (_outdated(day, turn) || day != _dateToStr(state.selectedDate)) return;
      if (turn < _tapped || (quiet && state.selectedDateLoaded)) return; // 后来又点了一次的，看后一次的结果
      state = state.copyWith(error: failureReasonOf(e));
    }
  }

  /// 后去取的已经用上了，或者已经换了人：先去取的这份晚到，不要
  bool _outdated(String what, int turn) => !mounted || (_got[what] ?? 0) > turn;

  /// 页面上看到的：取回来的原样，加上在它之后的勾选、删除
  void _show({bool clearError = false}) {
    final marks = {..._marks};
    for (final edit in _edits) {
      final day = edit.markedOn;
      if (day == null || !edit.after(_got[day.substring(0, 7)] ?? 0)) continue;
      final left = (marks[day] ?? 0) - 1;
      left > 0 ? marks[day] = left : marks.remove(day);
    }
    state = state.copyWith(
      tasksByDate: {
        for (final MapEntry(key: day, value: tasks) in _days.entries) day: _edited(tasks, _got[_dateToStr(day)]!),
      },
      calendarMarks: marks,
      clearError: clearError,
    );
  }

  /// 去取以后才办完的勾选、删除，取回来的可能还是旧样子：照着再改一遍，不让勾弹回去、删掉的又出来
  List<Task> _edited(List<Task> tasks, int turn, {bool pending = true}) {
    var result = tasks;
    for (final edit in _edits.where((e) => e.after(turn) && (pending || e.doneAt != null))) {
      result = [
        for (final t in result)
          if (t.id != edit.id) t else if (edit.status case final status?) t.copyWith(status: status),
      ];
    }
    return result;
  }

  /// 没取到就保留原来的圆点，不提示：任务照常看得到
  Future<void> loadMonthMarks({DateTime? month}) async {
    final target = month ?? state.selectedDate;
    final monthStr = _dateToStr(target).substring(0, 7);
    final turn = ++_turn;
    final Map<String, int> marks;
    try {
      marks = await _fetchMarks(monthStr);
    } catch (e) {
      debugPrint('取 $monthStr 的圆点失败: $e');
      return;
    }
    if (_outdated(monthStr, turn)) return;
    // 取的途中删过这个月的，这份里算没算着它说不准：等删完再取一次。不知道是哪天的，也算
    final deletes = _edits.where((e) => e.deletes && e.after(turn) && (e.markedOn ?? monthStr).startsWith(monthStr));
    if (deletes.isNotEmpty) {
      await Future.wait([for (final e in deletes) e.over.future]);
      return mounted ? loadMonthMarks(month: target) : null;
    }
    _got[monthStr] = turn;
    // 服务端不会返回没有任务的日子，所以先清掉这个月的旧值再合并，否则最后一条任务被删的那天圆点不会消失
    _marks = {
      for (final entry in _marks.entries)
        if (!entry.key.startsWith('$monthStr-')) entry.key: entry.value,
      ...marks,
    };
    _show();
  }

  // 聊天回复结束后，重取选中日期的列表和这个月的圆点；失败就保留现有内容，不清空也不报错。
  // marksMonth：页面上月历正显示的月份（用户可能翻到了别的月），默认是选中日期所在的月
  Future<void> refreshSelectedDay({DateTime? marksMonth}) =>
      Future.wait([loadDateTasks(state.selectedDate, quiet: true), loadMonthMarks(month: marksMonth)]);

  /// 打开聊天页、每次回复结束：在后台同步，今天的任务也先取好，切到日历马上看得到
  Future<void> syncFromChat({bool ask = true}) =>
      Future.wait([syncTodayIfNeeded(ask: ask), loadDateTasks(_now(), quiet: true)]);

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
    final turn = ++_turn;
    final tasks = await _upcoming(turn);
    if (_outdated('sync', turn)) return -1; // 晚到的、换了人的，别拿去写系统日历
    _got['sync'] = turn;
    final reminders = _runReminders(tasks, turn);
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

  /// 今天起 30 天的任务。还在办的勾选、删除不算：办完了会再来一次，没办成的还要它
  Future<List<Task>> _upcoming(int turn) async => _edited(await _fetchUpcoming(), turn, pending: false);

  // 用户勾选完成状态之后：只重取任务并重排通知，不同步系统日历，也不上报同步确认
  Future<void> refreshReminders() async {
    if (TestMode.active) return;
    final turn = ++_turn;
    try {
      await _runReminders(await _upcoming(turn), turn);
    } catch (e) {
      debugPrint('任务通知重排失败: $e');
    }
  }

  // 详情页和日历卡片勾选日级任务的唯一入口；没勾上时列表还原，错误抛给调用方，由调用方提示
  Future<void> setTaskCompleted(String taskId, bool completed) async {
    if (!await _edit(_Edit(taskId, status: completed ? 2 : 1), () => _setCompletion(taskId, completed))) return;
    // 重排通知放到后台，不让调用方（详情页的「正在处理」标记）等它；refreshReminders 自己吞掉所有错误
    unawaited(refreshReminders());
  }

  // 日历页滑动删除和详情页的删除按钮共用的入口；没删成时回到原来的位置，错误抛给调用方
  Future<void> deleteTask(String taskId) async {
    // 已取消的任务本来就不计入圆点
    final day = state.tasksByDate.entries.where((e) => e.value.any((t) => t.id == taskId && !t.isCancelled)).firstOrNull?.key;
    if (!await _edit(_Edit(taskId, markedOn: day == null ? null : _dateToStr(day)), () => _deleteRequest(taskId))) return;
    // 删除之后系统日历里的事件和待发提醒也要清掉；放到后台，不让调用方等，失败不影响删除结果
    unawaited(syncTodayIfNeeded());
  }

  /// 先显示成办好的样子，再去办；没办成就拿掉这一次。同一条正在办同样的事时忽略，返回 false。
  /// 必须在第一个 await 之前就显示出来：Dismissible 要求松手后条目马上离开组件树
  Future<bool> _edit(_Edit edit, Future<void> Function() request) async {
    if (_edits.any((e) => e.id == edit.id && e.deletes == edit.deletes && e.doneAt == null)) return false;
    _edits.add(edit);
    _show();
    try {
      await request();
      edit.doneAt = ++_turn;
      return true;
    } catch (_) {
      _edits.remove(edit);
      if (mounted) _show();
      rethrow;
    } finally {
      edit.over.complete();
    }
  }

  Future<void> _runReminders(List<Task> tasks, int turn) async {
    if (_outdated('reminders', turn)) return;
    _got['reminders'] = turn;
    try {
      await _scheduleReminders(tasks);
    } catch (e) {
      debugPrint('任务通知调度失败: $e');
    }
  }

  String _dateToStr(DateTime d) =>
      '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

/// 在这里做的一次勾选、删除
class _Edit {
  _Edit(this.id, {this.status, this.markedOn});

  final String id;
  final int? status; // 改成的状态，删除的是 null
  final String? markedOn; // 删掉的那条，算在哪一天的圆点里
  int? doneAt; // 办完时是第几次，还在办的是 null
  final over = Completer<void>(); // 有结果了，成没成都算

  bool get deletes => status == null;

  /// 第 [turn] 次去取的，可能还没算上它
  bool after(int turn) => doneAt == null || doneAt! > turn;
}

final calendarProvider = StateNotifierProvider<CalendarNotifier, CalendarState>((ref) {
  ref.watch(authProvider.select((s) => s.user?.id)); // 换了人就整个重来：上一个人的任务不能留着
  return CalendarNotifier();
});
