import 'dart:io' show Platform;
import 'package:flutter/foundation.dart';
import '../../models/plugin.dart';
import '../../models/task.dart';
import '../device_timezone.dart';
import 'local_notifications_platform.dart';
import 'reminder_permissions.dart';
import 'reminder_platform.dart';
import 'reminder_preference.dart';
import 'reminder_rules.dart';

class ReminderStatus {
  const ReminderStatus({
    required this.supported,
    required this.enabled,
    required this.access,
    required this.exactAvailable,
  });

  final bool supported;
  final bool enabled;
  final NotificationAccess access;
  final bool exactAvailable;

  static const unsupported = ReminderStatus(
    supported: false,
    enabled: false,
    access: NotificationAccess.denied,
    exactAvailable: false,
  );

  bool get active => supported && enabled && access == NotificationAccess.granted;
}

/// 插件提醒在这台手机上的情况
class PluginReminderStatus {
  const PluginReminderStatus({
    required this.supported,
    required this.access,
    required this.off,
    required this.full,
  });

  final bool supported;
  final NotificationAccess access;

  /// 在这台手机上关掉的插件
  final Set<String> off;

  /// 这台手机上的提醒满了，排不下的插件
  final Set<String> full;

  static const unsupported =
      PluginReminderStatus(supported: false, access: NotificationAccess.denied, off: {}, full: {});
}

/// 任务和插件的到点通知都由它排，一件一件来，不会互相插队
class TaskReminderScheduler {
  static final TaskReminderScheduler shared = TaskReminderScheduler(
    platform: LocalNotificationsPlatform(),
    permissions: const DevicePermissions(),
  );

  TaskReminderScheduler({
    required ReminderPlatform platform,
    required ReminderPermissions permissions,
    ReminderPreference preference = const ReminderPreference(),
    bool? supported,
    DateTime Function()? now,
    Future<String> Function() timezone = deviceTimezone,
  })  : _platform = platform,
        _permissions = permissions,
        _preference = preference,
        _supported = supported ?? (Platform.isAndroid || Platform.isIOS),
        _now = now ?? DateTime.now,
        _timezone = timezone;

  final ReminderPlatform _platform;
  final ReminderPermissions _permissions;
  final ReminderPreference _preference;
  final bool _supported;
  final DateTime Function() _now;
  final Future<String> Function() _timezone;

  Future<void> _tail = Future.value();
  List<Task>? _queued;
  List<Task>? _tasks; // 这次打开以后取回过的任务，插件占的条数变了就按它重排
  var _tasksStale = false; // 任务还没按现在的列表和名额排完（中途报错的也算），下次对齐要重排
  int? _taskRoom; // 上次排完任务时能用几条
  List<PluginSummary>? _plugins; // 最近一次取回的插件；没登录、还没取回来时是 null
  final _pluginsSet = <int, (String, bool)>{}; // 这次打开设过的插件提醒：编号 → 设的时区、准不准时

  Future<void> reschedule(List<Task> tasks) {
    if (!_supported) return Future.value();
    _queued = tasks;
    return _serial(() async {
      final next = _queued;
      if (next == null) return;
      _queued = null;
      _tasks = next;
      _tasksStale = true;
      await _align();
    });
  }

  /// 让手机上的插件提醒和刚取回的列表一致；不给列表时按最近一次的（权限变了、在这台手机上开关）
  Future<void> syncPlugins([List<PluginSummary>? plugins]) {
    if (!_supported) return Future.value();
    if (plugins != null) _plugins = plugins;
    return _serial(_align);
  }

  /// 只管这台手机
  Future<void> setPluginOn(String pluginId, bool on) async {
    if (!_supported) return;
    await _preference.setPluginOn(pluginId, on);
    await syncPlugins();
  }

