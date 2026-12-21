import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/models/credit_balance.dart';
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

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
  });

  // 日历页和详情页都有聊天框，详情页压在日历页上，两个页面同时在组件树里：
  // 一条回复只能读一遍，由最上面的详情页读；回到日历页之后，下一条回复由日历页读
  testWidgets('详情页压在日历页上（和线上一样，日历页在 ShellRoute 里）：一条回复只读一遍', (tester) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final chat = FakeChatNotifier();
    final speech = FakeSpeech();
    final task = makeTask(id: 'a', title: '开会', periodStart: todayKey);
    ApiService().init(httpClientAdapter: FakeHttp()
      ..bodyOf = (o) => o.path == '/tasks/a' ? {...taskToJson(task), 'ancestors': []} : {'tasks': [], 'marks': {}});
    final notifier = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
      fetchDayTasks: (date) async => date == todayKey ? [task] : [],
      fetchMarks: (_) async => {todayKey: 1},
    );
    final router = GoRouter(initialLocation: '/calendar', routes: [
      ShellRoute(
        builder: (_, __, child) => Scaffold(body: child, bottomNavigationBar: const SizedBox(height: 56)),
        routes: [GoRoute(path: '/calendar', builder: (_, __) => const CalendarPage())],
      ),
      GoRoute(path: '/task/:id', builder: (_, state) => TaskDetailPage(taskId: state.pathParameters['id']!)),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        calendarProvider.overrideWith((ref) => notifier),
        chatProvider.overrideWith((ref) => chat),
        authProvider.overrideWith((ref) => RecordingAuth()),
        billingProvider.overrideWith((ref) => _Balance()),
        speechOutputProvider.overrideWithValue(speech),
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();
    router.push('/task/a');
    await tester.pumpAndSettle();
    expect(find.byType(TaskDetailPage), findsOneWidget);

    chat.emit(const ChatState(pendingSpeech: '好的，改好了'));
    await tester.pump();
    expect(speech.spoken, ['好的，改好了']);
    expect(chat.state.pendingSpeech, isNull);

    router.pop();
    await tester.pumpAndSettle();
    speech.calls.clear();
    chat.emit(const ChatState(pendingSpeech: '第二条回复'));
    await tester.pump();
    expect(speech.spoken, ['第二条回复']);
  });
}
