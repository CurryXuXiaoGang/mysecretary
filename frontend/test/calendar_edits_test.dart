import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/task_fixtures.dart';

/// 勾选、删除、去取，几件事同时在路上：不管谁先回来，最后都和服务端一致
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final day = DateTime(2026, 12, 22);
  const dayKey = '2026-12-22';

  late List<Task> server; // 服务端现在的
  late Map<String, Completer<void>> gates; // 有的话，这个请求等它；completeError 就是没办成
  late List<String> log; // 写系统日历、排提醒，各用的是哪几条
  late int marksAsked;
  late CalendarNotifier n;

  setUp(() {
    server = [for (final id in ['a', 'b']) makeTask(id: id, periodStart: dayKey)];
    gates = {};
    log = [];
    marksAsked = 0;
    Future<T> answer<T>(String what, T Function() result) async {
      final now = result(); // 服务端收到请求那一刻的
      await gates.remove(what)?.future;
      return now;
    }

    String names(List<Task> tasks) => [for (final t in tasks) t.isCompleted ? '${t.id}√' : t.id].join();
    n = CalendarNotifier(
      now: () => day,
      fetchDayTasks: (_) => answer('取', () => [...server]),
      fetchUpcoming: () => answer('同步', () => [...server]),
      fetchMarks: (month) {
        marksAsked++;
        return answer('圆点', () => month == '2027-01' ? {'2027-01-05': 1} : {if (server.isNotEmpty) dayKey: server.length});
      },
      // 等到放行才在服务端办
      setCompletion: (id, done) async {
        await gates['勾']?.future;
        server = [for (final t in server) t.id == id ? t.copyWith(status: done ? 2 : 1) : t];
        return makeTask(id: id);
      },
      deleteRequest: (id) async {
        await gates['删']?.future;
        server = [for (final t in server) if (t.id != id) t];
      },
      syncCalendar: (tasks) async {
        log.add('日历 ${names(tasks)}');
        return true;
      },
      scheduleReminders: (tasks) async => log.add('提醒 ${names(tasks)}'),
      reportAck: (_, __, ___) async => log.add('上报'),
    );
  });

  Completer<void> hold(String what) {
    final gate = gates[what] = Completer<void>();
    gate.future.ignore(); // 先说好没办成、请求后到的
    return gate;
  }
  /// 页面上看到的：勾着的带 √
  String seen() => [for (final t in n.state.selectedDateTasks) t.isCompleted ? '${t.id}√' : t.id].join();
  int? dots() => n.state.calendarMarks[dayKey];
  Future<void> fails(Future<void> what) => expectLater(what, throwsA(isA<DioException>()));

  group('没办成的，页面回到服务端的样子', () {
    test('列表还没取回来就在详情页删除，途中取回来，最后没删成：任务还在', () async {
      final fetching = hold('取'), deleting = hold('删');
      unawaited(n.selectDate(day));
      final done = fails(n.deleteTask('a'));
      fetching.complete();
      await pumpEventQueue();
      expect(seen(), 'b');
      deleting.completeError(apiError(500, {}));
      await done;
      expect(seen(), 'ab');
    });

    test('换成勾选也一样：没勾上的不勾着', () async {
      final fetching = hold('取'), checking = hold('勾');
      unawaited(n.selectDate(day));
      final done = fails(n.setTaskCompleted('a', true));
      fetching.complete();
      await pumpEventQueue();
      expect(seen(), 'a√b');
      checking.completeError(apiError(500, {}));
      await done;
      expect(seen(), 'ab');
    });

    test('勾上了，再取消没成功；更早去取的这时才回来：还勾着', () async {
      await n.selectDate(day);
      final fetching = hold('取');
      unawaited(n.loadDateTasks(day));
      await n.setTaskCompleted('a', true);
      hold('勾').completeError(apiError(500, {}));
      await fails(n.setTaskCompleted('a', false));
      expect(seen(), 'a√b');
      fetching.complete();
      await pumpEventQueue();
      expect(seen(), 'a√b');
    });
  });

  group('同一条，勾选和删除同时在路上', () {
    test('没删成，途中取回来一次旧样子，勾选后来成功：勾着', () async {
      await n.selectDate(day);
      final checking = hold('勾');
      final checked = n.setTaskCompleted('a', true);
      hold('删').completeError(apiError(500, {}));
      await fails(n.deleteTask('a'));
      await n.loadDateTasks(day);
      expect(seen(), 'a√b');
      checking.complete();
      await checked;
      expect(seen(), 'a√b');
    });

    test('勾选先办完，途中取回来一次，删除后来成功：没有它', () async {
      await n.selectDate(day);
      final checking = hold('勾'), deleting = hold('删');
      final checked = n.setTaskCompleted('a', true), deleted = n.deleteTask('a');
      checking.complete();
      await checked;
      await n.loadDateTasks(day);
      expect(seen(), 'b');
      deleting.complete();
      await deleted;
      expect(seen(), 'b');
    });
  });

  group('圆点', () {
    setUp(() async {
      await n.selectDate(day);
      await n.loadMonthMarks();
    });

    test('删除还没办完时又去取、先回来了：删完再取一次，不留着旧的', () async {
      server = [server.first];
      await n.loadMonthMarks();
      final deleting = hold('删');
      final deleted = n.deleteTask('a');
      expect(dots(), isNull);
      unawaited(n.loadMonthMarks()); // 服务端还没删，这份里还算着它
      await pumpEventQueue();
      expect(dots(), isNull);
      deleting.complete();
      await deleted;
      await pumpEventQueue();
      expect(dots(), isNull);
    });

    test('删的时候还没取到过，途中取回来，最后没删成：圆点在', () async {
      final fresh = n.state.calendarMarks;
      n = CalendarNotifier(
        fetchDayTasks: (_) async => server,
        fetchMarks: (_) async => fresh,
        deleteRequest: (_) => gates['删']!.future,
      );
      await n.selectDate(day);
      final deleting = hold('删');
      final done = fails(n.deleteTask('a'));
      unawaited(n.loadMonthMarks());
      await pumpEventQueue();
      deleting.completeError(apiError(500, {}));
      await done;
      await pumpEventQueue();
      expect(dots(), 2);
    });

    test('删除还没办完就翻到别的月：那个月的圆点马上出来，不用等', () async {
      hold('删');
      unawaited(n.deleteTask('a'));
      unawaited(n.loadMonthMarks(month: DateTime(2027, 1)));
      await pumpEventQueue();
      expect(n.state.calendarMarks['2027-01-05'], 1);
    });

    test('同一天先后删两条，前一条没删成：剩一个', () async {
      final deleting = hold('删');
      final first = fails(n.deleteTask('a'));
      gates.remove('删');
      await n.deleteTask('b');
      expect(dots(), isNull);
      deleting.completeError(apiError(500, {}));
      await first;
      expect([seen(), dots()], ['a', 1]);
    });
  });

  group('同步系统日历和排提醒，各看各的先后', () {
    test('删掉一条以后的同步还没回来，又勾了一条、提醒先排好了：系统日历照样写，提醒不用旧的', () async {
      await n.selectDate(day);
      final syncing = hold('同步');
      await n.deleteTask('b');
      await n.setTaskCompleted('a', true);
      await pumpEventQueue();
      expect(log, ['提醒 a√']);
      syncing.complete();
      await pumpEventQueue();
      expect(log, ['提醒 a√', '日历 a√', '上报']);
    });

    test('删除之前发出的同步晚回来：删掉的不写进系统日历，也不排提醒', () async {
      final syncing = hold('同步');
      final synced = n.syncTodayIfNeeded();
      hold('同步').completeError(apiError(500, {})); // 删完以后的那次没取到
      await n.deleteTask('b');
      await pumpEventQueue();
      expect(log, isEmpty);
      syncing.complete();
      await synced;
      expect(log, ['提醒 a', '日历 a', '上报']);
    });

    test('还在删的时候同步：照服务端的写，最后没删成的，系统日历里还在', () async {
      await n.selectDate(day);
      final deleting = hold('删');
      final done = fails(n.deleteTask('b'));
      await n.syncToday();
      deleting.completeError(apiError(500, {}));
      await done;
      await pumpEventQueue();
      expect(log, ['提醒 ab', '日历 ab', '上报']);
      expect(seen(), 'ab');
    });
  });

  test('点了「重试」还在取，更早那次没取到的才回来：先不写原因', () async {
    final slow = hold('取');
    unawaited(n.loadDateTasks(day));
    final retrying = hold('取');
    unawaited(n.retry());
    slow.completeError(apiError(503, {}));
    await pumpEventQueue();
    expect([n.state.error, n.state.selectedDateLoaded], [null, false]);
    retrying.completeError(apiError(503, {}));
    await pumpEventQueue();
    expect(n.state.error, isNotNull);
  });

  test('办的途中换了人：没办成的只把原来的错误抛出去', () async {
    await n.selectDate(day);
    final checking = hold('勾'), deleting = hold('删');
    final done = [fails(n.setTaskCompleted('a', true)), fails(n.deleteTask('b'))];
    n.dispose();
    checking.completeError(apiError(500, {}));
    deleting.completeError(apiError(500, {}));
    await Future.wait(done);
    expect(marksAsked, 0);
  });
}
