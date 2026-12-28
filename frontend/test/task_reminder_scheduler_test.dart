import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/services/task_reminder/reminder_rules.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

Task task(String id, {String start = '15:00', int status = 1}) =>
    makeTask(id: id, title: '任务$id', startTime: start, endTime: '23:30', status: status);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeReminderPlatform platform;

  setUp(() {
    SharedPreferences.setMockInitialValues({ReminderPreference.key: true});
    platform = FakeReminderPlatform();
  });

  test('给符合条件的任务在开始时刻安排一条通知，只带标题和任务编号', () async {
    await makeScheduler(platform).reschedule([task('a')]);

    final r = platform.pending[reminderIdOf('a')]!;
    expect(r.title, '任务a');
    expect(r.at, DateTime(2026, 12, 16, 15));
    expect(r.taskId, 'a');
    expect(r.exact, isTrue);
  });

  test('连续同步两次，同一任务只有一条待发通知', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    await s.reschedule([task('a')]);

    expect(platform.pending, hasLength(1));
    expect(platform.cancelCalls, [reminderIdOf('a')]);
  });

  test('任务改了时间后，只剩新时间', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a', start: '15:00')]);
    await s.reschedule([task('a', start: '16:00')]);

    expect(platform.pending, hasLength(1));
    expect(platform.pending.values.single.at, DateTime(2026, 12, 16, 16));
  });

  test('任务变成已完成后，待发通知被取消', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    await s.reschedule([task('a', status: 2)]);

    expect(platform.pending, isEmpty);
  });

  test('两次调度几乎同时发起，只执行最新一次，不重复', () async {
    final s = makeScheduler(platform);
    await Future.wait([
      s.reschedule([task('a')]),
      s.reschedule([task('a'), task('b')]),
    ]);

    expect(platform.pending.keys.toSet(), {reminderIdOf('a'), reminderIdOf('b')});
    expect(platform.scheduleLog, hasLength(2));
  });

  test('已经弹出、留在通知栏里的通知不会被后续调度取消', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    platform.fire(reminderIdOf('a'));

    await s.reschedule([]);

    expect(platform.shown, {reminderIdOf('a')});
    expect(platform.cancelCalls, isNot(contains(reminderIdOf('a'))));
  });

  test('开关关闭时清掉待发通知，不再安排', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    SharedPreferences.setMockInitialValues({ReminderPreference.key: false});

    await s.reschedule([task('a')]);

    expect(platform.pending, isEmpty);
  });

  test('通知权限被关闭时不安排', () async {
    final permissions = FakeReminderPermissions()..access = NotificationAccess.denied;

    await makeScheduler(platform, permissions: permissions).reschedule([task('a')]);

    expect(platform.pending, isEmpty);
  });

  test('平台抛错不会让调度链卡死，下一次照常执行', () async {
    final s = makeScheduler(platform);
    platform.failScheduleWith = StateError('boom');
    await s.reschedule([task('a')]);
    expect(platform.pending, isEmpty);

    platform.failScheduleWith = null;
    await s.reschedule([task('a')]);
    expect(platform.pending, hasLength(1));
  });

  test('clearAll 连已弹出的一起清，并丢弃排队中的调度', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a')]);
    platform.fire(reminderIdOf('a'));

    final queued = s.reschedule([task('b')]);
    final cleared = s.clearAll();
    await Future.wait([queued, cleared]);

    expect(platform.pending, isEmpty);
    expect(platform.shown, isEmpty);
    expect(platform.cancelAllCalls, 1);
  });

  test('成功取回但列表为空时，旧的待发通知被全部取消', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a'), task('b')]);
    expect(platform.pending, hasLength(2));

    await s.reschedule([]);

    expect(platform.pending, isEmpty);
    expect(platform.cancelCalls, hasLength(2));
  });

  test('精确闹钟不可用时仍安排通知，但用非精确方式', () async {
    platform.exactAvailable = false;

    await makeScheduler(platform).reschedule([task('a')]);

    expect(platform.pending.values.single.exact, isFalse);
  });

  test('授予精确闹钟后，下一次调度恢复精确方式', () async {
    final s = makeScheduler(platform);
    platform.exactAvailable = false;
    await s.reschedule([task('a')]);
    expect(platform.pending.values.single.exact, isFalse);

    platform.exactAvailable = true;
    await s.reschedule([task('a')]);

    expect(platform.pending.values.single.exact, isTrue);
  });

  test('exactAvailable() 反映平台能力', () async {
    final s = makeScheduler(platform);
    platform.exactAvailable = false;
    expect(await s.exactAvailable(), isFalse);
    platform.exactAvailable = true;
    expect(await s.exactAvailable(), isTrue);
  });

  test('openExactAlarmSettings() 转给权限层', () async {
    final permissions = FakeReminderPermissions();
    await makeScheduler(platform, permissions: permissions).openExactAlarmSettings();
    expect(permissions.openExactAlarmSettingsCalls, 1);
  });

  test('init 把点击回调交给平台，launchPayload 返回点哪条通知启动的', () async {
    final s = makeScheduler(platform);
    String? tapped;
    await s.init(onTap: (payload) => tapped = payload);
    platform.onTap!('abc');
    expect(tapped, 'abc');

    platform.launchId = 'plugin:u-1';
    expect(await s.launchPayload(), 'plugin:u-1');
  });

  test('换账号：用户 A 的待发通知在用户 B 第一次调度后全部消失', () async {
    final s = makeScheduler(platform);
    await s.reschedule([task('a1'), task('a2')]);

    await s.reschedule([task('b1')]);

    expect(platform.pending.keys.toSet(), {reminderIdOf('b1')});
  });

  group('待发通知上限（iOS 系统最多保留 64 条）', () {
    List<Task> manyTasks(int n) => List.generate(n, (i) {
          final hh = (i ~/ 60).toString().padLeft(2, '0');
          final mm = (i % 60).toString().padLeft(2, '0');
          return makeTask(id: 't$i', title: '任务$i', periodStart: '2026-12-17', startTime: '$hh:$mm', endTime: '23:30');
        });

    test('7 天内有 70 条符合条件的任务，只安排开始最早的 64 条', () async {
      platform.pendingLimit = 64;
      await makeScheduler(platform).reschedule(manyTasks(70).reversed.toList());

      expect(platform.pending, hasLength(64));
      expect(platform.pending.keys.toSet(), {for (var i = 0; i < 64; i++) reminderIdOf('t$i')});
    });

    test('前面的通知发出后，下一次调度补上后面的任务', () async {
      platform.pendingLimit = 64;
      final tasks = manyTasks(70);
      await makeScheduler(platform).reschedule(tasks);

      // 00:00 到 00:03 的 4 条已经到点发出，现在是 00:03:30
      await makeScheduler(platform, now: DateTime(2026, 12, 17, 0, 3, 30)).reschedule(tasks);

      expect(platform.pending, hasLength(64));
      expect(platform.pending.keys.toSet(), {for (var i = 4; i < 68; i++) reminderIdOf('t$i')});
    });

    test('没有上限的平台（Android）为全部 70 条安排通知', () async {
      platform.pendingLimit = null;
      await makeScheduler(platform).reschedule(manyTasks(70));

      expect(platform.pending, hasLength(70));
    });
  });

  test('不支持的平台上不碰平台层，也不申请权限', () async {
    final permissions = FakeReminderPermissions();
    final s = makeScheduler(platform, permissions: permissions, supported: false);

    await s.reschedule([task('a')]);
    await s.clearAll();
    await s.init(onTap: (_) {});
    expect(await s.launchPayload(), isNull);
    expect(await s.exactAvailable(), isFalse);

    expect(platform.calls, 0);
    expect(permissions.requestCalls, 0);
  });

  test('切换语言后两个通知渠道都用新的名称重新创建', () async {
    final platform = FakeReminderPlatform();
    final scheduler = makeScheduler(platform, permissions: FakeReminderPermissions());
    await scheduler.onLanguageChanged(tasks: 'Task reminders', plugins: 'Plugin reminders');
    expect(platform.channelNames, ['Task reminders', 'Plugin reminders']);
  });

  test('切换语言不影响已经安排好的通知', () async {
    final platform = FakeReminderPlatform();
    final scheduler = makeScheduler(platform, permissions: FakeReminderPermissions());
    await scheduler.reschedule([task('a')]);
    final before = Map<int, ScheduledReminder>.from(platform.pending);
    final cancelsBefore = platform.cancelAllCalls;
    await scheduler.onLanguageChanged(tasks: 'Task reminders', plugins: 'Plugin reminders');
    expect(platform.pending, equals(before));
    expect(platform.cancelAllCalls, cancelsBefore);
  });

  group('任务和插件的通知各清各的', () {
    /// 21:00 的体重提醒已经排好
    Future<void> weightIsWaiting() => platform.repeat(
          id: 7,
          title: '体重记录',
          body: '今天体重多少？',
          payload: 'plugin:u-1',
          first: DateTime(2026, 12, 16, 21),
          weekly: false,
          timezone: 'Asia/Shanghai',
          exact: true,
        );

    test('任务重排几次，插件的提醒一直在，也没有重新排过', () async {
      await weightIsWaiting();
      platform.scheduleLog.clear();
      final s = makeScheduler(platform);
      await s.reschedule([task('a')]);
      await s.reschedule([task('b')]);
      await s.reschedule([]);

      expect(platform.repeating.keys, [7]);
      expect(platform.cancelCalls, isNot(contains(7)));
      expect(platform.scheduleLog, isNot(contains(7)));
      expect(platform.pending, isEmpty);
    });

    test('关掉任务提醒，只清任务的', () async {
      await weightIsWaiting();
      final s = makeScheduler(platform);
      await s.reschedule([task('a')]);

      await s.disable();

      expect(platform.pending, isEmpty);
      expect(platform.repeating.keys, [7]);
    });
  });

  test('老用户（从未设置过开关）：同步只清空待发，不申请权限，也不安排通知', () async {
    SharedPreferences.setMockInitialValues({});
    final permissions = FakeReminderPermissions()..access = NotificationAccess.denied;

    await makeScheduler(platform, permissions: permissions).reschedule([task('a')]);

    expect(permissions.requestCalls, 0);
    expect(platform.pending, isEmpty);
  });
}
