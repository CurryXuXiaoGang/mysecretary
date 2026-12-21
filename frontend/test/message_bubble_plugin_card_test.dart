import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/chat/widgets/message_bubble.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/l10n_host.dart';

PluginCardRecord _record({String pluginId = 'ai-news'}) => PluginCardRecord(
  pluginId: pluginId,
  pluginName: '每日AI新闻',
  card: PluginChatCard(
    title: '今日 AI 新闻',
    blocks: [TextBlock(text: 'GPT 新动态出来了')],
  ),
);

class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(PluginsState initial) { state = initial; }
  @override Future<void> load() async {}
  @override Future<void> install(String id) async {}
  @override Future<void> uninstall(String id) async {}
}

PluginSummary _installedPlugin({String id = 'ai-news'}) => PluginSummary(
  id: id, name: '每日AI新闻', intro: '…',
  icon: const PluginIcon(glyph: '新', color: '#F59E0B'),
  needsAccount: false, hasDailyCard: true, installed: true,
);

Future<void> pumpBubble(WidgetTester tester, ChatMessage message,
    {PluginsState? pluginsState, Locale locale = testZh}) async {
  final router = GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(
        path: '/',
        builder: (_, __) => Scaffold(body: MessageBubble(message: message)),
      ),
      GoRoute(
          path: '/plugin/:id',
          builder: (_, __) => const Scaffold(body: Center(child: Text('plugin-page')))),
      GoRoute(
          path: '/plugins/:id',
          builder: (_, __) => const Scaffold(body: Center(child: Text('detail-page')))),
    ],
  );
  await tester.pumpWidget(ProviderScope(
    overrides: [
      pluginsProvider.overrideWith(
          (ref) => _FakePluginsNotifier(pluginsState ?? const PluginsState())),
    ],
    child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router, locale: locale),
  ));
  await tester.pumpAndSettle();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final baseMsg = ChatMessage(
    id: 'm1', userId: 'u1', role: 2,
    content: '这里是回复内容',
    inputType: 1, isProactiveGreeting: false,
    countedInQuota: false, createdAt: DateTime(2026, 12, 20),
  );

  testWidgets('英文界面：卡片底部为 Open plugin，每日卡片标签为 Daily card', (tester) async {
    final msg = ChatMessage(
      id: 'm6', userId: 'u1', role: 2, content: '',
      inputType: 1, isProactiveGreeting: false,
      isPluginDailyCard: true,
      countedInQuota: false, createdAt: DateTime(2026, 12, 20),
      pluginCards: [_record()],
    );
    await pumpBubble(tester, msg, locale: testEn);
    expect(find.text('Open plugin'), findsOneWidget);
    expect(find.text('Daily card'), findsOneWidget);
  });

  testWidgets('无卡片：只渲染文字，不出现"打开插件"', (tester) async {
    await pumpBubble(tester, baseMsg);
    expect(find.text('这里是回复内容'), findsOneWidget);
    expect(find.text('打开插件'), findsNothing);
  });

  testWidgets('有卡片：在文字下方渲染，显示插件名', (tester) async {
    final msg = ChatMessage(
      id: 'm2', userId: 'u1', role: 2,
      content: '找到了 AI 新闻',
      inputType: 1, isProactiveGreeting: false,
      countedInQuota: false, createdAt: DateTime(2026, 12, 20),
      pluginCards: [_record()],
    );
    await pumpBubble(tester, msg);
    expect(find.text('找到了 AI 新闻'), findsOneWidget);
    expect(find.text('每日AI新闻'), findsOneWidget);
    expect(find.text('打开插件'), findsOneWidget);
  });

  testWidgets('已安装插件：点击"打开插件"导航到 /plugin/:id', (tester) async {
    final msg = ChatMessage(
      id: 'm3', userId: 'u1', role: 2, content: '回复',
      inputType: 1, isProactiveGreeting: false,
      countedInQuota: false, createdAt: DateTime(2026, 12, 20),
      pluginCards: [_record(pluginId: 'ai-news')],
    );
    await pumpBubble(tester, msg,
        pluginsState: PluginsState(plugins: [_installedPlugin()]));
    await tester.tap(find.text('打开插件'));
    await tester.pumpAndSettle();
    expect(find.text('plugin-page'), findsOneWidget);
  });

  testWidgets('未安装插件：点击"打开插件"导航到 /plugins/:id', (tester) async {
    final msg = ChatMessage(
      id: 'm4', userId: 'u1', role: 2, content: '回复',
      inputType: 1, isProactiveGreeting: false,
      countedInQuota: false, createdAt: DateTime(2026, 12, 20),
      pluginCards: [_record(pluginId: 'ai-news')],
    );
    await pumpBubble(tester, msg);
    await tester.tap(find.text('打开插件'));
    await tester.pumpAndSettle();
    expect(find.text('detail-page'), findsOneWidget);
  });

  testWidgets('isPluginDailyCard + 空 content：不渲染空文字块，卡片正常显示', (tester) async {
    final msg = ChatMessage(
      id: 'm5', userId: 'u1', role: 2, content: '',
      inputType: 1, isProactiveGreeting: false,
      isPluginDailyCard: true,
      countedInQuota: false, createdAt: DateTime(2026, 12, 20),
      pluginCards: [_record()],
    );
    await pumpBubble(tester, msg);
    // 卡片内容正常渲染
    expect(find.text('每日AI新闻'), findsOneWidget);
    expect(find.text('打开插件'), findsOneWidget);
  });
}
