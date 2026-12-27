import '../../models/task.dart';

const reminderWindow = Duration(days: 7);

const _pluginPrefix = 'plugin:';

/// 通知带的内容：任务的是任务编号，插件的是 `plugin:<插件编号>`；加上插件提醒之前排好的都算任务的
String pluginPayload(String pluginId) => '$_pluginPrefix$pluginId';

/// 点开的是插件提醒时，返回插件编号；是任务的通知时返回 null
String? pluginIdOf(String payload) =>
    payload.startsWith(_pluginPrefix) ? payload.substring(_pluginPrefix.length) : null;

List<Task> remindableTasks(List<Task> tasks, DateTime now) {
  final latest = now.add(reminderWindow);
  return tasks.where((task) {
    if (task.level != 4 || task.isCompleted || task.isCancelled) return false;
    final start = task.startAt;
    if (start == null || task.endAt == null) return false;
    return start.isAfter(now) && !start.isAfter(latest);
  }).toList();
}

/// 通知的编号：同样的内容永远算出同一个数（手机只收 32 位整数）
int reminderIdOf(String source) {
  var hash = 0x811c9dc5;
  for (final unit in source.codeUnits) {
    hash ^= unit;
    hash = (hash * 0x01000193) & 0xFFFFFFFF;
  }
  return hash & 0x7FFFFFFF;
}
