import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/pages/chat/widgets/chat_composer.dart';
import 'package:mysecretary/pages/chat/widgets/voice_mic_button.dart';
import 'package:mysecretary/providers/account_reset.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/chat_draft_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'package:mysecretary/services/voice/voice_draft.dart';
import 'package:mysecretary/services/voice/voice_input_controller.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/chat_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';
import 'support/voice_fakes.dart';

const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');

class _SwitchingAuth extends LoggedInAuth {
  void becomes(String id) => state = AuthState(user: testAccountUser(isTest: true, id: id));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final input = find.byKey(const Key('chat-input'));
  final send = find.byKey(const Key('chat-send'));
  String text(WidgetTester tester) => tester.widget<TextField>(input.last).controller!.text;

  // 和网页 web/src/chat/draft.test.ts 同样的几组例子
  group('接上一句（详情页的「开始练」）', () {
    for (final (written, after) in [
      ('', '开始练俯卧撑'),
      ('  \n', '开始练俯卧撑'),
      ('后天下午跟', '后天下午跟\n开始练俯卧撑'),
      ('后天下午跟 \n', '后天下午跟\n开始练俯卧撑'),
      ('开始练俯卧撑', '开始练俯卧撑'),
      ('开始练俯卧撑\n开始练跑步', '开始练俯卧撑\n开始练跑步'),
      ('开始练俯卧撑，我只有周二周四有空', '开始练俯卧撑，我只有周二周四有空\n开始练俯卧撑'),
    ]) {
      test('原来写着「$written」', () {
        final before = ChatDraft()..text = written;
        expect(before.withLine('开始练俯卧撑').text, after);
        expect(before.text, written, reason: '原来那份不动，换上新的那份输入框才会跟着变');
      });
    }
    test('写到一半的是说话说出来的，接上以后发出去仍算说话输入的；没说过的不算', () {
      final spoken = ChatDraft(voice: VoiceDraft()..commit('明天开会'))..text = '明天开会';
      expect(spoken.withLine('开始练俯卧撑').voice.takeInputType(), 2);
      expect((ChatDraft()..text = '写到一半').withLine('开始练俯卧撑').voice.takeInputType(), 1);
    });
  });

