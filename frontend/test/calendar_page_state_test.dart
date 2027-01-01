import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:table_calendar/table_calendar.dart';
import 'support/auth_fakes.dart';
import 'support/chat_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

const _offline = '网络连接失败，请检查网络后重试';

String key(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

void main() {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);

  late List<Task> tasks;
  late bool down;
  late Completer<void>? gate; // 不为空时，取任务的先等着
  late List<String> marksAsked;
  late int daysAsked;
  late LoggedInAuth auth;
  late ProviderContainer container;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    tasks = [makeTask(id: 'a', title: '开会', periodStart: key(today))];
    down = false;
    gate = null;
    marksAsked = [];
    daysAsked = 0;
    auth = LoggedInAuth();
  });

  Never noNetwork() => throw DioException.connectionError(requestOptions: RequestOptions(path: '/tasks'), reason: 'offline');

  Future<void> run(WidgetTester tester) async {
    for (var i = 0; i < 6; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
  }

  Future<void> open(WidgetTester tester, {Size size = const Size(402, 1100)}) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((_) => auth),
        // 和真的一样：换了人就从零开始
        chatProvider.overrideWith((ref) => FakeChatNotifier(
            ChatState(completedReplies: ref.watch(authProvider.select((s) => s.user?.id)) == null ? 0 : 2))),
        calendarProvider.overrideWith((ref) => CalendarNotifier(
              fetchUpcoming: () async => down ? noNetwork() : tasks,
              syncCalendar: (_) async => false,
              scheduleReminders: (_) async {},
              reportAck: (_, __, ___) async {},
              fetchDayTasks: (_) async {
                daysAsked++;
                await gate?.future;
                return down ? noNetwork() : [...tasks];
              },
              fetchMarks: (month) async {
                marksAsked.add(month);
                return down ? noNetwork() : {if (tasks.isNotEmpty) key(today): tasks.length};
              },
            )),
      ],
      child: testMaterialApp(theme: AppTheme.light, home: const CalendarPage()),
    ));
    await run(tester);
    container = ProviderScope.containerOf(tester.element(find.byType(CalendarPage)));
  }

  int dots(WidgetTester tester) =>
      tester.widget<TableCalendar<Task>>(find.byType(TableCalendar<Task>)).eventLoader!(today).length;

  testWidgets('还在取：转圈，不说「暂无安排」', (tester) async {
    gate = Completer();
    await open(tester);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    expect(find.text('暂无安排'), findsNothing);
    gate!.complete();
    await run(tester);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(find.text('开会'), findsOneWidget);
  });

  testWidgets('Scenario 没网时打开日历；连上以后重试：任务和圆点都出来，原因收起来', (tester) async {
    down = true;
    await open(tester);
    expect(find.text(_offline), findsOneWidget);
    expect(find.text('重试'), findsOneWidget);
    expect(find.text('暂无安排'), findsNothing);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(dots(tester), 0);

    down = false;
    await tester.tap(find.text('重试'));
    await run(tester);
    expect(find.text('开会'), findsOneWidget);
    expect(dots(tester), 1);
    expect([find.text(_offline).evaluate().length, find.text('重试').evaluate().length], [0, 0]);
  });

  testWidgets('Scenario 真的没有安排', (tester) async {
    tasks = [];
    await open(tester);
    expect(find.text('暂无安排'), findsOneWidget);
    expect(find.text('重试'), findsNothing);
  });

  testWidgets('以前取到过，再点这天没取到：任务还在，原因和「重试」在列表上面一行', (tester) async {
    await open(tester);
    down = true;
    await container.read(calendarProvider.notifier).selectDate(today);
    await run(tester);
    expect(find.text('开会'), findsOneWidget);
    final reason = tester.getRect(find.text(_offline)), retry = tester.getRect(find.text('重试'));
    expect(reason.bottom, lessThan(tester.getRect(find.text('开会')).top));
    expect((reason.center.dy - retry.center.dy).abs(), lessThan(2));

    down = false;
    await tester.tap(find.text('重试'));
    await run(tester);
    expect(find.text(_offline), findsNothing);
  });

  testWidgets('以前取到过、那时没有安排，再点没取到：写原因，不说「暂无安排」', (tester) async {
    tasks = [];
    await open(tester);
    down = true;
    await container.read(calendarProvider.notifier).selectDate(today);
    await run(tester);
    expect(find.text(_offline), findsOneWidget);
    expect(find.text('暂无安排'), findsNothing);
  });

  testWidgets('翻到别的月再点「重试」：取的是正看着的那个月的圆点', (tester) async {
    down = true;
    await open(tester);
    await tester.tap(find.byIcon(Icons.chevron_right_rounded).first);
    await tester.pumpAndSettle();
    marksAsked.clear();
    await tester.tap(find.text('重试'));
    await run(tester);
    expect(marksAsked, [key(DateTime(today.year, today.month + 1)).substring(0, 7)]);
  });

  testWidgets('停在日历页时日历整个重来（换了账户、清空了测试数据）：自己重新取，不会一直转圈', (tester) async {
    await open(tester);
    await tester.tap(find.byIcon(Icons.chevron_right_rounded).first);
    await tester.pumpAndSettle();
    marksAsked.clear();
    tasks = [makeTask(id: 'b', title: '别人的事', periodStart: key(today))];
    container.invalidate(calendarProvider);
    await run(tester);
    expect([find.text('开会').evaluate().length, find.text('别人的事').evaluate().length], [0, 1]);
    expect(marksAsked, [key(today).substring(0, 7)]); // 月历也回到今天
  });

  testWidgets('选中的日子换到别的月（过了零点）：月历跟着翻过去', (tester) async {
    await open(tester);
    DateTime shown() => tester.widget<TableCalendar<Task>>(find.byType(TableCalendar<Task>)).focusedDay;
    final next = DateTime(today.year, today.month + 1, 1);
    unawaited(container.read(calendarProvider.notifier).selectDate(next));
    await tester.pumpAndSettle();
    expect(key(shown()), key(next));

  });

  testWidgets('停在日历页时登录失效：不再去取；聊过几句的、选着别的月的也一样', (tester) async {
    await open(tester);
    unawaited(container.read(calendarProvider.notifier).selectDate(DateTime(today.year, today.month + 1, 1)));
    await tester.pumpAndSettle();
    marksAsked.clear();
    daysAsked = 0;
    auth.sessionExpired();
    container.invalidate(calendarProvider);
    await run(tester);
    expect([marksAsked, daysAsked], [<String>[], 0]);
  });

  testWidgets('屏幕矮的时候，转圈、原因都不溢出', (tester) async {
    gate = Completer();
    down = true;
    await open(tester, size: const Size(402, 640));
    expect(tester.takeException(), isNull);
    gate!.complete();
    await run(tester);
    expect(find.text(_offline), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  Finder calendar() => find.byType(TableCalendar<Task>);
  double offset(WidgetTester tester) => tester.state<ScrollableState>(find.descendant(of: find.byType(CustomScrollView), matching: find.byType(Scrollable)).first).position.pixels;
  Finder chevron() => find.descendant(of: calendar(), matching: find.byIcon(Icons.chevron_right_rounded));
  DateTime shownMonth(WidgetTester tester) => tester.widget<TableCalendar<Task>>(calendar()).focusedDay;

  testWidgets('手指放在月历上往上滑：整页跟着滚，往下滑回得来；松手有惯性', (tester) async {
    tasks = [for (var i = 0; i < 12; i++) makeTask(id: '$i', title: '任务 $i', periodStart: key(today))];
    await open(tester, size: const Size(402, 760));

    await tester.drag(calendar(), const Offset(0, -200));
    await tester.pumpAndSettle();
    final dragged = offset(tester);
    expect(dragged, greaterThan(100));
    await tester.drag(calendar(), const Offset(0, 300));
    await tester.pumpAndSettle();
    expect(offset(tester), 0);

    await tester.fling(calendar(), const Offset(0, -100), 1500);
    await tester.pumpAndSettle();
    expect(offset(tester), greaterThan(200));
  });

  testWidgets('月历上左右滑照旧翻月，斜着滑只做一件事，点某天照旧选中', (tester) async {
    tasks = [for (var i = 0; i < 12; i++) makeTask(id: '$i', title: '任务 $i', periodStart: key(today))];
    await open(tester, size: const Size(402, 760));
    final month = shownMonth(tester).month;

    await tester.fling(calendar(), const Offset(-300, 0), 1000);
    await tester.pumpAndSettle();
    expect(shownMonth(tester).month, month % 12 + 1);
    expect(offset(tester), 0);
    await tester.fling(calendar(), const Offset(300, 0), 1000);
    await tester.pumpAndSettle();
    expect(shownMonth(tester).month, month);

    // 偏竖的斜滑：滚页面，不翻月
    await tester.timedDrag(calendar(), const Offset(-60, -200), const Duration(milliseconds: 300));
    await tester.pumpAndSettle();
    expect(shownMonth(tester).month, month);
    expect(offset(tester), greaterThan(0));
    await tester.drag(find.byType(CustomScrollView), const Offset(0, 400));
    await tester.pumpAndSettle();
    expect(offset(tester), 0);

    final other = today.day == 10 ? 11 : 10;
    await tester.tap(find.descendant(of: calendar(), matching: find.text('$other')));
    await tester.pumpAndSettle();
    expect(container.read(calendarProvider).selectedDate.day, other);
  });

  testWidgets('一屏放得下：上下滑不动，也不停在回弹的位置', (tester) async {
    await open(tester);
    for (final dy in [-200.0, 300.0]) {
      await tester.drag(calendar(), Offset(0, dy));
      await tester.pumpAndSettle();
      expect(offset(tester), 0);
    }
  }, variant: const TargetPlatformVariant({TargetPlatform.android, TargetPlatform.iOS}));

  testWidgets('翻月：下面换成那个月同一个号数；连着快翻只取停下那个月的那一天', (tester) async {
    await open(tester);
    final day = container.read(calendarProvider).selectedDate.day;
    DateTime selected() => container.read(calendarProvider).selectedDate;
    String sameDay(int ahead) {
      final last = DateTime(today.year, today.month + ahead + 1, 0).day;
      return key(DateTime(today.year, today.month + ahead, day < last ? day : last));
    }

    await tester.fling(calendar(), const Offset(-300, 0), 1000);
    await tester.pumpAndSettle();
    await tester.pump(const Duration(milliseconds: 400));
    await run(tester);
    expect(key(selected()), sameDay(1));

    final before = daysAsked;
    for (var i = 0; i < 3; i++) {
      await tester.tap(chevron());
      // 翻页动画过半就再点：上一次的停顿还没到
      for (var f = 0; f < 10; f++) {
        await tester.pump(const Duration(milliseconds: 20));
      }
    }
    await tester.pumpAndSettle();
    await tester.pump(const Duration(milliseconds: 400));
    await run(tester);
    expect(key(selected()), sameDay(4));
    expect(daysAsked, before + 1);
  });

  testWidgets('翻月还没停稳就点了某天：以点的为准', (tester) async {
    await open(tester);
    await tester.tap(chevron());
    await tester.pumpAndSettle();
    await tester.tap(find.descendant(of: calendar(), matching: find.text('7')));
    await tester.pump(const Duration(milliseconds: 500));
    await run(tester);
    expect(container.read(calendarProvider).selectedDate.day, 7);
  });
}
