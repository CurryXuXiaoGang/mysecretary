import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/analytics/usage_events.dart';
import 'package:mysecretary/services/calendar_service.dart';
import 'support/task_fixtures.dart';
import 'support/usage_probe.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('com.example.mysecretary/calendar');
  final calls = <MethodCall>[];

  setUp(() {
    calls.clear();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call);
      return 1;
    });
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null);
  });

  String two(int n) => n.toString().padLeft(2, '0');

  test('日历事件的起止毫秒与 Task.startAt / endAt 一致', () async {
    final now = DateTime.now();
    final today = '${now.year}-${two(now.month)}-${two(now.day)}';
    final task = makeTask(periodStart: today, startTime: '23:30', endTime: '23:59');

    await CalendarService().syncTasks([task]);

    final events = (calls.single.arguments as Map)['events'] as List;
    expect(events, hasLength(1));
    expect(events.single['startMs'], task.startAt!.millisecondsSinceEpoch);
    expect(events.single['endMs'], task.endAt!.millisecondsSinceEpoch);
  });

  test('没有开始或结束时间的任务不写入日历', () async {
    final now = DateTime.now();
    final today = '${now.year}-${two(now.month)}-${two(now.day)}';

    await CalendarService().syncTasks([makeTask(periodStart: today, startTime: null)]);

    expect((calls.single.arguments as Map)['events'], isEmpty);
  });

  // 原生代码删旧事件只看到 rangeEnd 之前；写到它之后的会删不掉、越积越多
  test('范围末尾那天的任务不写', () async {
    final now = DateTime.now();
    final last = DateTime(now.year, now.month, now.day + 31);

    await CalendarService().syncTasks([makeTask(periodStart: '${last.year}-${two(last.month)}-${two(last.day)}')]);

    expect((calls.single.arguments as Map)['events'], isEmpty);
  });

  // 查有没有权限的是原生代码：iPhone 用 Xcode 直接装的，permission_handler 一律说没给
  test('不弹权限请求的同步：告诉原生代码别弹，不问 permission_handler', () async {
    const permissions = MethodChannel('flutter.baseflow.com/permissions/methods');
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(permissions, (_) async => throw StateError('不该问它'));
    addTearDown(() => messenger.setMockMethodCallHandler(permissions, null));
    expect(await CalendarService().syncTasks([], ask: false), isTrue);
    expect(await CalendarService().syncTasks([]), isTrue);
    expect([for (final c in calls) (c.arguments as Map)['ask']], [false, true]);
  });

  test('没给权限：算没写成；没弹过的，不记成用户拒绝了', () async {
    final usage = await UsageProbe.install();
    addTearDown(usage.dispose);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, (_) async => throw PlatformException(code: 'PERMISSION_DENIED'));
    expect(await CalendarService().syncTasks([], ask: false), isFalse);
    expect(usage.of(UsageEvent.permissionResult), isEmpty);
    expect(await CalendarService().syncTasks([]), isFalse);
    expect(usage.of(UsageEvent.permissionResult), [{'permission': 'calendar', 'granted': false}]);
  });
}
