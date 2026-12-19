import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final now = DateTime.now();
  final today = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
  final toggle = find.byKey(const Key('task-completion-toggle'));
  late int serverStatus;

  // 一个会记住状态的假服务端：一条今天的任务 t1
  Object serve(RequestOptions o) {
    final current = makeTask(id: 't1', title: '开会', periodStart: today, status: serverStatus);
    if (o.method == 'PATCH' && o.path == '/tasks/t1/completion') {
      serverStatus = (o.data as Map)['completed'] == true ? 2 : 1;
      return taskToJson(makeTask(id: 't1', title: '开会', periodStart: today, status: serverStatus));
    }
    if (o.path == '/tasks/t1') return {...taskToJson(current), 'ancestors': []};
    if (o.path == '/tasks') return {'tasks': [taskToJson(current)]};
    return {'marks': {}, 'tasks': []};
  }

  Future<GoRouter> pumpApp(WidgetTester tester, {required String initialLocation}) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    serverStatus = 1;
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = serve);
    final notifier = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
    );
    final router = GoRouter(initialLocation: initialLocation, routes: [
      GoRoute(path: '/', builder: (_, __) => const CalendarPage()),
      GoRoute(path: '/task/:id', builder: (_, state) => TaskDetailPage(taskId: state.pathParameters['id']!)),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [calendarProvider.overrideWith((ref) => notifier)],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();
    return router;
  }

  testWidgets('日历页进详情页勾选、再返回：摘要和卡片与详情页一致，不需要手动刷新', (tester) async {
    await pumpApp(tester, initialLocation: '/');
    expect(find.text('0 / 1 项已完成'), findsOneWidget);

    await tester.tap(find.text('开会'));
    await tester.pumpAndSettle();
    await tester.tap(toggle);
    await tester.pumpAndSettle();
    expect(serverStatus, 2);

    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();

    expect(find.text('1 / 1 项已完成'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const ValueKey('task-check-t1')), matching: find.byIcon(Icons.check_rounded)), findsOneWidget);
  });

  testWidgets('从通知直接进详情页勾选（日历页还没加载过这一天），随后打开日历页：任务显示为已完成', (tester) async {
    final router = await pumpApp(tester, initialLocation: '/task/t1');

    await tester.tap(toggle);
    await tester.pumpAndSettle();
    expect(serverStatus, 2);

    router.go('/');
    await tester.pumpAndSettle();

    expect(find.text('1 / 1 项已完成'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const ValueKey('task-check-t1')), matching: find.byIcon(Icons.check_rounded)), findsOneWidget);
  });
}
