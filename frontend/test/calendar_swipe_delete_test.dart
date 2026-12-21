import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

String dateKey(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final now = DateTime.now();
  final todayKey = dateKey(DateTime(now.year, now.month, now.day));

  late List<String> deleteCalls;
  late CalendarNotifier notifier;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    deleteCalls = [];
  });

  // key 末尾带一个「回弹次数」，所以按前缀找
  Finder card(String id) => find.byWidgetPredicate(
        (w) => w is Dismissible && w.key is ValueKey && (w.key as ValueKey).value.toString().startsWith('task-dismiss-$id-'),
      );

  // 卡片宽 768（屏幕 800 减两边各 16），40% 是 307
  Future<void> pumpCalendar(
    WidgetTester tester,
    List<Task> tasks, {
    Future<void> Function(String)? deleteRequest,
    Locale locale = testZh,
  }) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    notifier = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
      fetchDayTasks: (date) async => date == todayKey ? tasks : [],
      fetchMarks: (_) async => {todayKey: tasks.where((t) => t.status != 3).length},
      deleteRequest: deleteRequest ??
          (id) async {
            deleteCalls.add(id);
          },
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [calendarProvider.overrideWith((ref) => notifier)],
      child: testMaterialApp(theme: AppTheme.light, locale: locale, home: const CalendarPage()),
    ));
    await tester.pumpAndSettle();
  }

  // 这两条走真实的 ApiService 和 Dio（假服务端）：Dio 的超时计时器要推进假时钟才会收掉，测试才不会留下没完成的计时器
  Future<void> settleRealRequest(WidgetTester tester) async {
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 31));
    await tester.pumpAndSettle();
  }

  List<Task> two() => [
        makeTask(id: 'a', title: '开会', periodStart: todayKey),
        makeTask(id: 'b', title: '健身', periodStart: todayKey, startTime: '19:00', endTime: '20:00'),
      ];

  testWidgets('向左拖过卡片宽度的 40% 松手：卡片消失，发出删除请求，摘要少一项，没有确认框', (tester) async {
    await pumpCalendar(tester, two());
    expect(find.text('0 / 2 项已完成'), findsOneWidget);

    await tester.drag(card('a'), const Offset(-400, 0));
    await tester.pumpAndSettle();

    expect(find.text('开会'), findsNothing);
    expect(find.text('健身'), findsOneWidget);
    expect(deleteCalls, ['a']);
    expect(find.text('0 / 1 项已完成'), findsOneWidget);
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('只拖了 20% 就松手：弹回原位，任务不变，不发请求', (tester) async {
    await pumpCalendar(tester, two());

    await tester.drag(card('a'), const Offset(-150, 0));
    await tester.pumpAndSettle();

    expect(find.text('开会'), findsOneWidget);
    expect(deleteCalls, isEmpty);
  });

  testWidgets('拖动过程中露出红色底色，带垃圾桶和「删除」字样；往右拖没有反应', (tester) async {
    await pumpCalendar(tester, two());

    final gesture = await tester.startGesture(tester.getCenter(card('a')));
    await gesture.moveBy(const Offset(-30, 0)); // 第一步只是越过触摸容差
    await gesture.moveBy(const Offset(-90, 0));
    await tester.pump();
    expect(find.text('删除'), findsOneWidget);
    expect(find.byIcon(Icons.delete_outline_rounded), findsOneWidget);
    await gesture.up();
    await tester.pumpAndSettle();

    await tester.drag(card('b'), const Offset(400, 0));
    await tester.pumpAndSettle();
    expect(find.text('健身'), findsOneWidget);
    expect(deleteCalls, isEmpty);
  });

  testWidgets('已完成和已取消的任务也能滑动删除', (tester) async {
    await pumpCalendar(tester, [
      makeTask(id: 'a', title: '做完的', periodStart: todayKey, status: 2),
      makeTask(id: 'b', title: '取消的', periodStart: todayKey, status: 3),
    ]);

    await tester.drag(card('a'), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.drag(card('b'), const Offset(-400, 0));
    await tester.pumpAndSettle();

    expect(deleteCalls, ['a', 'b']);
    expect(find.text('做完的'), findsNothing);
    expect(find.text('取消的'), findsNothing);
  });

  testWidgets('删除失败：卡片回到原来的位置，提示失败原因', (tester) async {
    await pumpCalendar(tester, two(), deleteRequest: (_) async => throw apiError(500, {'message': '服务器开小差了'}));

    await tester.drag(card('a'), const Offset(-400, 0));
    await tester.pumpAndSettle();

    expect(find.text('开会'), findsOneWidget);
    expect(tester.getSize(card('a')).height, greaterThan(40));
    expect(find.text('服务器开小差了'), findsOneWidget);
    expect(find.text('0 / 2 项已完成'), findsOneWidget);
    expect(tester.getTopLeft(find.text('开会')).dy, lessThan(tester.getTopLeft(find.text('健身')).dy));
  });

  testWidgets('服务端答复任务已经不存在（404 带 task_not_found）：当作删除成功，不提示错误', (tester) async {
    final http = FakeHttp()
      ..statusOf = ((_) => 404)
      ..body = {'statusCode': 404, 'message': '任务不存在', 'code': 'task_not_found'};
    await pumpCalendar(tester, two(), deleteRequest: (id) {
      ApiService().init(httpClientAdapter: http);
      return ApiService().deleteTask(id);
    });

    await tester.drag(card('a'), const Offset(-400, 0));
    await settleRealRequest(tester);

    expect(find.text('开会'), findsNothing);
    expect(find.byType(SnackBar), findsNothing);
  });

  testWidgets('404 但不带 task_not_found（服务端还没有这个接口）：卡片回来，提示失败', (tester) async {
    final http = FakeHttp()
      ..statusOf = ((_) => 404)
      ..body = {'statusCode': 404, 'message': 'Cannot DELETE /api/tasks/a', 'error': 'Not Found'};
    await pumpCalendar(tester, two(), deleteRequest: (id) {
      ApiService().init(httpClientAdapter: http);
      return ApiService().deleteTask(id);
    });

    await tester.drag(card('a'), const Offset(-400, 0));
    await settleRealRequest(tester);

    expect(find.text('开会'), findsOneWidget);
    expect(find.byType(SnackBar), findsOneWidget);
  });

  testWidgets('当天最后一条被删除：显示空状态，月历上这一天的圆点没有了', (tester) async {
    await pumpCalendar(tester, [makeTask(id: 'a', title: '开会', periodStart: todayKey)]);
    expect(notifier.state.calendarMarks[todayKey], 1);

    await tester.drag(card('a'), const Offset(-400, 0));
    await tester.pumpAndSettle();

    expect(find.text('暂无安排'), findsOneWidget);
    expect(notifier.state.calendarMarks.containsKey(todayKey), isFalse);
  });

  testWidgets('点卡片其余部分仍然进入详情；勾选圈仍然只管勾选', (tester) async {
    await pumpCalendar(tester, two());

    await tester.tap(find.byKey(const ValueKey('task-check-a')));
    await tester.pumpAndSettle();

    expect(deleteCalls, isEmpty);
    expect(find.text('开会'), findsOneWidget);
  });

  testWidgets('英文：滑动时的底色文字是 Delete', (tester) async {
    await pumpCalendar(tester, two(), locale: testEn);

    final gesture = await tester.startGesture(tester.getCenter(card('a')));
    await gesture.moveBy(const Offset(-30, 0)); // 第一步只是越过触摸容差
    await gesture.moveBy(const Offset(-90, 0));
    await tester.pump();

    expect(find.text('Delete'), findsOneWidget);
    await gesture.up();
    await tester.pumpAndSettle();
  });
}
