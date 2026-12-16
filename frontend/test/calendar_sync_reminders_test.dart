import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final tasks = [makeTask(id: 'a'), makeTask(id: 'b', startTime: null)];
  late List<List<Task>> scheduled;
  late List<String> acks;

  setUp(() {
    scheduled = [];
    acks = [];
  });

  CalendarNotifier build({
    Future<List<Task>> Function()? fetch,
    Future<bool> Function(List<Task>)? calendar,
    Future<void> Function(List<Task>)? reminders,
  }) =>
      CalendarNotifier(
        fetchUpcoming: fetch ?? () async => tasks,
        syncCalendar: calendar ?? (_) async => true,
        scheduleReminders: reminders ?? (list) async => scheduled.add(list),
        reportAck: (date, count, status) async => acks.add('$count:$status'),
      );

  test('日历和通知都成功：返回有时间的任务数，上报 ack，通知调度被调用一次', () async {
    final count = await build().syncToday();

    expect(count, 1);
    expect(acks, ['1:1']);
    expect(scheduled, [tasks]);
  });

  test('用户拒绝日历权限（同步返回 false）：通知照常调度，不上报 ack', () async {
    final count = await build(calendar: (_) async => false).syncToday();

    expect(count, -1);
    expect(acks, isEmpty);
    expect(scheduled, [tasks]);
  });

  test('日历同步抛异常：通知仍然被调度', () async {
    final notifier = build(calendar: (_) async => throw StateError('日历炸了'));

    await expectLater(notifier.syncToday(), throwsStateError);

    expect(scheduled, [tasks]);
  });

  test('通知调度抛异常：不影响日历同步的结果和 ack 上报', () async {
    final count = await build(reminders: (_) async => throw StateError('通知炸了')).syncToday();

    expect(count, 1);
    expect(acks, ['1:1']);
  });

  test('取任务列表失败：日历和通知都不动，已排的通知原样保留', () async {
    SharedPreferences.setMockInitialValues({ReminderPreference.key: true});
    final platform = FakeReminderPlatform();
    final scheduler = makeScheduler(platform);
    await scheduler.reschedule([makeTask(id: 'a')]);
    expect(platform.pending, hasLength(1));

    var calendarCalls = 0;
    final notifier = build(
      fetch: () async => throw Exception('没有网络'),
      calendar: (_) async {
        calendarCalls++;
        return true;
      },
      reminders: scheduler.reschedule,
    );
    await expectLater(notifier.syncToday(), throwsException);

    expect(calendarCalls, 0);
    expect(platform.pending, hasLength(1));
    expect(platform.cancelCalls, isEmpty);
  });
}
