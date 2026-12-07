import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/task.dart';
import '../services/api_service.dart';
import '../services/calendar_service.dart';
import 'package:shared_preferences/shared_preferences.dart';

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
  CalendarNotifier()
      : super(CalendarState(selectedDate: DateTime.now()));

  final _api = ApiService();
  final _calSvc = CalendarService();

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
    final tasks = await _api.getUpcomingTasks();
    final success = await _calSvc.syncTasks(tasks);

    if (success) {
      final today = _dateToStr(DateTime.now());
      final withTime = tasks.where((t) => t.startTime != null && t.endTime != null).length;
      await _api.reportCalendarSyncAck(today, withTime, 1);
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

  String _dateToStr(DateTime d) =>
      '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

final calendarProvider = StateNotifierProvider<CalendarNotifier, CalendarState>((ref) {
  return CalendarNotifier();
});
