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
  final day = DateTime(2026, 12, 20);
  final upcoming = [makeTask(id: 'up')];
  late FakeHttp http;
  late List<(String, bool)> calls;
  late List<List<Task>> scheduled;
  late List<String> acks;
  late int calendarCalls;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
    calls = [];
    scheduled = [];
    acks = [];
    calendarCalls = 0;
  });

  // 服务端只有一条任务 t1（未完成），选中 day 之后它出现在 day 的列表里
  Future<CalendarNotifier> build({Future<Task> Function(String, bool)? setCompletion, Future<List<Task>> Function()? fetch}) async {
    http.body = {
      'tasks': [taskToJson(makeTask(id: 't1'))],
      'marks': {},
    };
    final notifier = CalendarNotifier(
      fetchUpcoming: fetch ?? () async => upcoming,
      syncCalendar: (_) async {
        calendarCalls++;
        return true;
      },
      scheduleReminders: (list) async => scheduled.add(list),
      reportAck: (date, count, status) async => acks.add('$count:$status'),
      setCompletion: setCompletion ??
          (id, done) async {
            calls.add((id, done));
            return makeTask(id: id, status: done ? 2 : 1);
          },
    );
    await notifier.selectDate(day);
    return notifier;
  }

  int statusOf(CalendarNotifier n, String id) => n.state.selectedDateTasks.firstWhere((t) => t.id == id).status;

  test('乐观更新：接口还没返回，列表里的状态已经变了', () async {
    final gate = Completer<Task>();
    final n = await build(setCompletion: (id, done) {
      calls.add((id, done));
      return gate.future;
    });

    final pending = n.setTaskCompleted('t1', true);

    expect(statusOf(n, 't1'), 2);
    gate.complete(makeTask(id: 't1', status: 2));
    await pending;
    expect(statusOf(n, 't1'), 2);
    expect(calls, [('t1', true)]);
  });

  test('取消勾选：目标状态为未完成，列表回到 1', () async {
    final n = await build();
    await n.setTaskCompleted('t1', true);

    await n.setTaskCompleted('t1', false);

    expect(statusOf(n, 't1'), 1);
    expect(calls, [('t1', true), ('t1', false)]);
  });

  test('接口失败：状态还原，错误抛给调用方，不重排通知', () async {
    final n = await build(setCompletion: (_, __) async => throw apiError(400, {'message': '该任务不能勾选完成'}));

    await expectLater(n.setTaskCompleted('t1', true), throwsA(isA<DioException>()));

    expect(statusOf(n, 't1'), 1);
    expect(scheduled, isEmpty);
  });

  test('同一任务请求在途时再次点击被忽略，不会发出第二个请求', () async {
    final gate = Completer<Task>();
    final n = await build(setCompletion: (id, done) {
      calls.add((id, done));
      return gate.future;
    });

    final first = n.setTaskCompleted('t1', true);
    await n.setTaskCompleted('t1', false);

    expect(calls, [('t1', true)]);
    expect(statusOf(n, 't1'), 2);
    gate.complete(makeTask(id: 't1', status: 2));
    await first;
  });

  test('成功后重排一次通知，用刚取回的列表；没有日历同步，也没有同步确认', () async {
    final n = await build();

    await n.setTaskCompleted('t1', true);
    await pumpEventQueue();

    expect(scheduled, [upcoming]);
    expect(calendarCalls, 0);
    expect(acks, isEmpty);
  });

  test('通知重排还没结束时，setTaskCompleted 已经返回；重排结束后才安排通知', () async {
    final gate = Completer<List<Task>>();
    final n = await build(fetch: () => gate.future);

    await n.setTaskCompleted('t1', true).timeout(const Duration(milliseconds: 500));

    expect(statusOf(n, 't1'), 2);
    expect(scheduled, isEmpty);
    gate.complete(upcoming);
    await pumpEventQueue();
    expect(scheduled, [upcoming]);
  });

  test('取回 upcoming 失败：勾选仍然成功，不抛错', () async {
    final n = await build(fetch: () async => throw Exception('没有网络'));

    await n.setTaskCompleted('t1', true);
    await pumpEventQueue();

    expect(statusOf(n, 't1'), 2);
    expect(scheduled, isEmpty);
  });

  test('任务不在内存列表里（例如从通知直接进详情）：不报错，请求照常发出', () async {
    final n = await build();

    await n.setTaskCompleted('zzz', true);

    expect(calls, [('zzz', true)]);
    expect(statusOf(n, 't1'), 1);
  });

  test('同一任务出现在多个日期列表里：都被更新', () async {
    final n = await build();
    await n.selectDate(DateTime(2026, 12, 21));

    await n.setTaskCompleted('t1', true);

    expect(n.state.tasksByDate.length, 2);
    expect(n.state.tasksByDate.values.every((list) => list.single.status == 2), isTrue);
  });

  test('在途期间列表被重新加载（服务端还是旧状态）：勾不弹回去，成功后也还是勾着', () async {
    final gate = Completer<Task>();
    final n = await build(setCompletion: (id, done) {
      calls.add((id, done));
      return gate.future;
    });

    final pending = n.setTaskCompleted('t1', true);
    await n.loadDateTasks(day);
    expect(statusOf(n, 't1'), 2);

    gate.complete(makeTask(id: 't1', status: 2));
    await pending;

    expect(statusOf(n, 't1'), 2);
  });

  test('勾选之前就去取的，勾完了才回来：是旧的，勾还在；勾完以后再取的，以服务端为准', () async {
    final slow = Completer<List<Task>>();
    var first = true;
    final n = CalendarNotifier(
      fetchUpcoming: () async => [],
      scheduleReminders: (_) async {},
      setCompletion: (id, _) async => makeTask(id: id, status: 2),
      fetchDayTasks: (_) {
        if (!first) return Future.value([makeTask(id: 't1')]); // 又在电脑上取消勾选了
        first = false;
        return slow.future;
      },
    );
    unawaited(n.selectDate(day));
    await n.setTaskCompleted('t1', true);
    slow.complete([makeTask(id: 't1')]);
    await pumpEventQueue();
    expect(statusOf(n, 't1'), 2);

    await n.loadDateTasks(day);
    expect(statusOf(n, 't1'), 1);
  });

  test('没勾上的：之后取回来的照服务端的', () async {
    final n = await build(setCompletion: (_, __) async => throw apiError(400, {'message': '该任务不能勾选完成'}));
    await expectLater(n.setTaskCompleted('t1', true), throwsA(isA<DioException>()));
    await n.loadDateTasks(day);
    expect(statusOf(n, 't1'), 1);
  });
}