  Future<PluginReminderStatus> pluginStatus() async {
    if (!_supported) return PluginReminderStatus.unsupported;
    final off = await _preference.pluginsOff();
    return PluginReminderStatus(
      supported: true,
      access: await _permissions.notificationAccess(),
      off: off,
      full: _fit(off).full,
    );
  }

  /// 用户正在给插件设提醒：还能弹窗的申请一次。不碰「任务提醒」开关
  Future<void> askNotification() async {
    if (!_supported || await _permissions.notificationAccess() != NotificationAccess.denied) return;
    await _permissions.requestNotification();
  }

  /// 用户点了「去开启」。不碰「任务提醒」开关
  Future<void> allowNotification() async {
    if (_supported) await _permissions.allowNotification();
  }

  Future<void> clearAll() {
    if (!_supported) return Future.value();
    _queued = _tasks = _plugins = null;
    return _serial(_platform.cancelAllIncludingShown);
  }

  Future<void> init({required void Function(String payload) onTap}) async {
    if (_supported) await _platform.init(onTap: onTap);
  }

  Future<String?> launchPayload() async => _supported ? _platform.launchPayload() : null;

  Future<bool> exactAvailable() async => _supported && await _platform.canScheduleExact();

  Future<ReminderStatus> status() async {
    if (!_supported) return ReminderStatus.unsupported;
    return ReminderStatus(
      supported: true,
      enabled: await _preference.isEnabled(),
      access: await _permissions.notificationAccess(),
      exactAvailable: await _platform.canScheduleExact(),
    );
  }

  Future<ReminderStatus> enable() async {
    if (!_supported) return ReminderStatus.unsupported;
    var access = await _permissions.notificationAccess();
    if (access == NotificationAccess.denied) access = await _permissions.requestNotification();
    if (access == NotificationAccess.granted) await _preference.setEnabled(true);
    return status();
  }

  Future<ReminderStatus> disable() async {
    if (!_supported) return ReminderStatus.unsupported;
    await _preference.setEnabled(false);
    await _serial(_cancelTasks);
    return status();
  }

  Future<void> openNotificationSettings() => _permissions.openNotificationSettings();

  Future<void> openExactAlarmSettings() => _permissions.openExactAlarmSettings();

  Future<void> onLanguageChanged({required String tasks, required String plugins}) {
    if (!_supported) return Future.value();
    return _platform.updateChannelNames(tasks: tasks, plugins: plugins);
  }

  Future<void> _serial(Future<void> Function() job) {
    return _tail = _tail.then((_) async {
      try {
        await job();
      } catch (e, s) {
        debugPrint('任务通知调度失败: $e\n$s');
      }
    });
  }

  /// 只清任务的；插件的提醒由插件那边自己管
  Future<void> _cancelTasks() async {
    for (final MapEntry(key: id, value: payload) in (await _platform.pendingPayloads()).entries) {
      if (pluginIdOf(payload) == null) await _platform.cancel(id);
    }
  }

  ({List<PluginSummary> fits, Set<String> full}) _fit(Set<String> off) => fitPlugins(
        (_plugins ?? []).where((p) => p.installed && p.reminder != null && !off.contains(p.id)),
        _platform.pendingLimit == null ? androidPluginLimit : iosPluginLimit,
      );

