import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/chat/widgets/message_bubble.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/chart_fixtures.dart';
import 'support/clipboard_mock.dart';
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
    {PluginsState? pluginsState, Locale locale = testZh, List<Override> extraOverrides = const []}) async {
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
      ...extraOverrides,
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

  group('回复里的任务那一行', () {
    Future<(Rect, Rect)> place(WidgetTester tester, String title, {double scale = 1}) async {
      tester.view
        ..physicalSize = const Size(320, 568)
        ..devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearAllTestValues);
      await pumpBubble(tester, ChatMessage(
        id: 'm9', userId: 'u1', role: 2, content: '排好了\n· $title · 19:30-19:50',
        inputType: 1, isProactiveGreeting: false,
        countedInQuota: false, createdAt: DateTime(2026, 12, 20),
      ));
      expect(tester.takeException(), isNull);
      return (tester.getRect(find.text(title)), tester.getRect(find.text('19:30-19:50')));
    }

    testWidgets('任务名在左、时间在右，任务名长了自己折行', (tester) async {
      for (final title in ['跑步', '朗读三分钟并录音再听一遍']) {
        final (name, time) = await place(tester, title);
        expect(time.left, greaterThan(name.right), reason: title);
        expect(time.center.dy, name.center.dy, reason: title);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('窄屏加大字号，时间旁边留不下两个字：时间写到下面，不溢出', (tester) async {
      final (name, time) = await place(tester, '跪姿俯卧撑', scale: 2);
      expect(time.top, greaterThanOrEqualTo(name.bottom));
      expect(name.height, 45, reason: '任务名不会一个字一行');
    });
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

  testWidgets('Scenario 复制一段文字：卡片里写好的周报下面有"复制"，在"打开插件"上面；点了复制整份', (tester) async {
    final clipboard = mockClipboard();
    const report = '本周完成：登录页改版\n遇到的问题：暂无';
    final msg = ChatMessage(
      id: 'm7', userId: 'u1', role: 2, content: '写好了',
      inputType: 1, isProactiveGreeting: false,
      countedInQuota: false, createdAt: DateTime(2026, 12, 20),
      pluginCards: const [
        PluginCardRecord(
          pluginId: 'u-abc12345', pluginName: '周报助手',
          card: PluginChatCard(blocks: [TextBlock(text: report, copyable: true)]),
        ),
      ],
    );
    await pumpBubble(tester, msg);
    expect(tester.getTopLeft(find.text('复制')).dy, lessThan(tester.getTopLeft(find.text('打开插件')).dy));
    await tester.tap(find.text('复制'));
    await tester.pump();
    expect(clipboard.text, report);
    expect(find.text('已复制'), findsOneWidget);
  });

  testWidgets('没有标明能复制的卡片：下面没有"复制"', (tester) async {
    final msg = ChatMessage(
      id: 'm8', userId: 'u1', role: 2, content: '记好了',
      inputType: 1, isProactiveGreeting: false,
      countedInQuota: false, createdAt: DateTime(2026, 12, 20),
      pluginCards: [_record()],
    );
    await pumpBubble(tester, msg);
    expect(find.text('复制'), findsNothing);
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

  // ---- 长按复制 ----
  ChatMessage withCards(List<PluginBlock> blocks, {String content = '给你找到了这些'}) => ChatMessage(
        id: 'mc', userId: 'u1', role: 2, content: content,
        inputType: 1, isProactiveGreeting: false,
        countedInQuota: false, createdAt: DateTime(2026, 12, 20),
        pluginCards: [
          PluginCardRecord(
            pluginId: 'feishu-notes',
            pluginName: '飞书笔记',
            card: PluginChatCard(blocks: blocks),
          ),
        ],
      );

  Future<void> copyVia(WidgetTester tester, Finder target) async {
    await tester.longPress(target);
    await tester.pumpAndSettle();
    await tester.tap(find.text('复制'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 3));
  }

  testWidgets('长按带全文的卡片：复制的是全文，不含整条消息的文字', (tester) async {
    final clipboard = mockClipboard();
    await pumpBubble(
      tester,
      withCards([
        const CardListBlock(items: [
          PluginCard(title: '周五评审会', body: '先过需求……', copyText: '先过需求，再过排期，最后讲风险。'),
        ]),
      ]),
    );

    expect(find.text('先过需求……'), findsOneWidget);
    expect(find.text('先过需求，再过排期，最后讲风险。'), findsNothing, reason: '全文只在复制时用，不显示在卡片上');
    await copyVia(tester, find.text('周五评审会'));
    expect(clipboard.text, '先过需求，再过排期，最后讲风险。');
  });

  testWidgets('长按卡片里的链接文字：只弹复制菜单，不打开链接，复制的是这张卡片', (tester) async {
    final clipboard = mockClipboard();
    final opened = <Uri>[];
    final opener = LinkOpener(launch: (uri, {mode = LaunchMode.platformDefault}) async {
      opened.add(uri);
      return true;
    });
    await pumpBubble(
      tester,
      withCards([
        const CardListBlock(items: [
          PluginCard(title: '周五评审会', link: PluginLink(url: 'https://example.com/a', label: '查看原文')),
        ]),
      ]),
      extraOverrides: [linkOpenerProvider.overrideWithValue(opener)],
    );

    await tester.longPress(find.text('查看原文'));
    await tester.pumpAndSettle();
    expect(find.text('复制'), findsOneWidget);
    expect(opened, isEmpty);

    await tester.tap(find.text('复制'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 3));
    expect(clipboard.text, '周五评审会\nhttps://example.com/a');
  });

  testWidgets('长按没有全文的卡片：复制标题、正文、链接网址三行', (tester) async {
    final clipboard = mockClipboard();
    await pumpBubble(
      tester,
      withCards([
        const CardListBlock(items: [
          PluginCard(
            title: 'Claude 发布新模型',
            body: '今天发布……',
            meta: '09:30',
            tags: ['AI'],
            link: PluginLink(url: 'https://example.com/a', label: '查看原文'),
          ),
        ]),
      ]),
    );

    await copyVia(tester, find.text('Claude 发布新模型'));
    expect(clipboard.text, 'Claude 发布新模型\n今天发布……\nhttps://example.com/a');
  });

  testWidgets('长按卡片以外的气泡文字：复制整条消息，不含卡片内容', (tester) async {
    final clipboard = mockClipboard();
    await pumpBubble(
      tester,
      withCards([
        const CardListBlock(items: [PluginCard(title: '周五评审会', body: '先过需求……')]),
      ]),
    );

    await copyVia(tester, find.text('给你找到了这些'));
    expect(clipboard.text, '给你找到了这些');
  });

  testWidgets('卡片里的文字块和提示条：长按各自复制自己的文字', (tester) async {
    final clipboard = mockClipboard();
    await pumpBubble(
      tester,
      withCards([
        const TextBlock(text: '共 3 条笔记，下面是最新的'),
        const NoticeBlock(warning: true, text: '飞书暂时不可用'),
      ]),
    );

    await copyVia(tester, find.text('共 3 条笔记，下面是最新的'));
    expect(clipboard.text, '共 3 条笔记，下面是最新的');

    clipboard.text = null;
    await copyVia(tester, find.text('飞书暂时不可用'));
    expect(clipboard.text, '飞书暂时不可用');
  });

  testWidgets('点卡片里的链接仍然打开链接，不弹复制菜单', (tester) async {
    mockClipboard();
    final opened = <Uri>[];
    final opener = LinkOpener(launch: (uri, {mode = LaunchMode.platformDefault}) async {
      opened.add(uri);
      return true;
    });
    await pumpBubble(
      tester,
      withCards([
        const CardListBlock(items: [
          PluginCard(title: '周五评审会', link: PluginLink(url: 'https://example.com/a', label: '查看原文')),
        ]),
      ]),
      extraOverrides: [linkOpenerProvider.overrideWithValue(opener)],
    );

    await tester.tap(find.text('查看原文'));
    await tester.pumpAndSettle();

    expect(opened, [Uri.parse('https://example.com/a')]);
    expect(find.text('复制'), findsNothing);
  });

  group('卡片里的图', () {
    ChatMessage answer() => ChatMessage(
          id: '9', userId: '1', role: 2, content: '12 月 24 日 62.4 公斤，比上个月少了 1.6 公斤。', inputType: 1,
          isProactiveGreeting: false, countedInQuota: true, createdAt: DateTime(2026, 12, 25),
          pluginCards: [
            PluginCardRecord(
              pluginId: 'u-abcd1234',
              pluginName: '体重记录',
              card: PluginChatCard(blocks: [chartOf(weightJson), const TextBlock(text: '点"打开插件"看全部')]),
            ),
          ],
        );

    testWidgets('图画在卡片里，下面是那句"看全部"；点一天看得到那天的数', (tester) async {
      await pumpBubble(tester, answer());
      final chart = tester.getRect(find.byType(PluginChartView));
      expect(chart.bottom, lessThan(tester.getRect(find.text('点"打开插件"看全部')).top));
      await tester.tapAt(tester.getCenter(find.byKey(const ValueKey('chart-plot'))));
      await tester.pump();
      expect(find.byKey(const ValueKey('chart-tip')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('Scenario 长按图复制：复制的是图上面的文字，不是整条消息', (tester) async {
      final clipboard = mockClipboard();
      await pumpBubble(tester, answer());
      await tester.longPress(find.byKey(const ValueKey('chart-plot')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('复制'));
      await tester.pumpAndSettle();
      expect(clipboard.text, '62.4 公斤\n12-24，比 11-26 少了 1.6 公斤');
      await tester.pump(const Duration(seconds: 2));
    });
  });
}
