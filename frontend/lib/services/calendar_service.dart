import 'package:flutter/services.dart';
import '../models/task.dart';
import 'analytics/usage.dart';

class CalendarService {
  static final CalendarService _instance = CalendarService._internal();
  factory CalendarService() => _instance;
  CalendarService._internal();

  static const _channel = MethodChannel('com.example.mysecretary/calendar');

  Future<bool> requestPermission() async => true; // 权限在 syncTasks 里按需弹

  Future<bool> hasPermission() async => true;

  // 同步今天起 30 天内有时间的任务到系统日历
  Future<bool> syncTasks(List<Task> tasks) async {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final rangeEnd = today.add(const Duration(days: 31));

    final events = <Map<String, dynamic>>[];
    for (final task in tasks) {
      final startAt = task.startAt;
      final endAt = task.endAt;
      if (startAt == null || endAt == null) continue;
      final d = DateTime(startAt.year, startAt.month, startAt.day);
      if (d.isBefore(today) || d.isAfter(rangeEnd)) continue;

      events.add({
        'title': task.title,
        'startMs': startAt.millisecondsSinceEpoch,
        'endMs': endAt.millisecondsSinceEpoch,
        'description': task.description ?? '',
        'taskId': task.id,
      });
    }

    try {
      final count = await _channel.invokeMethod<int>('syncEvents', {
        'events': events,
        'rangeStart': today.millisecondsSinceEpoch,
        'rangeEnd': rangeEnd.millisecondsSinceEpoch,
      });
      Usage.permission('calendar', true);
      return (count ?? 0) >= 0;
    } on PlatformException catch (e) {
      if (e.code == 'PERMISSION_DENIED') Usage.permission('calendar', false);
      return false;
    }
  }

  // 兼容旧调用
  Future<bool> syncTodayTasks(List<Task> tasks, String date) async {
    return syncTasks(tasks);
  }
}
