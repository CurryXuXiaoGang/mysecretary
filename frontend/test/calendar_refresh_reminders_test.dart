import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final tasks = [makeTask(id: 'a'), makeTask(id: 'b')];
  late List<List<Task>> scheduled;
  late List<String> acks;
  late int calendarCalls;

  setUp(() {
    scheduled = [];
    acks = [];
    calendarCalls = 0;
  });

  CalendarNotifier build({Future<List<Task>> Function()? fetch, Future<void> Function(List<Task>)? reminders}) => CalendarNotifier(
        fetchUpcoming: fetch ?? () async => tasks,
        syncCalendar: (_) async {
          calendarCalls++;
          return true;
        },
        scheduleReminders: reminders ?? (list) async => scheduled.add(list),
        reportAck: (date, count, status) async => acks.add('$count:$status'),
      );

  test('取回成功：通知重排一次，没有日历同步，也没有同步确认', () async {
    await build().refreshReminders();

    expect(scheduled, [tasks]);
    expect(calendarCalls, 0);
    expect(acks, isEmpty);
  });

  test('取回失败：不抛错，也不重排（保留此前已安排的通知）', () async {
    await build(fetch: () async => throw Exception('没有网络')).refreshReminders();

    expect(scheduled, isEmpty);
  });

  test('重排本身抛错：不抛错', () async {
    await build(reminders: (_) async => throw Exception('调度失败')).refreshReminders();

    expect(calendarCalls, 0);
    expect(acks, isEmpty);
  });
}
