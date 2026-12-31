import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/chat/chat_page.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/chat_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');
const _pushups = {
  'id': 'u-9', 'name': '俯卧撑', 'intro': '一共 12 周，每周 3 次', 'icon': {'glyph': '俯', 'color': '#DB2777'},
  'needsAccount': false, 'hasDailyCard': false, 'installed': true, 'kind': 'plan', 'mine': true, 'needsFix': false, 'hasPlan': true,
  'description': '一共 12 周，每周 3 次', 'dataLocation': '存在你的账号里', 'willDo': <String>[], 'cannotDo': <String>[],
};

/// 规格 plugin/catalog「从详情页开始练」：在真的 App 里从插件抽屉、从「我的」进详情页
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final input = find.byKey(const Key('chat-input'));
  final send = find.byKey(const Key('chat-send'));
  late FakeChatNotifier chat;
  late FakeHttp http;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: http = FakeHttp()..bodyOf = (o) => switch (o.path) {
          '/plugins' => [_pushups],
          '/plugins/u-9' => {..._pushups, 'planStart': '开始练俯卧撑'},
          '/plugins/builder' => {'canCreate': true, 'purposes': <Object>[], 'colors': <String>[], 'limits': <String, int>{}},
          '/plugins/daily-cards' || '/chat/messages' => <Object>[],
          _ => {'tasks': [], 'marks': <String, int>{}, 'success': true},
        });
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
  });
  tearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, null));

  Future<void> run(WidgetTester tester) async {
    for (var i = 0; i < 14; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
  }
  Future<void> open(WidgetTester tester) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((_) => LoggedInAuth()), chatProvider.overrideWith((_) => chat = FakeChatNotifier()), testLanguageOverride],
      child: const MySecretaryApp(),
    ));
    await run(tester);
  }
  Future<void> tap(WidgetTester tester, Finder what) async {
    await tester.tap(what);
    await run(tester);
  }
  Future<void> push(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).hitTestable().last)).push(path);
    await run(tester);
  }
  final start = find.widgetWithText(FilledButton, '开始练');
  String text(WidgetTester tester) => tester.widget<TextField>(input.hitTestable()).controller!.text;
  // 又回到聊天页：详情页、插件页都不在了，键盘没有弹出来，一句都没发
  void expectBackInChat(WidgetTester tester) {
    expect([find.byType(PluginDetailPage).evaluate().length, find.byType(ChatPage).evaluate().length], [0, 1]);
    expect(tester.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex, 0);
    expect(tester.testTextInput.isVisible, isFalse, reason: '键盘会挡住对话');
    expect(chat.sent, isEmpty);
  }

  testWidgets('Scenario 建好以后开始练：回到聊天，那句话写好了、没有发出去；点发送才发', (tester) async {
    await open(tester);
    await push(tester, '/plugins/u-9');
    await tap(tester, start);
    expectBackInChat(tester);
    expect(text(tester), '开始练俯卧撑');
    await tap(tester, send.hitTestable());
    expect([for (final m in chat.sent) (m.content, m.inputType, m.entry)], [('开始练俯卧撑', 1, 'chat')]);
    expect(text(tester), '');
  });
  testWidgets('Scenario 发之前加一句', (tester) async {
    await open(tester);
    await push(tester, '/plugins/u-9');
    await tap(tester, start);
    await tester.enterText(input, '${text(tester)}，我只有周二周四有空');
    await tap(tester, send.hitTestable());
    expect(chat.sent.single.content, '开始练俯卧撑，我只有周二周四有空');
  });
  testWidgets('Scenario 聊天里写到一半：留着，开始的那句接在下一行；再点一次还是这两行', (tester) async {
    await open(tester);
    await tester.enterText(input, '后天下午跟');
    for (var i = 0; i < 2; i++) {
      await push(tester, '/plugins/u-9');
      await tap(tester, start);
      expect(text(tester), '后天下午跟\n开始练俯卧撑', reason: '第 ${i + 1} 次');
    }
  });
  testWidgets('Scenario 从日历页进来的：卸载过，点以前那张卡片进详情页，装回来再点；切到聊天页，那句话在输入框里', (tester) async {
    var installed = false;
    final answer = http.bodyOf!;
    http.bodyOf = (o) {
      if (o.path == '/plugins/u-9/installation') installed = o.method == 'POST';
      return switch (o.path) {
        '/plugins' => [{..._pushups, 'installed': installed}],
        '/plugins/u-9' => {..._pushups, 'installed': installed, 'planStart': '开始练俯卧撑'},
        _ => answer(o),
      };
    };
    await open(tester);
    await tap(tester, find.text('日历').last);
    chat.emit(ChatState(messages: [
      ChatMessage(
        id: '1', userId: 'u1', role: 2, content: '从"打基础"开始', inputType: 1, isProactiveGreeting: false, countedInQuota: false, createdAt: DateTime(2026, 12, 31, 9),
        pluginCards: const [PluginCardRecord(pluginId: 'u-9', pluginName: '俯卧撑', card: PluginChatCard(blocks: [TextBlock(text: '一共 12 周')]))],
      ),
    ], hasMore: false));
    await tap(tester, find.byKey(const Key('inline-chat-handle')));
    await tap(tester, find.text('打开插件').hitTestable());
    expect(find.byType(PluginDetailPage), findsOneWidget);
    expect(start, findsNothing, reason: '没装的没有');
    await tap(tester, find.widgetWithText(FilledButton, '安装'));
    await tap(tester, start);
    expectBackInChat(tester);
    expect(text(tester), '开始练俯卧撑');
  });
  testWidgets('点了不往服务端发东西', (tester) async {
    await open(tester);
    await push(tester, '/plugins/u-9');
    http.requests.clear();
    await tap(tester, start);
    expect([for (final r in http.requests) if (r.method != 'GET') '${r.method} ${r.path}'], isEmpty);
  });
}
