import '../../l10n/app_localizations.dart';
import '../../models/task.dart';

String eveningGreeting(AppLocalizations l) => l.chatGreetingEvening;

String morningEmptyGreeting(AppLocalizations l) => l.chatGreetingMorningEmpty;

String progressGreeting(AppLocalizations l) => l.chatGreetingProgress;

String morningGreeting(AppLocalizations l, List<Task> tasks) {
  final titles = tasks
      .take(3)
      .map((t) => '• ${t.title}${t.startTime != null ? l.chatGreetingStartTime(t.startTime!) : ''}')
      .join('\n');
  final more = tasks.length > 3 ? '\n${l.chatGreetingTotal(tasks.length)}' : '';
  return l.chatGreetingMorning(titles, more);
}
