import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/chat_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

class _Balance extends BillingNotifier {
  _Balance() : super(FakeBillingApi()) {
    state = CreditBalance(balance: 50, estimatedReplies: 0);
  }
}

String dateKey(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final now = DateTime.now();
  final todayKey = dateKey(DateTime(now.year, now.month, now.day));
  final deleteButton = find.byKey(const Key('task-delete'));

  late List<String> deleteCalls;
  late Task task;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    deleteCalls = [];
    task = makeTask(id: 't1', title: '开会', periodStart: todayKey);
  });

  // 日历页 → 详情页，和线上一样详情页压在日历页上
  Future<void> pumpFlow(
    WidgetTester tester, {
    Future<void> Function(String)? deleteRequest,
    Locale locale = testZh,
    Object? detailBody,
  }) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = (o) => detailBody ?? {...taskToJson(task), 'ancestors': []});
    final notifier = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
      fetchDayTasks: (date) async => date == todayKey ? [task] : [],
      fetchMarks: (_) async => {todayKey: 1},
      deleteRequest: deleteRequest ??
          (id) async {
            deleteCalls.add(id);
          },
    );
    final router = GoRouter(initialLocation: '/', routes: [
      GoRoute(path: '/', builder: (_, __) => const CalendarPage()),
      GoRoute(path: '/task/:id', builder: (_, state) => TaskDetailPage(taskId: state.pathParameters['id']!)),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        calendarProvider.overrideWith((ref) => notifier),
        chatProvider.overrideWith((ref) => FakeChatNotifier()),
        authProvider.overrideWith((ref) => RecordingAuth()),
        billingProvider.overrideWith((ref) => _Balance()),
        speechOutputProvider.overrideWithValue(FakeSpeech()),
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, locale: locale, routerConfig: router),
    ));
    await tester.pumpAndSettle();
    router.push('/task/t1');
    await tester.pumpAndSettle();
  }

  testWidgets('日级任务：右上角有删除按钮，读屏标签是「删除任务」', (tester) async {
    await pumpFlow(tester);

    expect(deleteButton, findsOneWidget);
    expect(find.byTooltip('删除任务'), findsOneWidget);
  });

  testWidgets('已取消、已完成的日级任务也有删除按钮', (tester) async {
    task = makeTask(id: 't1', periodStart: todayKey, status: 3);
    await pumpFlow(tester);

    expect(deleteButton, findsOneWidget);
  });

  testWidgets('月任务的详情页没有删除按钮', (tester) async {
    task = makeTask(id: 't1', level: 2, startTime: null, endTime: null, periodStart: todayKey);
    await pumpFlow(tester);

    expect(find.byType(TaskDetailPage), findsOneWidget);
    expect(deleteButton, findsNothing);
  });

  testWidgets('显示「任务不存在」时没有删除按钮', (tester) async {
    await pumpFlow(tester, detailBody: {'error': '任务不存在'});

    expect(find.text('任务不存在'), findsOneWidget);
    expect(deleteButton, findsNothing);
  });

  testWidgets('点一下就删：按钮立即不可再点，成功后回到日历页，列表里已经没有这条任务，没有确认框', (tester) async {
    final gate = Completer<void>();
    await pumpFlow(tester, deleteRequest: (id) {
      deleteCalls.add(id);
      return gate.future;
    });

    await tester.tap(deleteButton);
    await tester.pump();
    expect(tester.widget<IconButton>(deleteButton).onPressed, isNull);
    expect(find.byType(AlertDialog), findsNothing);
    expect(find.byType(TaskDetailPage), findsOneWidget);

    gate.complete();
    await tester.pumpAndSettle();

    expect(deleteCalls, ['t1']);
    expect(find.byType(TaskDetailPage), findsNothing);
    expect(find.byType(CalendarPage), findsOneWidget);
    expect(find.text('开会'), findsNothing);
  });

  testWidgets('删除失败：留在详情页并提示原因，按钮恢复可点，任务还在', (tester) async {
    await pumpFlow(tester, deleteRequest: (_) async => throw apiError(500, {'message': '服务器开小差了'}));

    await tester.tap(deleteButton);
    await tester.pumpAndSettle();

    expect(find.byType(TaskDetailPage), findsOneWidget);
    expect(find.text('服务器开小差了'), findsOneWidget);
    expect(tester.widget<IconButton>(deleteButton).onPressed, isNotNull);
  });

  testWidgets('英文：按钮的提示是 Delete task', (tester) async {
    await pumpFlow(tester, locale: testEn);

    expect(find.byTooltip('Delete task'), findsOneWidget);
  });
}
