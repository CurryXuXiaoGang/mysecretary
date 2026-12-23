import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
  });

  Future<void> pumpEmptyCalendar(WidgetTester tester, Size logicalSize) async {
    tester.view.physicalSize = logicalSize;
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final notifier = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
      fetchDayTasks: (_) async => [],
      fetchMarks: (_) async => {},
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [calendarProvider.overrideWith((ref) => notifier)],
      child: testMaterialApp(theme: AppTheme.light, home: const CalendarPage()),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('选中的这一天没有任务：屏幕矮的时候空状态也不会溢出', (tester) async {
    await pumpEmptyCalendar(tester, const Size(402, 640));

    expect(find.text('暂无安排'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('选中的这一天没有任务：屏幕高的时候空状态仍然居中显示', (tester) async {
    await pumpEmptyCalendar(tester, const Size(800, 1600));

    expect(find.text('暂无安排'), findsOneWidget);
    expect(find.text('通过聊天添加任务'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
