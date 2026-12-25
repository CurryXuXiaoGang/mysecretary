import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/pages/chat/chat_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/copy_hint.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/chat_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

class _Balance extends BillingNotifier {
  _Balance() : super(FakeBillingApi()) {
    state = CreditBalance(balance: 50, estimatedReplies: 0);
  }
}

class _NoPlugins extends PluginsNotifier {
  _NoPlugins() {
    state = const PluginsState();
  }
  @override
  Future<void> load() async {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
  });

  testWidgets('聊天页：第一次正常答完一条回复，弹出一次「长按可以复制」；之后不再弹', (tester) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final chat = FakeChatNotifier();
    final calendar = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
      fetchDayTasks: (_) async => [],
      fetchMarks: (_) async => {},
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [
        chatProvider.overrideWith((ref) => chat),
        calendarProvider.overrideWith((ref) => calendar),
        authProvider.overrideWith((ref) => RecordingAuth()),
        billingProvider.overrideWith((ref) => _Balance()),
        pluginsProvider.overrideWith((ref) => _NoPlugins()),
        speechOutputProvider.overrideWithValue(FakeSpeech()),
      ],
      child: testMaterialApp(theme: AppTheme.light, home: const ChatPage()),
    ));
    await tester.pumpAndSettle();
    expect(find.text('长按消息或卡片可以复制'), findsNothing);

    chat.emit(const ChatState(completedReplies: 1));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('长按消息或卡片可以复制'), findsOneWidget);
    expect(await shouldShowCopyHint(), isFalse);

    await tester.pump(const Duration(seconds: 4));
    chat.emit(const ChatState(completedReplies: 2));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('长按消息或卡片可以复制'), findsNothing);
  });
}
