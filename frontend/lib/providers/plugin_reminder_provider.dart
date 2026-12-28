import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';
import 'plugins_provider.dart';
import 'task_reminder_provider.dart';

/// 插件提醒在这台手机上能不能响：有没有通知权限、关掉了哪几个、哪几个排不下。
/// 设提醒的地方和插件详情页用；还没查出来是 null
class PluginReminderNotifier extends StateNotifier<PluginReminderStatus?> {
  PluginReminderNotifier(this._scheduler) : super(null) {
    refresh(); // ignore: discarded_futures
  }

  final TaskReminderScheduler _scheduler;
  bool _asking = false; // 系统弹窗还开着：用户还没说，先不当成没有权限

  Future<void> refresh() async {
    final status = await _scheduler.pluginStatus();
    if (mounted && !_asking) state = status;
  }

  /// 权限可能变了（刚问过，或者从系统设置回来）：按现在的重新安排
  Future<void> recheck() async {
    await _scheduler.syncPlugins();
    await refresh();
  }

  /// 用户正在设提醒：还能弹窗的申请一次
  Future<void> ask() async {
    _asking = true;
    state = null;
    try {
      await _scheduler.askNotification();
    } catch (e) {
      debugPrint('申请通知权限出错：$e'); // 没问成就当没允许，下面重新查一遍，照实说
    } finally {
      _asking = false;
    }
    await recheck();
  }

  /// 用户点了「去开启」
  Future<void> allow() async {
    await _scheduler.allowNotification();
    await recheck();
  }

  /// 只管这台手机响不响
  Future<void> setOn(String pluginId, bool on) async {
    await _scheduler.setPluginOn(pluginId, on);
    await refresh();
  }
}

final pluginReminderProvider = StateNotifierProvider.autoDispose<PluginReminderNotifier, PluginReminderStatus?>((ref) {
  final notifier = PluginReminderNotifier(ref.watch(taskReminderSchedulerProvider));
  // 插件列表变了（从后台回来、改了提醒又返回），哪几个排得下也跟着变。先后：pluginsProvider 在 _fetchList 里
  // 先更新 state（这里的监听同步触发），紧接着同一个同步段里才 syncPlugins(新列表)；refresh 的 _fit 在 await 之后
  // 才读 _plugins，所以读到的一定是新列表。这个顺序靠的是 _fetchList 的写法，改那里时要保持
  ref.listen(pluginsProvider.select((s) => s.plugins), (_, __) => notifier.refresh()); // ignore: discarded_futures
  return notifier;
});
