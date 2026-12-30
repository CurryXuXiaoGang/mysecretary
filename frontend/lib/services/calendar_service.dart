import 'package:flutter/services.dart';
import 'package:permission_handler/permission_handler.dart';
import '../models/task.dart';
import 'analytics/usage.dart';
import 'calendar_permission.dart';

class CalendarService {
  static final CalendarService _instance = CalendarService._internal();
  factory CalendarService() => _instance;
  CalendarService._internal();

  static const _channel = MethodChannel('com.example.mysecretary/calendar');

  // 同步今天起 30 天内有时间的任务到系统日历；没给过权限的会弹出来问（ask 为假时不弹，也不写）
  Future<bool> syncTasks(List<Task> tasks, {bool ask = true}) async {
    if (!ask && !await calendarPermission.isGranted) return false;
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
}
