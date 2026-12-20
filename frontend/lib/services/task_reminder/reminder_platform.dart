abstract class ReminderPlatform {
  Future<void> init({required void Function(String taskId) onTap});
  Future<String?> launchTaskId();
  Future<bool> canScheduleExact();
  Future<List<int>> pendingIds();
  Future<void> schedule({
    required int id,
    required String title,
    required DateTime at,
    required String taskId,
    required bool exact,
  });
  Future<void> cancel(int id);
  Future<void> cancelAllIncludingShown();
  Future<void> updateChannelName(String name);
}
