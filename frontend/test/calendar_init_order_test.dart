import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/calendar_provider.dart';

void main() {
  test('打开日历页：当天的任务和圆点取回来以后才开始同步', () async {
    final day = Completer<void>();
    final log = <String>[];
    final notifier = CalendarNotifier(
      fetchDayTasks: (_) async {
        await day.future;
        log.add('day');
        return [];
      },
      fetchMarks: (_) async {
        log.add('marks');
        return {};
      },
      fetchUpcoming: () async {
        log.add('sync');
        return [];
      },
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
    );

    final done = notifier.init();
    await pumpEventQueue();
    expect(log, ['marks']);
    day.complete();
    await done;

    expect(log, ['marks', 'day', 'sync']);
  });
}
