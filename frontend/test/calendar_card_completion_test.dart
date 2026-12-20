import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final now = DateTime.now();
  final today = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
  late List<(String, bool)> calls;

  setUp(() => calls = []);

  Future<void> pumpCalendar(WidgetTester tester, Task task, {Future<Task> Function(String, bool)? setCompletion, Locale locale = testZh}) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..body = {'tasks': [taskToJson(task)], 'marks': {}});
    final notifier = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
      setCompletion: setCompletion ??
          (id, done) async {
            calls.add((id, done));
            return makeTask(id: id, status: done ? 2 : 1);
          },
    );
    final router = GoRouter(routes: [
      GoRoute(path: '/', builder: (_, __) => const CalendarPage()),
      GoRoute(path: '/task/:id', builder: (_, state) => Scaffold(body: Text('详情 ${state.pathParameters['id']}'))),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [calendarProvider.overrideWith((ref) => notifier)],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router, locale: locale),
    ));
    await tester.pumpAndSettle();
  }

  Finder check(String id) => find.byKey(ValueKey('task-check-$id'));

  testWidgets('点勾选圈：卡片立即显示为已完成，当天摘要更新，不打开详情', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today));
    expect(find.text('0 / 1 项已完成'), findsOneWidget);
    expect(find.descendant(of: check('t1'), matching: find.byIcon(Icons.check_rounded)), findsNothing);

    await tester.tap(check('t1'));
    await tester.pumpAndSettle();

    expect(find.text('1 / 1 项已完成'), findsOneWidget);
    expect(find.descendant(of: check('t1'), matching: find.byIcon(Icons.check_rounded)), findsOneWidget);
    expect(find.text('详情 t1'), findsNothing);
    expect(calls, [('t1', true)]);
  });

  testWidgets('已完成的卡片再点勾选圈：取消勾选', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today, status: 2));
    expect(find.text('1 / 1 项已完成'), findsOneWidget);

    await tester.tap(check('t1'));
    await tester.pumpAndSettle();

    expect(find.text('0 / 1 项已完成'), findsOneWidget);
    expect(calls, [('t1', false)]);
  });

  testWidgets('点卡片其余部分：打开详情页，完成状态不变', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', title: '开会', periodStart: today));

    await tester.tap(find.text('开会'));
    await tester.pumpAndSettle();

    expect(find.text('详情 t1'), findsOneWidget);
    expect(calls, isEmpty);
  });

  testWidgets('已取消的任务：没有勾选圈，显示取消图标，点击图标不会改状态', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today, status: 3));

    expect(check('t1'), findsNothing);
    expect(find.byKey(const ValueKey('task-cancelled-t1')), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('task-cancelled-t1')));
    await tester.pumpAndSettle();

    expect(calls, isEmpty);
  });

  testWidgets('接口失败：卡片回到点击之前，并提示失败原因', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today), setCompletion: (_, __) async => throw apiError(400, {'message': '该任务不能勾选完成'}));

    await tester.tap(check('t1'));
    await tester.pumpAndSettle();

    expect(find.text('0 / 1 项已完成'), findsOneWidget);
    expect(find.text('该任务不能勾选完成'), findsOneWidget);
  });

  testWidgets('读屏标签随勾选状态变化：未完成读「标记…为已完成」，已完成读「…已完成，点击取消」', (tester) async {
    final semantics = tester.ensureSemantics();
    await pumpCalendar(tester, makeTask(id: 't1', title: '开会', periodStart: today));
    expect(find.bySemanticsLabel('标记「开会」为已完成'), findsOneWidget);

    await tester.tap(check('t1'));
    await tester.pumpAndSettle();

    expect(find.bySemanticsLabel('「开会」已完成，点击取消'), findsOneWidget);
    expect(find.bySemanticsLabel('标记「开会」为已完成'), findsNothing);
    semantics.dispose();
  });

  testWidgets('勾选圈的可点击范围不小于 44 × 44', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today));

    final size = tester.getSize(check('t1'));

    expect(size.width, greaterThanOrEqualTo(44));
    expect(size.height, greaterThanOrEqualTo(44));
  });

  testWidgets('英文渲染：界面无汉字，勾选圈语义标签为英文', (tester) async {
    final semantics = tester.ensureSemantics();
    await pumpCalendar(tester, makeTask(id: 't1', title: '开会', periodStart: today), locale: testEn);

    expectNoCjk(tester, allow: {'开会'});
    expect(find.bySemanticsLabel('Mark "开会" as done'), findsOneWidget);

    semantics.dispose();
  });
}
