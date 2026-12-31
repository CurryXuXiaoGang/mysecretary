import 'package:mysecretary/models/task.dart';

Task makeTask({
  String id = 't1',
  int level = 4,
  String title = '开会',
  String periodStart = '2026-12-16',
  String? startTime = '15:00',
  String? endTime = '16:00',
  int status = 1,
  int source = 1,
  String? outcomeNote,
}) =>
    Task(
      id: id,
      userId: 'u1',
      level: level,
      title: title,
      periodStart: periodStart,
      periodEnd: periodStart,
      startTime: startTime,
      endTime: endTime,
      status: status,
      outcomeNote: outcomeNote,
      source: source,
      syncedToSystemCalendar: false,
      createdAt: DateTime(2026, 12, 1),
      updatedAt: DateTime(2026, 12, 1),
    );

Map<String, dynamic> taskToJson(Task t) => {
      'id': t.id,
      'userId': t.userId,
      'parentId': t.parentId,
      'level': t.level,
      'title': t.title,
      'description': t.description,
      'periodStart': t.periodStart,
      'periodEnd': t.periodEnd,
      'startTime': t.startTime,
      'endTime': t.endTime,
      'estimatedDurationMin': t.estimatedDurationMin,
      'status': t.status,
      'outcomeNote': t.outcomeNote,
      'source': t.source,
      'syncedToSystemCalendar': t.syncedToSystemCalendar,
      'createdAt': t.createdAt.toIso8601String(),
      'updatedAt': t.updatedAt.toIso8601String(),
    };
