import '../../models/task.dart';

const reminderWindow = Duration(days: 7);

List<Task> remindableTasks(List<Task> tasks, DateTime now) {
  final latest = now.add(reminderWindow);
  return tasks.where((task) {
    if (task.level != 4 || task.isCompleted || task.isCancelled) return false;
    final start = task.startAt;
    if (start == null || task.endAt == null) return false;
    return start.isAfter(now) && !start.isAfter(latest);
  }).toList();
}

int reminderIdOf(String taskId) {
  var hash = 0x811c9dc5;
  for (final unit in taskId.codeUnits) {
    hash ^= unit;
    hash = (hash * 0x01000193) & 0xFFFFFFFF;
  }
  return hash & 0x7FFFFFFF;
}