  group('真的 App 里', () {
    late FakeChatNotifier chat;
    late _SwitchingAuth auth;

    setUp(() {
      SharedPreferences.setMockInitialValues({});
      FlutterSecureStorage.setMockInitialValues({});
      ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = (o) => switch (o.path) {
            '/plugins' || '/plugins/daily-cards' || '/chat/messages' => <Object>[],
            '/tasks/1' => {...taskToJson(makeTask(id: '1')), 'ancestors': []},
            _ => {'tasks': [], 'marks': <String, int>{}, 'success': true},
          });
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
      auth = _SwitchingAuth();
    });
    tearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, null));

    Future<void> run(WidgetTester tester) async {
      for (var i = 0; i < 12; i++) {
        await tester.pump(const Duration(milliseconds: 50));
      }
    }
    Future<void> open(WidgetTester tester) async {
      await tester.pumpWidget(ProviderScope(
        overrides: [authProvider.overrideWith((_) => auth), chatProvider.overrideWith((_) => chat = FakeChatNotifier()), testLanguageOverride],
        child: const MySecretaryApp(),
      ));
      await run(tester);
    }
    Future<void> tab(WidgetTester tester, String name) async {
      await tester.tap(find.text(name).last);
      await run(tester);
    }

    testWidgets('Scenario 写到一半去看日历：回来还在；日历的输入框里也是这些字', (tester) async {
      await open(tester);
      await tester.enterText(input, '后天下午跟');
      await tab(tester, '日历');
      expect(text(tester), '后天下午跟');
      await tab(tester, '聊天');
      expect(text(tester), '后天下午跟');
      await tab(tester, '我的');
      await tab(tester, '聊天');
      expect(text(tester), '后天下午跟');
    });
    testWidgets('Scenario 在日历里接着写：在那里发出去，聊天页是空的', (tester) async {
      await open(tester);
      await tester.enterText(input, '后天下午跟');
      await tab(tester, '日历');
      await tester.enterText(input, '后天下午跟张三开会');
      await tester.tap(send);
      await run(tester);
      expect(chat.sent.single.content, '后天下午跟张三开会');
      await tab(tester, '聊天');
      expect(text(tester), '');
    });
    testWidgets('Scenario 换了账户：输入框是空的，正开着的也马上清掉', (tester) async {
      await open(tester);
      await tester.enterText(input, '写到一半');
      auth.becomes('t1');
      await run(tester);
      expect(text(tester), '');
      await tab(tester, '日历');
      expect(text(tester), '');
    });
    testWidgets('退出登录：不留给下一个人', (tester) async {
      await open(tester);
      await tester.enterText(input, '写到一半');
      final container = ProviderScope.containerOf(tester.element(find.byType(MySecretaryApp)));
      auth.sessionExpired();
      expect(container.read(chatDraftProvider).text, '');
      await run(tester);
    });
    for (final includeChat in [true, false]) { // 在「我的」页清空，在聊天里说「清理数据」
      testWidgets('清空了测试数据（${includeChat ? '「我的」页' : '聊天里'}）：输入框也清空', (tester) async {
        await open(tester);
        await tester.enterText(input, '写到一半');
        final container = ProviderScope.containerOf(tester.element(find.byType(MySecretaryApp)));
        container.read(Provider<void>((ref) => resetUserScopedState(ref, includeChat: includeChat)));
        await run(tester);
        expect(text(tester), '');
      });
    }
    testWidgets('任务详情的输入框不带这份字，写了也不带走', (tester) async {
      await open(tester);
      await tester.enterText(input, '写到一半');
      final router = GoRouter.of(tester.element(input));
      router.push('/task/1');
      await run(tester);
      final here = find.descendant(of: find.byType(TaskDetailPage), matching: input);
      expect(tester.widget<TextField>(here).controller!.text, '');
      await tester.enterText(here, '推迟一小时');
      router.pop();
      await run(tester);
      expect(text(tester), '写到一半');
    });
  });

  group('换上一份新的草稿', () {
    late ProviderContainer container;
    setUp(() => container = ProviderContainer(overrides: [
      authProvider.overrideWith((_) => LoggedInAuth()), chatProvider.overrideWith((_) => FakeChatNotifier()), speechOutputProvider.overrideWithValue(FakeSpeech()),
    ]));
    tearDown(() => container.dispose());
    Future<void> show(WidgetTester tester) async {
      await tester.pumpWidget(UncontrolledProviderScope(container: container, child: testMaterialApp(theme: AppTheme.light, home: const Scaffold(
        body: Align(alignment: Alignment.bottomCenter, child: ChatComposer(keepsDraft: true)),
      ))));
      await tester.pump();
    }
    void append(String line) => container.read(chatDraftProvider.notifier).update((draft) => draft.withLine(line));
    // 输入框最多露四行：接上的那句在最后一行，要看得到
    void expectLastLineSeen(WidgetTester tester) {
      final scroll = tester.widget<TextField>(input).scrollController!.position;
      expect(scroll.maxScrollExtent, greaterThan(0), reason: '例子要长到得滚动');
      expect(scroll.pixels, scroll.maxScrollExtent);
      expect(tester.widget<TextField>(input).controller!.selection.baseOffset, text(tester).length, reason: '接着打字是在最后');
    }
    final long = List.filled(6, '后天下午跟张三开会').join('\n');

    testWidgets('输入框正开着：字马上变，滚到最后一行', (tester) async {
      await show(tester);
      await tester.enterText(input, long);
      append('开始练俯卧撑');
      await tester.pump();
      await tester.pump();
      expect(text(tester), '$long\n开始练俯卧撑');
      expectLastLineSeen(tester);
    });
    testWidgets('输入框是之后才建的：字在里面，也滚到最后一行', (tester) async {
      container.read(chatDraftProvider).text = long;
      append('开始练俯卧撑');
      await show(tester);
      await tester.pump();
      expect(text(tester), '$long\n开始练俯卧撑');
      expectLastLineSeen(tester);
    });
    testWidgets('换上以后接着打字、切走，记下的是新的那份', (tester) async {
      await show(tester);
      append('开始练俯卧撑');
      await tester.pump();
      await tester.enterText(input, '开始练俯卧撑，我只有周二周四有空');
      expect(container.read(chatDraftProvider).text, '开始练俯卧撑，我只有周二周四有空');
    });
  });

  group('说话说出来的', () {
    late FakeChatNotifier chat;
    late FakeConnector connector;
    late ProviderContainer container;
    setUp(() {
      chat = FakeChatNotifier();
      connector = FakeConnector();
      container = ProviderContainer(overrides: [
        authProvider.overrideWith((_) => LoggedInAuth()),
        chatProvider.overrideWith((_) => chat),
        speechOutputProvider.overrideWithValue(FakeSpeech()),
      ]);
    });
    tearDown(() => container.dispose());

    // 每次换一个 key：上一个输入框销毁，再开一个新的，和切标签一样
    Future<void> show(WidgetTester tester, String key) async {
      await tester.pumpWidget(UncontrolledProviderScope(
        container: container,
        child: testMaterialApp(theme: AppTheme.light, home: Scaffold(body: Align(
          alignment: Alignment.bottomCenter,
          child: ChatComposer(
            key: ValueKey(key), keepsDraft: true,
            voiceFactory: () => VoiceInputController(capture: FakeCapture(), connector: connector, tokens: FakeTokens()),
          ),
        ))),
      ));
      await tester.pump();
    }
    Future<TestGesture> speak(WidgetTester tester, String partial) async {
      final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
      await tester.pump(const Duration(milliseconds: 50));
      await tester.pump(const Duration(milliseconds: 50));
      connector.connections.last
        ..serverSends(const VoiceReady())
        ..serverSends(VoicePartial(0, partial));
      await tester.pump(const Duration(milliseconds: 50));
      return gesture;
    }

    // 最后一次实时识别的，常常和最终结果一模一样
    for (final (before, live) in [('', '明天'), ('', '明天开会。'), ('提醒我', '明天开会。')]) {
      testWidgets('切走再回来字还在，发出去仍算说话输入的（说之前写了「$before」，实时识别「$live」）', (tester) async {
        await show(tester, 'a');
        await tester.enterText(input, before);
        final gesture = await speak(tester, live);
        await gesture.up();
        for (var i = 0; i < 4; i++) {
          await tester.pump(const Duration(milliseconds: 50));
        }
        connector.connections.last.serverSends(const VoiceDone('明天开会。', 'stop'));
        await tester.pump(const Duration(milliseconds: 50));
        await tester.pump(const Duration(milliseconds: 50));

        await show(tester, 'b');
        expect(text(tester), '$before明天开会。');
        await tester.tap(send);
        await tester.pump();
        expect((chat.sent.single.content, chat.sent.single.inputType), ('$before明天开会。', 2));
      });
    }
    testWidgets('正在说话时页面没了：留下说话以前写的，不留半句识别结果', (tester) async {
      await show(tester, 'a');
      await tester.enterText(input, '提醒我');
      final gesture = await speak(tester, '明天下');
      expect(text(tester), '提醒我明天下');
      await show(tester, 'b');
      expect(text(tester), '提醒我');
      await gesture.cancel();
      await tester.pump(const Duration(seconds: 1));
    });

    Future<void> settle(WidgetTester tester) async {
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 50));
      }
    }
    final clear = find.byKey(const Key('voice-clear'));

    testWidgets('切走再回来清除按钮还在，点了回到说之前的字', (tester) async {
      await show(tester, 'a');
      await tester.enterText(input, '提醒我');
      final gesture = await speak(tester, '明天');
      await gesture.up();
      await settle(tester);
      connector.connections.last.serverSends(const VoiceDone('明天开会。', 'stop'));
      await settle(tester);

      await show(tester, 'b');
      await tester.tap(clear);
      await tester.pump();
      expect(text(tester), '提醒我');
    });

    testWidgets('上滑后整理中就离开页面：不发送，说之前的字加已收到的字幕留在草稿里', (tester) async {
      await show(tester, 'a');
      await tester.enterText(input, '提醒我');
      final gesture = await speak(tester, '明天开会');
      await gesture.moveBy(const Offset(0, -80));
      await gesture.up();
      await settle(tester);

      await show(tester, 'b');
      await settle(tester);
      expect(text(tester), '提醒我明天开会');
      expect(chat.sent, isEmpty);
      await tester.tap(send);
      await tester.pump();
      expect((chat.sent.single.content, chat.sent.single.inputType), ('提醒我明天开会', 2));
    });

    for (final (name, slide, release) in [('原地松开后整理中', 0.0, true), ('下滑后整理中', 40.0, true), ('停在发送状态还没松手', -80.0, false)]) {
      testWidgets('$name就离开页面：和原来一样，只留说之前的字', (tester) async {
        await show(tester, 'a');
        await tester.enterText(input, '提醒我');
        final gesture = await speak(tester, '明天开会');
        if (slide != 0) await gesture.moveBy(Offset(0, slide));
        if (release) await gesture.up();
        await settle(tester);

        await show(tester, 'b');
        expect(text(tester), '提醒我');
        expect(chat.sent, isEmpty);
        if (!release) await gesture.cancel();
        await tester.pump(const Duration(seconds: 1));
      });
    }

    // 和 main.dart 一样的结构：聊天、日历在 ShellRoute 里，详情页盖在整个外壳上面
    Future<GoRouter> showRouter(WidgetTester tester) async {
      Widget page(String name) => Scaffold(body: Align(
            alignment: Alignment.bottomCenter,
            child: ChatComposer(
              key: ValueKey(name), keepsDraft: true,
              voiceFactory: () => VoiceInputController(capture: FakeCapture(), connector: connector, tokens: FakeTokens()),
            ),
          ));
      final router = GoRouter(initialLocation: '/chat', routes: [
        ShellRoute(builder: (_, __, child) => child, routes: [
          GoRoute(path: '/chat', builder: (_, __) => page('chat')),
          GoRoute(path: '/calendar', builder: (_, __) => page('calendar')),
        ]),
        GoRoute(path: '/task', builder: (_, __) => const Scaffold()),
      ]);
      addTearDown(router.dispose);
      await tester.pumpWidget(UncontrolledProviderScope(
        container: container,
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();
      return router;
    }
    Future<void> swipeUp(WidgetTester tester) async {
      final gesture = await speak(tester, '明天开会');
      await gesture.moveBy(const Offset(0, -80));
      await gesture.up();
      await settle(tester);
    }

    testWidgets('上滑后切标签，过渡动画里结果回来了：不发送，字只有一份', (tester) async {
      final router = await showRouter(tester);
      await swipeUp(tester);

      router.go('/calendar');
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.byType(ChatComposer, skipOffstage: false), findsNWidgets(2), reason: '过渡中两个输入框都在');
      connector.connections.last.serverSends(const VoiceDone('明天开会。', 'stop'));
      await tester.pump(const Duration(milliseconds: 50));
      await tester.pump(const Duration(milliseconds: 50));
      expect(chat.sent, isEmpty);

      await tester.pumpAndSettle();
      expect(chat.sent, isEmpty);
      expect(text(tester), '明天开会');
      await tester.tap(send);
      await tester.pump();
      expect(chat.sent.single.content, '明天开会');
    });

    testWidgets('上滑后打开了盖在上面的页面，结果回来了：不发送，回来字还在框里', (tester) async {
      final router = await showRouter(tester);
      await swipeUp(tester);

      router.push('/task');
      await settle(tester);
      await tester.pump(const Duration(milliseconds: 300));
      connector.connections.last.serverSends(const VoiceDone('明天开会。', 'stop'));
      await settle(tester);
      expect(chat.sent, isEmpty);

      router.pop();
      await tester.pumpAndSettle();
      expect(text(tester), '明天开会。');
      expect(chat.sent, isEmpty);
    });
  });
}
