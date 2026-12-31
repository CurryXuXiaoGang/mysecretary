import 'dart:math' as math;
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/pages/chat/widgets/chat_composer.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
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

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeChatNotifier chat;
  // 服务端现在说的详情：null 表示任务已经不存在（200 加 { error }），offline 表示没有网络
  late Map<String, dynamic>? serverDetail;
  late bool offline;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    chat = FakeChatNotifier();
    serverDetail = {...taskToJson(makeTask(id: 't1', title: '开会')), 'ancestors': []};
    offline = false;
  });

  final input = find.byKey(const Key('chat-input'));
  final send = find.byKey(const Key('chat-send'));

  Future<void> pumpDetail(WidgetTester tester, {bool startOffline = false, Locale locale = testZh}) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    offline = startOffline;
    ApiService().init(
      httpClientAdapter: FakeHttp()
        ..bodyOf = (o) {
          if (offline) throw DioException.connectionError(requestOptions: o, reason: 'offline');
          return serverDetail ?? {'error': '任务不存在'};
        },
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [
        chatProvider.overrideWith((ref) => chat),
        authProvider.overrideWith((ref) => RecordingAuth()),
        billingProvider.overrideWith((ref) => _Balance()),
        speechOutputProvider.overrideWithValue(FakeSpeech()),
      ],
      child: testMaterialApp(theme: AppTheme.light, locale: locale, home: const TaskDetailPage(taskId: 't1')),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('页面底部有输入条，占位文字说明是针对这条任务，旧的聊天提示没有了', (tester) async {
    await pumpDetail(tester);

    expect(tester.widget<TextField>(input).decoration!.hintText, '跟秘书说说这条任务…');
    expect(find.text('时间、标题等修改请通过聊天告知助手'), findsNothing);
    expect(find.text('开会'), findsOneWidget);
  });

  testWidgets('发送的消息带上这条任务的编号', (tester) async {
    await pumpDetail(tester);

    await tester.enterText(input, '改到 16 点');
    await tester.tap(send);
    await tester.pumpAndSettle();

    expect(chat.sent.single.context, const ChatContext.task('t1'));
  });

  testWidgets('回复结束后：助手改了时间，详情页自动显示新的时间', (tester) async {
    await pumpDetail(tester);
    expect(find.text('15:00 - 16:00'), findsOneWidget);

    serverDetail = {...taskToJson(makeTask(id: 't1', title: '开会', startTime: '16:00', endTime: '17:00')), 'ancestors': []};
    chat.emit(const ChatState(completedReplies: 1));
    await tester.pumpAndSettle();

    expect(find.text('16:00 - 17:00'), findsOneWidget);
    expect(find.text('15:00 - 16:00'), findsNothing);
  });

  testWidgets('助手把这条任务删了：显示「任务不存在」，输入条还在可用，页面不退出；撤销之后又显示详情', (tester) async {
    await pumpDetail(tester);

    serverDetail = null;
    chat.emit(const ChatState(completedReplies: 1));
    await tester.pumpAndSettle();
    expect(find.text('任务不存在'), findsOneWidget);
    expect(find.text('重试'), findsNothing);
    expect(tester.widget<TextField>(input).enabled, isTrue);

    serverDetail = {...taskToJson(makeTask(id: 't1', title: '开会')), 'ancestors': []};
    chat.emit(const ChatState(completedReplies: 2));
    await tester.pumpAndSettle();
    expect(find.text('开会'), findsOneWidget);
    expect(find.text('任务不存在'), findsNothing);
  });

  testWidgets('回复结束后刷新失败（没有网络）：保留现在显示的内容，不出现整页错误', (tester) async {
    await pumpDetail(tester);

    offline = true;
    chat.emit(const ChatState(completedReplies: 1));
    await tester.pumpAndSettle();

    expect(find.text('开会'), findsOneWidget);
    expect(find.text('重试'), findsNothing);
    expect(find.text('网络连接失败，请检查网络后重试'), findsNothing);
  });

  testWidgets('一开始就取不回详情（断网）：失败提示和重试照旧，输入条仍然显示', (tester) async {
    await pumpDetail(tester, startOffline: true);

    expect(find.text('网络连接失败，请检查网络后重试'), findsOneWidget);
    expect(find.text('重试'), findsOneWidget);
    expect(input, findsOneWidget);
  });

  testWidgets('从通知打开、详情页显示「任务不存在」时输入条也在', (tester) async {
    serverDetail = null;
    await pumpDetail(tester);

    expect(find.text('任务不存在'), findsOneWidget);
    expect(input, findsOneWidget);
  });

  for (final keyboard in [0.0, 200.0]) {
    testWidgets('横屏有手势条、键盘高 ${keyboard.toInt()}：面板让出的高度按内容区实际剩下的算', (tester) async {
      await pumpDetail(tester);
      tester.view.physicalSize = const Size(844, 390);
      tester.view.viewPadding = const FakeViewPadding(bottom: 21);
      tester.view.padding = FakeViewPadding(bottom: keyboard == 0 ? 21 : 0);
      tester.view.viewInsets = FakeViewPadding(bottom: keyboard);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('inline-chat-handle')));
      await tester.pumpAndSettle();

      final available = 390 - kToolbarHeight - (keyboard == 0 ? 21 : keyboard);
      final composer = tester.getSize(find.byType(ChatComposer)).height;
      final panel = tester.getSize(find.byKey(const Key('inline-chat-panel'))).height;
      expect(panel, closeTo(math.min((390 - kToolbarHeight - keyboard) / 2, available - 20 - composer), 1));
      expect(tester.takeException(), isNull);
    });
  }
}
