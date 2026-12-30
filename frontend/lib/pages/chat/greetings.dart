import '../../l10n/app_localizations.dart';
import '../../l10n/date_text.dart';
import '../../models/task.dart';

enum Greeting { morning, progress, evening }

/// 这时候打开聊天页该说哪一句，没有就是 null。keys 用来记「说过了」，said 查记过没有。
/// 网页的 greeting.ts 是同样的规则
({Greeting kind, List<String> keys})? dueGreeting(
  DateTime now, {
  required String morning,
  required String night,
  required bool Function(String key) said,
}) {
  final minutes = now.hour * 60 + now.minute;
  final start = _minutesOf(morning);
  if (minutes < start) return null;
  var end = _minutesOf(night);
  if (end <= start) end = 24 * 60; // 设在零点以后的，当天到不了
  final day = now.toIso8601String().substring(0, 10);
  final dayKey = 'day_greeting_$day', nightKey = 'night_greeting_$day';
  if (said(nightKey)) return null; // 看过晚间总结的，把它改晚了也不倒回去问候
  // 过了晚间总结的时间，不再补「早上好」
  if (minutes >= end) return (kind: Greeting.evening, keys: [nightKey]);
  final progressKey = 'progress_greeting_${day}_${now.hour ~/ 2}'; // 每两小时最多一次，刚说过「早上好」的也算
  if (!said(dayKey)) return (kind: Greeting.morning, keys: [dayKey, progressKey]);
  return said(progressKey) ? null : (kind: Greeting.progress, keys: [progressKey]);
}

int _minutesOf(String time) {
  final parts = time.split(':');
  return int.parse(parts[0]) * 60 + int.parse(parts[1]);
}

String eveningGreeting(AppLocalizations l) => l.chatGreetingEvening;

String morningEmptyGreeting(AppLocalizations l) => l.chatGreetingMorningEmpty;

String progressGreeting(AppLocalizations l) => l.chatGreetingProgress;

String morningGreeting(AppLocalizations l, List<Task> tasks) {
  final titles = tasks
      .take(3)
      .map((t) => '• ${t.title}${t.startTime != null ? l.chatGreetingStartTime(clockText(t.startTime!)) : ''}')
      .join('\n');
  final more = tasks.length > 3 ? '\n${l.chatGreetingTotal(tasks.length)}' : '';
  return l.chatGreetingMorning(titles, more);
}
