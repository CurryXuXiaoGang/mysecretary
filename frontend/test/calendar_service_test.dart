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
}
