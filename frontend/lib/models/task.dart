import '../l10n/app_localizations.dart';

enum TaskStatusKind { completed, cancelled, missed, notStarted, inProgress, unconfirmed }

String statusKindLabel(TaskStatusKind kind, AppLocalizations l) {
  switch (kind) {
    case TaskStatusKind.completed: return l.taskStatusDone;
    case TaskStatusKind.cancelled: return l.taskStatusCancelled;
    case TaskStatusKind.missed: return l.taskStatusMissed;
    case TaskStatusKind.notStarted: return l.taskStatusNotStarted;
    case TaskStatusKind.inProgress: return l.taskStatusInProgress;
    case TaskStatusKind.unconfirmed: return l.taskStatusUnconfirmed;
  }
}

extension TaskLabels on Task {
  String levelLabel(AppLocalizations l) {
    switch (level) {
      case 1: return l.taskLevelYear;
      case 2: return l.taskLevelMonth;
      case 3: return l.taskLevelWeek;
      case 4: return l.taskLevelDay;
      case 5: return l.levelQuarter;
      default: return l.taskLevelUnknown;
    }
  }

  /// 没做到的目标有原因时，把原因接在后面
  String statusLabel(AppLocalizations l) {
    final note = outcomeNote;
    if (statusKind == TaskStatusKind.missed && note != null && note.isNotEmpty) return l.taskStatusMissedNote(note);
    return statusKindLabel(statusKind, l);
  }
}

class Task {
  final String id;
  final String userId;
  final String? parentId;
  final int level; // 1=年, 5=季, 2=月, 3=周, 4=日
  final String title;
  final String? description;
  final String periodStart;
  final String periodEnd;
  final String? startTime;
  final String? endTime;
  final int? estimatedDurationMin;
  final int status; // 1=未完成/进行中, 2=已完成, 3=已取消, 4=没做到（只有目标）
  final String? outcomeNote; // 没做到的原因
  final int source; // 1=聊天创建, 2=拆解生成, 3=批量计算
  final bool syncedToSystemCalendar;
  final bool planStopped; // 市场插件里的练习计划已停用
  final DateTime createdAt;
  final DateTime updatedAt;

  const Task({
    required this.id,
    required this.userId,
    this.parentId,
    required this.level,
    required this.title,
    this.description,
    required this.periodStart,
    required this.periodEnd,
    this.startTime,
    this.endTime,
    this.estimatedDurationMin,
    required this.status,
    this.outcomeNote,
    required this.source,
    required this.syncedToSystemCalendar,
    this.planStopped = false,
    required this.createdAt,
    required this.updatedAt,
  });

  factory Task.fromJson(Map<String, dynamic> json) => Task(
        id: json['id'] as String,
        userId: json['userId'] as String? ?? json['user_id'] as String? ?? '',
        parentId: json['parentId'] as String? ?? json['parent_id'] as String?,
        level: json['level'] as int,
        title: json['title'] as String,
        description: json['description'] as String?,
        periodStart: json['periodStart'] as String? ?? json['period_start'] as String? ?? '',
        periodEnd: json['periodEnd'] as String? ?? json['period_end'] as String? ?? '',
        startTime: json['startTime'] as String? ?? json['start_time'] as String?,
        endTime: json['endTime'] as String? ?? json['end_time'] as String?,
        estimatedDurationMin: json['estimatedDurationMin'] as int? ?? json['estimated_duration_min'] as int?,
        status: json['status'] as int? ?? 1,
        outcomeNote: json['outcomeNote'] as String? ?? json['outcome_note'] as String?,
        source: json['source'] as int? ?? 1,
        syncedToSystemCalendar: json['syncedToSystemCalendar'] as bool? ?? json['synced_to_system_calendar'] as bool? ?? false,
        planStopped: json['planStopped'] as bool? ?? false,
        createdAt: DateTime.tryParse(json['createdAt'] as String? ?? json['created_at'] as String? ?? '') ?? DateTime.now(),
        updatedAt: DateTime.tryParse(json['updatedAt'] as String? ?? json['updated_at'] as String? ?? '') ?? DateTime.now(),
      );

  DateTime? get startAt => _localMoment(periodStart, startTime);
  DateTime? get endAt => _localMoment(periodStart, endTime);

  static DateTime? _localMoment(String periodStart, String? time) {
    if (time == null) return null;
    final date = DateTime.tryParse(periodStart);
    final parts = time.split(':');
    if (date == null || parts.length < 2) return null;
    final hour = int.tryParse(parts[0]);
    final minute = int.tryParse(parts[1]);
    if (hour == null || minute == null) return null;
    return DateTime(date.year, date.month, date.day, hour, minute);
  }

  bool get isCompleted => status == 2;
  bool get isCancelled => status == 3;

  Task copyWith({int? status}) => Task(
        id: id,
        userId: userId,
        parentId: parentId,
        level: level,
        title: title,
        description: description,
        periodStart: periodStart,
        periodEnd: periodEnd,
        startTime: startTime,
        endTime: endTime,
        estimatedDurationMin: estimatedDurationMin,
        status: status ?? this.status,
        outcomeNote: outcomeNote,
        source: source,
        syncedToSystemCalendar: syncedToSystemCalendar,
        planStopped: planStopped,
        createdAt: createdAt,
        updatedAt: updatedAt,
      );

  // Returns the status kind accurate to the minute.
  TaskStatusKind get statusKind {
    if (status == 2) return TaskStatusKind.completed;
    if (status == 3) return TaskStatusKind.cancelled;
    if (status == 4) return TaskStatusKind.missed;

    final now = DateTime.now();

    // Build start/end DateTime if we have time info on this date
    DateTime? taskStart;
    DateTime? taskEnd;
    if (startTime != null && periodStart.isNotEmpty) {
      final sp = startTime!.split(':');
      final dp = periodStart.split('-');
      if (sp.length >= 2 && dp.length == 3) {
        taskStart = DateTime(
          int.parse(dp[0]), int.parse(dp[1]), int.parse(dp[2]),
          int.parse(sp[0]), int.parse(sp[1]),
        );
      }
    }
    if (endTime != null && periodStart.isNotEmpty) {
      final ep = endTime!.split(':');
      final dp = periodStart.split('-');
      if (ep.length >= 2 && dp.length == 3) {
        taskEnd = DateTime(
          int.parse(dp[0]), int.parse(dp[1]), int.parse(dp[2]),
          int.parse(ep[0]), int.parse(ep[1]),
        );
      }
    }

    if (taskStart != null && taskEnd != null) {
      if (now.isAfter(taskStart) && now.isBefore(taskEnd)) return TaskStatusKind.inProgress;
      if (now.isAfter(taskEnd)) return TaskStatusKind.unconfirmed;
      return TaskStatusKind.notStarted; // now is before taskStart
    }

    // No precise time — fall back to date-level comparison
    final startDate = DateTime.tryParse(periodStart);
    final endDate = DateTime.tryParse(periodEnd);
    final todayDate = DateTime(now.year, now.month, now.day);
    if (startDate != null && startDate.isAfter(todayDate)) return TaskStatusKind.notStarted;
    if (endDate != null && endDate.isBefore(todayDate)) return TaskStatusKind.unconfirmed;
    return TaskStatusKind.inProgress;
  }
}
