import '../../models/plugin.dart';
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

/// 插件的提醒最多占几条：iPhone 一个 App 只能同时排 64 条，留一些给任务；Android 到 500 条会报错
const iosPluginLimit = 40;
const androidPluginLimit = 300;

/// 放得下的插件，和放不下的插件编号。按列表的先后（先建的在前），一个插件要么全放下，要么一条都不放
({List<PluginSummary> fits, Set<String> full}) fitPlugins(Iterable<PluginSummary> plugins, int limit) {
  final fits = <PluginSummary>[];
  final full = <String>{};
  var used = 0;
  for (final plugin in plugins) {
    final r = plugin.reminder!;
    final count = r.times.length * (r.everyDay ? 1 : r.days.length);
    if (used + count > limit) {
      full.add(plugin.id);
    } else {
      used += count;
      fits.add(plugin);
    }
  }
  return (fits: fits, full: full);
}

/// 从 [now] 往后，下一次 [time]（HH:MM）是什么时候；给了 [weekday] 就等到那一天
DateTime nextAt(String time, int? weekday, DateTime now) {
  final [hour, minute] = [for (final part in time.split(':')) int.parse(part)];
  DateTime after(int days) => DateTime(now.year, now.month, now.day + days, hour, minute);
  final days = weekday == null ? 0 : (weekday - now.weekday) % 7;
  return after(days).isAfter(now) ? after(days) : after(days + (weekday == null ? 1 : 7));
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
