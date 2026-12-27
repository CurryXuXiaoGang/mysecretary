import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

const _workdays = [1, 2, 3, 4, 5];

/// 明天 00:00 起，一分钟一条
List<Task> _tasks(int n) => List.generate(n, (i) {
      final hh = (i ~/ 60).toString().padLeft(2, '0');
      final mm = (i % 60).toString().padLeft(2, '0');
      return makeTask(id: 't$i', title: '任务$i', periodStart: '2026-12-17', startTime: '$hh:$mm', endTime: '23:30');
    });

/// 每天响 n 次的插件，占 n 条
PluginSummary _daily(String id, int n) => remindingPlugin(id, times: [
      for (var i = 0; i < n; i++) '${(i % 24).toString().padLeft(2, '0')}:${(i ~/ 24).toString().padLeft(2, '0')}',
    ]);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeReminderPlatform platform; // 现在是 2026-12-16（周三）14:00

  setUp(() {
    SharedPreferences.setMockInitialValues({ReminderPreference.key: true});
    platform = FakeReminderPlatform();
  });

  Iterable<DateTime> firsts() => platform.repeating.values.map((r) => r.first);
  Set<String> payloads() => platform.repeating.values.map((r) => r.payload).toSet();

  group('该响的都排上', () {
    test('每天响的只占一条，每天这个时间重复；标题是插件名，正文是那句话', () async {
      await makeScheduler(platform).syncPlugins([remindingPlugin('u-1')]);

      final r = platform.repeating.values.single;
      expect([r.title, r.body, r.payload], ['体重记录', '今天体重多少？', 'plugin:u-1']);
      expect([r.weekly, r.timezone, r.exact], [false, 'Asia/Shanghai', true]);
      expect(r.first, DateTime(2026, 12, 16, 21));
    });

    test('今天这个时间已经过了，从明天开始', () async {
      await makeScheduler(platform).syncPlugins([remindingPlugin('u-1', times: ['08:00', '14:00'])]);
      expect(firsts(), [DateTime(2026, 12, 17, 8), DateTime(2026, 12, 17, 14)]);
    });

    test('只在工作日响：一天一条，每周重复，周六周日没有', () async {
      await makeScheduler(platform).syncPlugins([remindingPlugin('u-1', times: ['17:30'], days: _workdays)]);

      expect(platform.repeating.values.every((r) => r.weekly), isTrue);
      expect(firsts().toSet(), {
        DateTime(2026, 12, 16, 17, 30), // 周三，今天
        DateTime(2026, 12, 17, 17, 30),
        DateTime(2026, 12, 18, 17, 30),
        DateTime(2026, 12, 21, 17, 30), // 下周一
        DateTime(2026, 12, 22, 17, 30),
      });
    });

    test('一天响几次：每个时间都有', () async {
      await makeScheduler(platform).syncPlugins([remindingPlugin('u-1', times: ['10:00', '15:00'], days: _workdays)]);
      expect(platform.repeating, hasLength(10));
      expect(firsts().map((d) => d.hour).toSet(), {10, 15});
    });

    test('没装的、没设提醒的不排', () async {
      const plain = PluginSummary(
          id: 'ai-news',
          name: '每日AI新闻',
          intro: '',
          icon: PluginIcon(glyph: 'N', color: '#F59E0B'),
          needsAccount: false,
          hasDailyCard: true,
          installed: true);
      await makeScheduler(platform).syncPlugins([remindingPlugin('u-1', installed: false), plain]);
      expect(platform.repeating, isEmpty);
    });

    test('没有精确闹钟也排，可能晚几分钟；给了以后换成准时的', () async {
      final s = makeScheduler(platform);
      platform.exactAvailable = false;
      await s.syncPlugins([remindingPlugin('u-1')]);
      expect(platform.repeating.values.single.exact, isFalse);

      platform.exactAvailable = true;
      await s.syncPlugins();
      expect(platform.repeating.values.single.exact, isTrue);
    });

    test('不支持的平台上不碰平台层', () async {
      final s = makeScheduler(platform, supported: false);
      await s.syncPlugins([remindingPlugin('u-1')]);
      await s.setPluginOn('u-1', false);
      await s.askNotification();
      await s.allowNotification();
      expect((await s.pluginStatus()).supported, isFalse);
      expect(platform.calls, 0);
    });
  });

  group('跟着插件变', () {
    test('改了时间：旧的取消，只剩新的', () async {
      final s = makeScheduler(platform);
      await s.syncPlugins([remindingPlugin('u-1')]);
      await s.syncPlugins([remindingPlugin('u-1', times: ['22:00'])]);
      expect(firsts(), [DateTime(2026, 12, 16, 22)]);
    });

    test('改了名字或者那句话：换成新的，不多一条', () async {
      final s = makeScheduler(platform);
      await s.syncPlugins([remindingPlugin('u-1')]);
      await s.syncPlugins([remindingPlugin('u-1', name: '早上称重', text: '称了吗？')]);
      final r = platform.repeating.values.single;
      expect([r.title, r.body], ['早上称重', '称了吗？']);
    });

    test('卸载、删除、不再提醒以后不再响，别的插件不动', () async {
      final s = makeScheduler(platform);
      await s.syncPlugins([remindingPlugin('u-1'), remindingPlugin('u-2'), remindingPlugin('u-3')]);
      await s.syncPlugins([remindingPlugin('u-1', installed: false), remindingPlugin('u-3')]);
      expect(payloads(), {'plugin:u-3'});
    });

    test('没变的不取消，同一次打开里也不再设；通知栏里还没看的那条还在', () async {
      final s = makeScheduler(platform);
      await s.syncPlugins([remindingPlugin('u-1')]);
      platform.fire(platform.repeating.keys.single);

      await s.syncPlugins([remindingPlugin('u-1')]);

      expect(platform.cancelCalls, isEmpty);
      expect(platform.shown, hasLength(1));
      expect(platform.scheduleLog, hasLength(1));
    });

    test('重新打开 App 以后没变的也重设一遍，不先取消：系统可能清掉过闹钟', () async {
      await makeScheduler(platform).syncPlugins([remindingPlugin('u-1')]);
      platform.fire(platform.repeating.keys.single);

      await makeScheduler(platform).syncPlugins([remindingPlugin('u-1')]);

      expect(platform.scheduleLog, hasLength(2));
      expect(platform.repeating, hasLength(1));
      expect(platform.cancelCalls, isEmpty);
      expect(platform.shown, hasLength(1));
    });

    test('手机换了时区：按新的时区重设，同一个时间只有一条', () async {
      var zone = 'Asia/Shanghai';
      final s = makeScheduler(platform, timezone: () => zone);
      await s.syncPlugins([remindingPlugin('u-1')]);
      zone = 'America/New_York';
      await s.syncPlugins([remindingPlugin('u-1')]);
      expect(platform.repeating.values.single.timezone, 'America/New_York');
    });

    test('几乎同时来了两份列表：按后来的那份', () async {
      final s = makeScheduler(platform);
      await Future.wait([
        s.syncPlugins([remindingPlugin('u-1'), remindingPlugin('u-2')]),
        s.syncPlugins([remindingPlugin('u-2')]),
      ]);
      expect(payloads(), {'plugin:u-2'});
    });

    test('这次没排成，下次取回列表再排', () async {
      final s = makeScheduler(platform);
      platform.failScheduleWith = StateError('boom');
      await s.syncPlugins([remindingPlugin('u-1')]);
      expect(platform.repeating, isEmpty);

      platform.failScheduleWith = null;
      await s.syncPlugins([remindingPlugin('u-1')]);
      expect(platform.repeating, hasLength(1));
    });

    test('退出登录全部清掉；再登录同一个账号，又排上', () async {
      final s = makeScheduler(platform);
      final syncing = s.syncPlugins([remindingPlugin('u-1')]);
      await s.clearAll();
      await syncing;
      expect(platform.repeating, isEmpty);

      await s.syncPlugins(); // 从系统设置回来：没有登录的账号，也就没有要排的
      expect(platform.repeating, isEmpty);

      await s.syncPlugins([remindingPlugin('u-1')]);
      expect(platform.repeating, hasLength(1));
    });
  });

  group('只在这台手机关掉', () {
    test('关掉的不响，别的照常；再打开就恢复', () async {
      final s = makeScheduler(platform);
      await s.syncPlugins([remindingPlugin('u-1'), remindingPlugin('u-2')]);

      await s.setPluginOn('u-1', false);
      expect(payloads(), {'plugin:u-2'});
      expect((await s.pluginStatus()).off, {'u-1'});

      await s.setPluginOn('u-1', true);
      expect(payloads(), {'plugin:u-1', 'plugin:u-2'});
      expect((await s.pluginStatus()).off, isEmpty);
    });

    test('记在手机里，重新打开 App 还是关着', () async {
      await makeScheduler(platform).setPluginOn('u-1', false);
      await makeScheduler(platform).syncPlugins([remindingPlugin('u-1')]);
      expect(platform.repeating, isEmpty);
    });
  });

  group('通知权限', () {
    test('没有权限：不排，也不自己申请；允许以后不用等下次取列表', () async {
      final permissions = FakeReminderPermissions()..access = NotificationAccess.denied;
      final s = makeScheduler(platform, permissions: permissions);
      await s.syncPlugins([remindingPlugin('u-1')]);
      expect(platform.repeating, isEmpty);
      expect(permissions.requestCalls, 0);
      expect((await s.pluginStatus()).access, NotificationAccess.denied);

      permissions.access = NotificationAccess.granted;
      await s.syncPlugins();
      expect(platform.repeating, hasLength(1));
    });

    test('后来被关掉：已经排的清掉', () async {
      final permissions = FakeReminderPermissions();
      final s = makeScheduler(platform, permissions: permissions);
      await s.syncPlugins([remindingPlugin('u-1')]);
      permissions.access = NotificationAccess.denied;
      await s.syncPlugins([remindingPlugin('u-1')]);
      expect(platform.repeating, isEmpty);
    });

    test('设提醒时申请一次，「任务提醒」的开关不变；系统不会再弹窗的不申请', () async {
      SharedPreferences.setMockInitialValues({});
      final permissions = FakeReminderPermissions()..access = NotificationAccess.denied;
      final s = makeScheduler(platform, permissions: permissions);
      await s.askNotification();
      expect(permissions.requestCalls, 1);
      expect((await s.pluginStatus()).access, NotificationAccess.granted);
      expect((await s.status()).enabled, isFalse);

      permissions.access = NotificationAccess.permanentlyDenied;
      await s.askNotification();
      expect(permissions.requestCalls, 1);
    });

    test('「去开启」转给权限层，「任务提醒」的开关不变', () async {
      SharedPreferences.setMockInitialValues({});
      final permissions = FakeReminderPermissions()..access = NotificationAccess.permanentlyDenied;
      final s = makeScheduler(platform, permissions: permissions);
      await s.allowNotification();
      expect(permissions.allowCalls, 1);
      expect((await s.status()).enabled, isFalse);
    });
  });

  group('一台手机上的名额', () {
    for (final (os, pendingLimit, limit) in [('iPhone', 64, 40), ('Android', null, 300)]) {
      test('$os 上插件最多占 $limit 条：放不下的整个不排，别的照常', () async {
        platform.pendingLimit = pendingLimit;
        final s = makeScheduler(platform);
        final earlier = [for (var i = 0; i < (limit - 4) ~/ 4; i++) _daily('u-$i', 4)]; // 还剩 4 条
        final five = remindingPlugin('u-five', times: ['10:00'], days: _workdays);

        await s.syncPlugins([...earlier, five, _daily('u-two', 2)]);

        expect(platform.repeating, hasLength(limit - 4 + 2));
        expect(payloads(), isNot(contains('plugin:u-five')));
        expect(payloads(), contains('plugin:u-two'));
        expect((await s.pluginStatus()).full, {'u-five'});

        // 前面的减少以后，自动排上
        await s.syncPlugins([...earlier.skip(1), five, _daily('u-two', 2)]);
        expect(payloads(), contains('plugin:u-five'));
        expect((await s.pluginStatus()).full, isEmpty);
      });
    }

    test('在这台手机关掉的不占名额', () async {
      platform.pendingLimit = 64;
      final s = makeScheduler(platform);
      await s.setPluginOn('u-1', false);
      await s.syncPlugins([_daily('u-1', 40), _daily('u-2', 40)]);
      expect(payloads(), {'plugin:u-2'});
      expect((await s.pluginStatus()).full, isEmpty);
    });

    group('iPhone 的 64 条和任务合用', () {
      setUp(() => platform.pendingLimit = 64);
      Set<String> taskIds() => platform.pending.values.map((r) => r.taskId).toSet();

      test('插件占了 10 条，任务排最早的 54 条，插件的都还在', () async {
        final s = makeScheduler(platform);
        await s.syncPlugins([_daily('u-1', 10)]);
        await s.reschedule(_tasks(70));
        expect(taskIds(), {for (var i = 0; i < 54; i++) 't$i'});
        expect(platform.repeating, hasLength(10));
      });

      test('任务已经占满，再给插件设提醒：先让任务腾出位置，一直没有超过 64 条', () async {
        final s = makeScheduler(platform);
        await s.reschedule(_tasks(70));
        await s.syncPlugins([_daily('u-1', 10)]);
        expect(taskIds(), {for (var i = 0; i < 54; i++) 't$i'});
        expect(platform.repeating, hasLength(10));
        expect(platform.mostWaiting, 64);
      });

      test('插件的提醒少了，任务补上', () async {
        final s = makeScheduler(platform);
        await s.syncPlugins([_daily('u-1', 10)]);
        await s.reschedule(_tasks(70));
        await s.syncPlugins([]);
        expect(platform.pending, hasLength(64));
      });

      test('刚打开 App，任务列表还没取回来：放不下的先等着，不乱动任务的；取回来就一起排好', () async {
        await makeScheduler(platform).reschedule(_tasks(70));
        final s = makeScheduler(platform); // 重新打开
        await s.syncPlugins([_daily('u-1', 10)]);
        expect(platform.pending, hasLength(64));
        expect(platform.repeating, isEmpty);

        await s.reschedule(_tasks(70));
        expect(taskIds(), {for (var i = 0; i < 54; i++) 't$i'});
        expect(platform.repeating, hasLength(10));
        expect(platform.mostWaiting, 64);
      });
    });
  });
}
