import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/chat/widgets/chat_message_list.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/chat_fakes.dart';
import 'support/clipboard_mock.dart';
import 'support/l10n_host.dart';

class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier() {
    state = const PluginsState();
  }
  @override
  Future<void> load() async {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() => SharedPreferences.setMockInitialValues({}));

  Future<FakeChatNotifier> pumpList(WidgetTester tester, ChatState initial) async {
    final notifier = FakeChatNotifier(initial);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        chatProvider.overrideWith((ref) => notifier),
        pluginsProvider.overrideWith((ref) => _FakePluginsNotifier()),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(body: ChatMessageList(controller: ScrollController())),
      ),
    ));
    await tester.pumpAndSettle();
    return notifier;
  }

  Future<void> copyVia(WidgetTester tester, Finder target) async {
    await tester.longPress(target);
    await tester.pumpAndSettle();
    await tester.tap(find.text('复制'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 3));
  }

  testWidgets('助手回复：复制得到三行原文，不含时间；长按任务行也复制整条消息', (tester) async {
    final clipboard = mockClipboard();
    const content = '明天有两件事：\n· 开会 · 10:00\n· 健身 · 19:00';
    await pumpList(tester, ChatState(messages: [chatMessage('1', content)]));

    await copyVia(tester, find.text('明天有两件事：'));
    expect(clipboard.text, content);

    clipboard.text = null;
    await copyVia(tester, find.text('开会'));
    expect(clipboard.text, content);
  });

  testWidgets('用户自己发的消息也可以复制原文', (tester) async {
    final clipboard = mockClipboard();
    await pumpList(tester, ChatState(messages: [chatMessage('2', '帮我加一个明天十点的会', role: 1)]));

    await copyVia(tester, find.text('帮我加一个明天十点的会'));
    expect(clipboard.text, '帮我加一个明天十点的会');
  });

  testWidgets('主动问候：复制的只有正文，没有「智能问候」标签', (tester) async {
    final clipboard = mockClipboard();
    final greeting = ChatMessage(
      id: 'g1',
      userId: 'u1',
      role: 2,
      content: '早上好，今天有两件事',
      inputType: 1,
      isProactiveGreeting: true,
      countedInQuota: false,
      createdAt: DateTime(2026, 12, 22, 8),
    );
    await pumpList(tester, ChatState(messages: [greeting]));

    await copyVia(tester, find.text('早上好，今天有两件事'));
    expect(clipboard.text, '早上好，今天有两件事');
  });

  testWidgets('菜单开着时聊天被清空：点「复制」照样复制按住的那条', (tester) async {
    final clipboard = mockClipboard();
    final notifier = await pumpList(tester, ChatState(messages: [chatMessage('1', '明天十点开会')]));
    await tester.longPress(find.text('明天十点开会'));
    await tester.pumpAndSettle();
    notifier.emit(const ChatState());
    await tester.pumpAndSettle();
    expect(find.text('明天十点开会'), findsNothing);

    await tester.tap(find.text('复制'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 3));
    expect(clipboard.text, '明天十点开会');
  });

  testWidgets('正在流式输出的那条没有复制菜单；输出结束后有，复制的不含光标', (tester) async {
    final clipboard = mockClipboard();
    final notifier = await pumpList(
      tester,
      ChatState(messages: [chatMessage('1', '已经说完的')], isStreaming: true, streamingContent: '正在说'),
    );

    await tester.longPress(find.text('正在说▌'));
    await tester.pumpAndSettle();
    expect(find.text('复制'), findsNothing);

    notifier.emit(ChatState(messages: [chatMessage('1', '已经说完的'), chatMessage('2', '正在说完了')]));
    await tester.pumpAndSettle();
    await copyVia(tester, find.text('正在说完了'));
    expect(clipboard.text, '正在说完了');
  });

  testWidgets('文字为空、只有插件卡片的每日卡片消息：长按气泡没有菜单', (tester) async {
    mockClipboard();
    final dailyCard = ChatMessage(
      id: 'd1',
      userId: 'u1',
      role: 2,
      content: '',
      inputType: 1,
      isProactiveGreeting: false,
      isPluginDailyCard: true,
      countedInQuota: false,
      createdAt: DateTime(2026, 12, 22, 8),
      pluginCards: [
        const PluginCardRecord(
          pluginId: 'ai-news',
          pluginName: '每日AI新闻',
          card: PluginChatCard(blocks: []),
        ),
      ],
    );
    await pumpList(tester, ChatState(messages: [dailyCard]));

    await tester.longPress(find.text('每日AI新闻'));
    await tester.pumpAndSettle();
    expect(find.text('复制'), findsNothing);
  });
}
