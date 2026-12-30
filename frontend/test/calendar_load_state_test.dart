import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/auth_fakes.dart';
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

const _offline = '网络连接失败，请检查网络后重试';

DioException noNetwork() => DioException.connectionError(requestOptions: RequestOptions(path: '/tasks'), reason: 'offline');

String key(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final tomorrow = DateTime(now.year, now.month, now.day + 1);

  late Map<String, List<Task>> server; // 每天的任务
  late Map<String, int> marks;
  late bool dayDown, marksDown, upcomingDown;
  late int synced;

  setUp(() {
    server = {
      key(today): [makeTask(id: 'a', periodStart: key(today))],
      key(tomorrow): [makeTask(id: 'b', periodStart: key(tomorrow))],
    };
    marks = {key(today): 1};
    dayDown = marksDown = upcomingDown = false;
    synced = 0;
  });

  CalendarNotifier build({Future<List<Task>> Function(String date)? fetchDayTasks}) => CalendarNotifier(
        fetchUpcoming: () async {
          if (upcomingDown) throw noNetwork();
          return [for (final list in server.values) ...list.where((t) => !t.isCancelled)];
        },
        syncCalendar: (_) async {
          synced++;
          return true;
        },
        scheduleReminders: (_) async {},
        reportAck: (_, __, ___) async {},
        fetchDayTasks: fetchDayTasks ?? (date) async => dayDown ? throw noNetwork() : [...?server[date]],
        fetchMarks: (_) async => marksDown ? throw noNetwork() : marks,
      );

  List<String> ids(CalendarNotifier n) => [for (final t in n.state.selectedDateTasks) t.id];

  test('还没取回来：不算取到，也没有原因；取到了、这天真的没有：算取到', () async {
    final gate = Completer<List<Task>>();
    final n = build(fetchDayTasks: (_) => gate.future);
    unawaited(n.selectDate(today));
    expect([n.state.selectedDateLoaded, n.state.error], [false, null]);
    gate.complete([]);
    await pumpEventQueue();
    expect([n.state.selectedDateLoaded, n.state.error, ids(n)], [true, null, []]);
  });

  test('没取到：写原因，不算取到；重试时先收起原因，取到以后任务和圆点都有', () async {
    dayDown = marksDown = upcomingDown = true;
    final n = build();
    await n.init();
    expect([n.state.selectedDateLoaded, n.state.error, n.state.calendarMarks], [false, _offline, {}]);

    dayDown = marksDown = false;
    final again = n.retry();
    expect([n.state.selectedDateLoaded, n.state.error], [false, null]);
    await again;
    expect([ids(n), n.state.error, n.state.calendarMarks], [['a'], null, marks]);
  });

  test('重试时取的是月历正显示的那个月的圆点', () async {
    final asked = <String>[];
    final n = CalendarNotifier(fetchDayTasks: (_) async => [], fetchMarks: (month) async {
      asked.add(month);
      return {};
    });
    await n.retry(marksMonth: DateTime(2027, 3, 1));
    expect(asked, ['2027-03']);
  });

  test('任务、圆点、同步各取各的：一个失败，另外两个照做', () async {
    marksDown = true;
    final noMarks = build();
    await noMarks.init();
    expect([ids(noMarks), noMarks.state.error, synced], [['a'], null, 1]);

    marksDown = false;
    dayDown = true;
    final noTasks = build();
    await noTasks.init();
    expect([noTasks.state.error, noTasks.state.calendarMarks, synced], [_offline, marks, 2]);

    dayDown = false;
    upcomingDown = true;
    final noSync = build();
    await noSync.init();
    expect([ids(noSync), noSync.state.error, noSync.state.calendarMarks, synced], [['a'], null, marks, 2]);
  });

  test('翻月时圆点没取到：不抛错，原来的圆点还在', () async {
    final n = build();
    await n.loadMonthMarks();
    marksDown = true;
    await n.loadMonthMarks();
    expect(n.state.calendarMarks, marks);
  });

  test('Scenario 点另一天时断了网：明天写原因，点回今天任务还在', () async {
    final n = build();
    await n.selectDate(today);
    dayDown = true;
    await n.selectDate(tomorrow);
    expect([ids(n), n.state.selectedDateLoaded, n.state.error], [[], false, _offline]);

    final back = n.selectDate(today);
    expect([ids(n), n.state.error], [['a'], null]); // 点回来的一刻，明天的原因已经收起
    await back;
    expect([ids(n), n.state.error], [['a'], _offline]);
  });

  test('先点的明天很慢、最后没取到，人已经回到今天：今天不写明天的原因；取到了的记在明天名下', () async {
    final slow = [Completer<List<Task>>(), Completer<List<Task>>(), Completer<List<Task>>()];
    var tries = 0;
    final n = build(fetchDayTasks: (date) => date == key(tomorrow) ? slow[tries++].future : Future.value(server[date]));
    unawaited(n.selectDate(tomorrow));
    await n.selectDate(today);
    slow[0].completeError(noNetwork());
    await pumpEventQueue();
    expect([ids(n), n.state.error], [['a'], null]);

    unawaited(n.selectDate(tomorrow));
    await n.selectDate(today);
    slow[1].complete(server[key(tomorrow)]);
    await pumpEventQueue();
    expect(ids(n), ['a']);
    unawaited(n.selectDate(tomorrow)); // 这一次还没回来，先看到上次取到的
    expect(ids(n), ['b']);
  });

  test('自动重取没取到：有旧内容的不提示；取到了，写着的原因收起来', () async {
    final n = build();
    await n.selectDate(today);
    dayDown = true;
    await n.refreshSelectedDay();
    expect([ids(n), n.state.error], [['a'], null]);

    await n.selectDate(today);
    expect(n.state.error, _offline);
    await n.refreshSelectedDay();
    expect(n.state.error, _offline); // 还是没取到：原来写着的留着
    dayDown = false;
    server[key(today)] = [];
    await n.refreshSelectedDay();
    expect([ids(n), n.state.error, n.state.selectedDateLoaded], [[], null, true]);
  });

  test('自动重取没取到，而这天从来没取到过：写原因，不能一直转圈', () async {
    dayDown = true;
    final n = build();
    await n.refreshSelectedDay();
    expect([n.state.selectedDateLoaded, n.state.error], [false, _offline]);
  });

  test('同一天先后取了两次，先取的晚到：是旧的，不用；圆点、今后 30 天也一样', () async {
    final days = [Completer<List<Task>>(), Completer<List<Task>>()];
    final months = [Completer<Map<String, int>>(), Completer<Map<String, int>>()];
    final coming = [Completer<List<Task>>(), Completer<List<Task>>()];
    var d = 0, m = 0, c = 0;
    final written = <String>[];
    final n = CalendarNotifier(
      fetchDayTasks: (_) => days[d++].future,
      fetchMarks: (_) => months[m++].future,
      fetchUpcoming: () => coming[c++].future,
      syncCalendar: (tasks) async {
        written.addAll(tasks.map((t) => t.id));
        return true;
      },
      scheduleReminders: (tasks) async => written.addAll(tasks.map((t) => '提醒 ${t.id}')),
      reportAck: (_, __, ___) async {},
    );
    for (var i = 0; i < 2; i++) {
      unawaited(n.loadDateTasks(today));
      unawaited(n.loadMonthMarks());
      unawaited(n.syncTodayIfNeeded());
    }
    for (final i in [1, 0]) {
      days[i].complete([makeTask(id: '第 $i 次')]);
      months[i].complete({key(today): i});
      coming[i].complete([makeTask(id: '第 $i 次')]);
      await pumpEventQueue();
    }
    expect([ids(n), n.state.calendarMarks, written], [['第 1 次'], {key(today): 1}, ['提醒 第 1 次', '第 1 次']]);
  });

  test('先取的没取到、晚到：后取的已经有了，不写原因', () async {
    final days = [Completer<List<Task>>(), Completer<List<Task>>()];
    var d = 0;
    final n = build(fetchDayTasks: (_) => days[d++].future);
    unawaited(n.loadDateTasks(today));
    unawaited(n.loadDateTasks(today));
    days[1].complete([]);
    await pumpEventQueue();
    days[0].completeError(noNetwork());
    await pumpEventQueue();
    expect([n.state.error, n.state.selectedDateLoaded], [null, true]);
  });

  test('聊天页打开、回复结束：同步的时候把今天的也取好，已取消的也在；没取到不抛错', () async {
    server[key(today)]!.add(makeTask(id: '取消的', periodStart: key(today), status: 3));
    final n = build();
    await n.syncFromChat();
    expect([ids(n), synced], [['a', '取消的'], 1]);
    dayDown = upcomingDown = true;
    await n.syncFromChat();
    expect([ids(n), n.state.error], [['a', '取消的'], null]);
  });

  group('过了零点', () {
    late DateTime clock;
    CalendarNotifier at(DateTime start) {
      clock = start;
      return CalendarNotifier(
        now: () => clock,
        fetchUpcoming: () async => [],
        syncCalendarIfAllowed: (_) async => false,
        syncCalendar: (_) async => false,
        scheduleReminders: (_) async {},
        fetchDayTasks: (_) async => [],
        fetchMarks: (_) async => {},
      );
    }

    test('选中「今天」的，切回来、再打开日历页都跟到新的今天', () async {
      for (final back in <Future<void> Function(CalendarNotifier)>[(n) => n.comeBack(), (n) => n.init()]) {
        final n = at(DateTime(2026, 12, 31, 22));
        await n.init();
        clock = DateTime(2027, 1, 1, 8);
        await back(n);
        expect(key(n.state.selectedDate), '2027-01-01');
      }
    });

    test('选中别的日子的不动；当天再切回来也不动', () async {
      final n = at(DateTime(2026, 12, 31, 22));
      await n.selectDate(DateTime(2026, 12, 25));
      clock = DateTime(2027, 1, 1, 8);
      await n.comeBack();
      expect(key(n.state.selectedDate), '2026-12-25');
      await n.selectDate(DateTime(2026, 12, 31)); // 昨天，自己点的
      await n.comeBack();
      expect(key(n.state.selectedDate), '2026-12-31');
    });
  });

  test('切回来同步：不弹权限的那种；没写成也照样排提醒，不上报', () async {
    final log = <String>[];
    final n = CalendarNotifier(
      fetchUpcoming: () async => [makeTask()],
      syncCalendar: (_) async => throw StateError('会弹权限请求的那种'),
      syncCalendarIfAllowed: (_) async {
        log.add('看有没有权限');
        return false;
      },
      scheduleReminders: (tasks) async => log.add('排 ${tasks.length} 条提醒'),
      reportAck: (_, __, ___) async => log.add('上报'),
    );
    await n.comeBack();
    expect(log, ['排 1 条提醒', '看有没有权限']);
  });

  test('换了人：上一个人的任务不留着', () async {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()
      ..body = {
        'tasks': [taskToJson(makeTask(id: 'a', periodStart: key(today)))],
        'marks': <String, int>{},
      });
    final auth = LoggedInAuth();
    final container = ProviderContainer(overrides: [authProvider.overrideWith((_) => auth)]);
    addTearDown(container.dispose);
    await container.read(calendarProvider.notifier).selectDate(today);
    expect(container.read(calendarProvider).selectedDateTasks, hasLength(1));
    // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
    auth.state = AuthState(user: testAccountUser(id: '2'));
    expect(container.read(calendarProvider).tasksByDate, isEmpty);
  });

  test('取的途中换了人：晚到的不写进去，也不报错', () async {
    final gate = Completer<List<Task>>();
    final n = CalendarNotifier(
      fetchDayTasks: (_) => gate.future,
      fetchMarks: (_) async {
        await gate.future;
        return {};
      },
      fetchUpcoming: () => gate.future,
      syncCalendar: (_) async {
        synced++;
        return true;
      },
      scheduleReminders: (_) async => synced++,
      reportAck: (_, __, ___) async {},
    );
    final all = Future.wait([n.selectDate(today), n.loadMonthMarks(), n.syncToday(), n.refreshReminders()]);
    n.dispose();
    gate.complete([]);
    await all;
    expect(synced, 0); // 系统日历和提醒也不动
  });
}
