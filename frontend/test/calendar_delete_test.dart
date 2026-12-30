import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final day = DateTime(2026, 12, 22);
  const dayKey = '2026-12-22';

  late List<String> deleteCalls;
  late int fetchUpcomingCalls;
  late int calendarCalls;
  late int reminderCalls;
  late int ackCalls;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    deleteCalls = [];
    fetchUpcomingCalls = 0;
    calendarCalls = 0;
    reminderCalls = 0;
    ackCalls = 0;
  });

  // 服务端那一天有 a、b、c 三条任务（b 已取消）；选中这一天之后它们都在列表里，圆点数是 2（已取消的不计）
  Future<CalendarNotifier> build({
    Future<void> Function(String)? deleteRequest,
    Future<bool> Function(List<Task>)? syncCalendar,
    List<Task>? tasks,
  }) async {
    final list = tasks ??
        [
          makeTask(id: 'a', title: 'A', periodStart: dayKey, startTime: '09:00', endTime: '10:00'),
          makeTask(id: 'b', title: 'B', periodStart: dayKey, startTime: '11:00', endTime: '12:00', status: 3),
          makeTask(id: 'c', title: 'C', periodStart: dayKey, startTime: '14:00', endTime: '15:00'),
        ];
    final notifier = CalendarNotifier(
      fetchUpcoming: () async {
        fetchUpcomingCalls++;
        return [];
      },
      syncCalendar: syncCalendar ??
          (_) async {
            calendarCalls++;
            return true;
          },
      scheduleReminders: (_) async => reminderCalls++,
      reportAck: (_, __, ___) async => ackCalls++,
      fetchDayTasks: (date) async => date == dayKey ? list : [],
      fetchMarks: (_) async => {dayKey: list.where((t) => t.status != 3).length},
      deleteRequest: deleteRequest ??
          (id) async {
            deleteCalls.add(id);
          },
    );
    await notifier.selectDate(day);
    await notifier.loadMonthMarks();
    return notifier;
  }

  List<String> ids(CalendarNotifier n) => n.state.selectedDateTasks.map((t) => t.id).toList();

  test('乐观删除：请求还没返回，任务已经从列表消失，当天圆点少一个', () async {
    final gate = Completer<void>();
    final n = await build(deleteRequest: (id) {
      deleteCalls.add(id);
      return gate.future;
    });
    expect(n.state.calendarMarks[dayKey], 2);

    final pending = n.deleteTask('a');

    expect(ids(n), ['b', 'c']);
    expect(n.state.calendarMarks[dayKey], 1);
    gate.complete();
    await pending;
    expect(deleteCalls, ['a']);
    expect(ids(n), ['b', 'c']);
  });

  test('成功之后在后台做一次完整同步（日历、提醒、确认），删除本身不等它', () async {
    final gate = Completer<bool>();
    final n = await build(syncCalendar: (_) {
      calendarCalls++;
      return gate.future;
    });

    await n.deleteTask('a'); // 同步还卡着，删除已经返回
    await pumpEventQueue();

    expect(fetchUpcomingCalls, 1);
    expect(calendarCalls, 1);
    expect(reminderCalls, 1);
    gate.complete(true);
    await pumpEventQueue();
    expect(ackCalls, 1);
  });

  test('接口失败：任务回到原来的位置，圆点还原，错误抛给调用方，不同步', () async {
    final n = await build(deleteRequest: (_) async => throw apiError(500, {'message': '服务器开小差了'}));

    await expectLater(n.deleteTask('a'), throwsA(isA<DioException>()));

    expect(ids(n), ['a', 'b', 'c']);
    expect(n.state.calendarMarks[dayKey], 2);
    await pumpEventQueue();
    expect([fetchUpcomingCalls, calendarCalls], [0, 0]);
  });

  test('删除已取消的任务：圆点不变（已取消的本来就不计）', () async {
    final n = await build();

    await n.deleteTask('b');

    expect(ids(n), ['a', 'c']);
    expect(n.state.calendarMarks[dayKey], 2);
  });

  test('当天最后一条被删除：圆点消失；失败时圆点回来', () async {
    final only = [makeTask(id: 'a', periodStart: dayKey)];
    final ok = await build(tasks: only);
    await ok.deleteTask('a');
    expect(ok.state.selectedDateTasks, isEmpty);
    expect(ok.state.calendarMarks.containsKey(dayKey), isFalse);

    final failing = await build(tasks: only, deleteRequest: (_) async => throw apiError(500, {}));
    await expectLater(failing.deleteTask('a'), throwsA(isA<DioException>()));
    expect(failing.state.calendarMarks[dayKey], 1);
    expect(ids(failing), ['a']);
  });

  test('同一条任务的删除请求还在途中，再次删除被忽略，不发第二个请求', () async {
    final gate = Completer<void>();
    final n = await build(deleteRequest: (id) {
      deleteCalls.add(id);
      return gate.future;
    });

    final first = n.deleteTask('a');
    await n.deleteTask('a');

    expect(deleteCalls, ['a']);
    gate.complete();
    await first;
  });

  test('任务不在本地列表里（比如从通知直接进的详情页）：照样发请求，不报错', () async {
    final n = await build();

    await n.deleteTask('zzz');

    expect(deleteCalls, ['zzz']);
    expect(ids(n), ['a', 'b', 'c']);
  });

  test('删除之前就去取的，删了以后才回来：不会又冒出来，圆点再取一次', () async {
    final slowDay = Completer<List<Task>>();
    final slowMarks = Completer<Map<String, int>>();
    final before = [makeTask(id: 'a', periodStart: dayKey), makeTask(id: 'c', periodStart: dayKey)];
    var marksCalls = 0;
    final n = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      deleteRequest: (_) async {},
      fetchDayTasks: (_) => slowDay.future,
      fetchMarks: (_) => marksCalls++ == 0 ? slowMarks.future : Future.value({dayKey: 1}),
    );
    unawaited(n.selectDate(day));
    unawaited(n.loadMonthMarks());
    await n.deleteTask('a');
    slowDay.complete(before);
    slowMarks.complete({dayKey: 2});
    await pumpEventQueue();
    expect(ids(n), ['c']);
    expect([n.state.calendarMarks[dayKey], marksCalls], [1, 2]);
  });

  test('删除还在路上时取回来的：不会又冒出来；没删成的，回到列表里，也只有一份', () async {
    final gate = Completer<void>();
    final n = await build(deleteRequest: (_) => gate.future);
    final pending = expectLater(n.deleteTask('a'), throwsA(isA<DioException>()));
    await n.loadDateTasks(day);
    expect(ids(n), ['b', 'c']);
    gate.completeError(apiError(500, {}));
    await pending;
    expect(ids(n), ['a', 'b', 'c']);
    await n.loadDateTasks(day);
    expect(ids(n), ['a', 'b', 'c']);
  });

  test('同步失败（比如没有日历权限）：任务仍然是已删除，不抛错', () async {
    final n = await build(syncCalendar: (_) async => throw Exception('PERMISSION_DENIED'));

    await n.deleteTask('a');
    await pumpEventQueue();

    expect(ids(n), ['b', 'c']);
  });
}
