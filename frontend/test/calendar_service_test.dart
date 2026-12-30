import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/calendar_service.dart';
import 'support/task_fixtures.dart';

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

  group('不弹权限请求的同步', () {
    const permissions = MethodChannel('flutter.baseflow.com/permissions/methods');
    for (final (os, asked) in [(TargetPlatform.iOS, 37), (TargetPlatform.android, 37)]) { // 37 是读和写都要
      test('$os：先看有没有权限，没有就不叫系统日历；有才写', () async {
        debugDefaultTargetPlatformOverride = os;
        addTearDown(() => debugDefaultTargetPlatformOverride = null);
        var granted = 0;
        final checked = <MethodCall>[];
        final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
        messenger.setMockMethodCallHandler(permissions, (call) async {
          checked.add(call);
          return granted;
        });
        addTearDown(() => messenger.setMockMethodCallHandler(permissions, null));

        expect(await CalendarService().syncTasks([], ask: false), isFalse);
        expect(calls, isEmpty);
        granted = 1;
        expect(await CalendarService().syncTasks([], ask: false), isTrue);
        expect(calls.single.method, 'syncEvents');
        expect({for (final c in checked) (c.method, c.arguments)}, {('checkPermissionStatus', asked)});
      });
    }
  });
}
