import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/task_reminder/local_notifications_platform.dart';

/// 通知库和手机之间的通道
const _channel = MethodChannel('dexterous.com/flutter/local_notifications');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final calls = <MethodCall>[];
  Object? answer;

  LocalNotificationsPlatform on(TargetPlatform os) {
    debugDefaultTargetPlatformOverride = os;
    if (os == TargetPlatform.android) AndroidFlutterLocalNotificationsPlugin.registerWith();
    if (os == TargetPlatform.iOS) IOSFlutterLocalNotificationsPlugin.registerWith();
    return LocalNotificationsPlatform();
  }

  setUp(() {
    calls.clear();
    answer = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_channel, (call) async {
      calls.add(call);
      return call.method == 'initialize' ? true : answer;
    });
  });

  tearDown(() {
    debugDefaultTargetPlatformOverride = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_channel, null);
  });

  Future<Map<Object?, Object?>> repeat(TargetPlatform os, {bool weekly = false, bool exact = true}) async {
    await on(os).repeat(
      id: 7,
      title: '下班三问',
      body: '满意的一件事？\n卡住的地方？\n明天先做什么？',
      payload: 'plugin:u-1',
      first: DateTime(2026, 12, 28, 17, 30),
      weekly: weekly,
      timezone: 'Asia/Shanghai',
      exact: exact,
    );
    final call = calls.singleWhere((c) => c.method == 'zonedSchedule');
    return call.arguments as Map<Object?, Object?>;
  }

  for (final os in [TargetPlatform.android, TargetPlatform.iOS]) {
    group('${os.name} 上的插件提醒', () {
      test('标题、正文、payload 都带上', () async {
        final args = await repeat(os);
        expect([args['id'], args['title'], args['payload']], [7, '下班三问', 'plugin:u-1']);
        expect(args['body'], '满意的一件事？\n卡住的地方？\n明天先做什么？');
      });

      test('每天的按几点几分重复，每周的还看是星期几', () async {
        expect((await repeat(os))['matchDateTimeComponents'], DateTimeComponents.time.index);
        calls.clear();
        expect((await repeat(os, weekly: true))['matchDateTimeComponents'], DateTimeComponents.dayOfWeekAndTime.index);
      });

      test('时区交给系统的是名字，第一次的时刻按这台手机当天的偏移算', () async {
        final args = await repeat(os);
        expect(args['timeZoneName'], 'Asia/Shanghai');
        expect(args['scheduledDateTime'], '2026-12-28T17:30:00');
        final first = DateTime.parse(args['scheduledDateTimeISO8601'] as String);
        expect(first.isAtSameMomentAs(DateTime(2026, 12, 28, 17, 30)), isTrue);
      });
    });
  }

  test('Android：用单独的渠道，几行的话展开看得全', () async {
    final android = (await repeat(TargetPlatform.android))['platformSpecifics'] as Map<Object?, Object?>;
    expect([android['channelId'], android['channelName']], ['plugin_reminder', '插件提醒']);
    expect(android['style'], AndroidNotificationStyle.bigText.index);
    expect((android['styleInformation'] as Map)['bigText'], '满意的一件事？\n卡住的地方？\n明天先做什么？');
    expect(android['scheduleMode'], 'exactAllowWhileIdle');
  });

  test('Android：没有精确闹钟时照样排，用不精确的方式', () async {
    final android = (await repeat(TargetPlatform.android, exact: false))['platformSpecifics'] as Map<Object?, Object?>;
    expect(android['scheduleMode'], 'inexactAllowWhileIdle');
  });

  test('Android：启动时建好两个渠道，换语言时两个一起改名', () async {
    final platform = on(TargetPlatform.android);
    Iterable<Object?> channels() => calls
        .where((c) => c.method == 'createNotificationChannel')
        .map((c) => [(c.arguments as Map)['id'], (c.arguments as Map)['name']]);

    await platform.init(onTap: (_) {});
    expect(channels(), [
      ['task_reminder', '任务提醒'],
      ['plugin_reminder', '插件提醒'],
    ]);

    calls.clear();
    await platform.updateChannelNames(tasks: 'Task reminders', plugins: 'Plugin reminders');
    expect(channels(), [
      ['task_reminder', 'Task reminders'],
      ['plugin_reminder', 'Plugin reminders'],
    ]);
  });

  test('待响列表带上 payload，没有的当空字符串', () async {
    final platform = on(TargetPlatform.android);
    answer = [
      {'id': 1, 'title': '写周报', 'body': null, 'payload': 'task-1'},
      {'id': 2, 'title': '体重记录', 'body': '今天体重多少？', 'payload': 'plugin:u-1'},
      {'id': 3, 'title': '旧的', 'body': null, 'payload': null},
    ];
    expect(await platform.pendingPayloads(), {1: 'task-1', 2: 'plugin:u-1', 3: ''});
  });
}