  /// 让手机里排着的和该有的一致。先取消不要的插件提醒，再排任务，最后排插件：
  /// iPhone 上两种合用一个上限，这样中间也不会超
  Future<void> _align() async {
    final granted = await _permissions.notificationAccess() == NotificationAccess.granted;
    final exact = await _platform.canScheduleExact();
    final waiting = await _platform.pendingPayloads();
    final waitingPlugins = {for (final e in waiting.entries) if (pluginIdOf(e.value) != null) e.key};
    final wanted = _plugins == null ? null : (granted ? await _wantedPlugins() : const <int, _Repeat>{});

    if (wanted != null) {
      for (final id in waitingPlugins.where((id) => !wanted.containsKey(id))) {
        await _platform.cancel(id);
      }
    }

    final limit = _platform.pendingLimit;
    final pluginCount = wanted?.length ?? waitingPlugins.length;
    final room = limit == null ? null : limit - pluginCount;
    final tasks = _tasks;
    if (tasks != null && (_tasksStale || room != _taskRoom)) {
      _tasksStale = true; // 排到一半报错的话，手机上的任务是不全的，不能当排过了
      await _applyTasks(tasks, room, granted: granted, exact: exact);
      _tasksStale = false;
      _taskRoom = room;
    }

    if (wanted == null) return;
    // 刚打开、任务列表还没取回来：不知道哪条任务最晚，不能乱取消，插件只能用现在空着的
    final noRoom = tasks == null && limit != null
        ? _noRoom(wanted, waiting.keys.toSet(), limit - (waiting.length - waitingPlugins.length))
        : const <int>{};
    for (final MapEntry(key: id, value: r) in wanted.entries) {
      final setting = (r.timezone, exact);
      if (noRoom.contains(id) || (_pluginsSet[id] == setting && waiting.containsKey(id))) continue;
      // 不先取消：同一个编号会直接换掉旧的，通知栏里还没看的那条也不会没了
      await _platform.repeat(
        id: id,
        title: r.plugin.name,
        body: r.plugin.reminder!.text,
        payload: pluginPayload(r.plugin.id),
        first: nextAt(r.time, r.weekday, _now()),
        weekly: r.weekday != null,
        timezone: r.timezone,
        exact: exact,
      );
      _pluginsSet[id] = setting;
    }
  }

  /// 这次先不排的。[room] 是插件一共能用几条，手机上已经有、这次还要的先占着；
  /// 剩下的按列表先后给，一个插件新增的几条要么全排要么都不排
  Set<int> _noRoom(Map<int, _Repeat> wanted, Set<int> waiting, int room) {
    var free = room - wanted.keys.where(waiting.contains).length;
    final added = <String, List<int>>{};
    for (final MapEntry(key: id, value: r) in wanted.entries) {
      if (!waiting.contains(id)) (added[r.plugin.id] ??= []).add(id);
    }
    final noRoom = <int>{};
    for (final ids in added.values) {
      if (ids.length > free) {
        noRoom.addAll(ids);
      } else {
        free -= ids.length;
      }
    }
    return noRoom;
  }

  /// 该响的每一条，按编号。编号由通知上看得到的和什么时候响一起算：哪样变了都是新的一条。
  /// 时区和准不准时不算在里面：它们变了用同一个编号重设，不用取消，通知栏里还没看的那条也就还在
  Future<Map<int, _Repeat>> _wantedPlugins() async {
    final timezone = await _timezone();
    return {
      for (final plugin in _fit(await _preference.pluginsOff()).fits)
        for (final time in plugin.reminder!.times)
          for (final weekday in plugin.reminder!.everyDay ? const [null] : plugin.reminder!.days)
            reminderIdOf([plugin.id, time, weekday, plugin.name, plugin.reminder!.text].join('\n')):
                (plugin: plugin, time: time, weekday: weekday, timezone: timezone),
    };
  }

  Future<void> _applyTasks(List<Task> tasks, int? room, {required bool granted, required bool exact}) async {
    final enabled = await _preference.isEnabled();
    await _cancelTasks();
    if (!enabled || !granted) return;
    var due = remindableTasks(tasks, _now());
    if (room != null && due.length > room) {
      due = (due.toList()..sort((a, b) => a.startAt!.compareTo(b.startAt!))).take(room).toList();
    }
    for (final task in due) {
      await _platform.schedule(
        id: reminderIdOf(task.id),
        title: task.title,
        at: task.startAt!,
        taskId: task.id,
        exact: exact,
      );
    }
  }
}

/// 一条一直重复的提醒：[weekday] 为 null 时每天响
typedef _Repeat = ({PluginSummary plugin, String time, int? weekday, String timezone});
