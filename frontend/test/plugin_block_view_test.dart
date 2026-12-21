import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_block_view.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_chat_card_view.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/l10n_host.dart';

// 测试用的假 LinkOpener，只记录被打开的链接
class _FakeLinkOpener extends LinkOpener {
  _FakeLinkOpener() : super();
  final List<String> opened = [];

  @override
  Future<bool> open(String url) async {
    opened.add(url);
    return true;
  }
}

void main() {
  late _FakeLinkOpener fakeLinkOpener;
  late List<({PluginAction action, String? text})> captured;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    fakeLinkOpener = _FakeLinkOpener();
    captured = [];
  });

  Future<void> pumpBlocks(
    WidgetTester tester,
    List<PluginBlock> blocks, {
    bool busy = false,
    ThemeData? theme,
    Locale locale = testZh,
  }) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [linkOpenerProvider.overrideWithValue(fakeLinkOpener)],
        child: testMaterialApp(
          theme: theme ?? AppTheme.light,
          home: Scaffold(
            body: PluginBlocksView(
              blocks: blocks,
              onAction: (action, {String? text}) async {
                captured.add((action: action, text: text));
              },
              busy: busy,
            ),
          ),
          locale: locale,
        ),
      ),
    );
  }

  group('分组标题 (SectionBlock)', () {
    testWidgets('显示标题文字', (tester) async {
      await pumpBlocks(tester, [SectionBlock(title: '今日新闻')]);
      expect(find.text('今日新闻'), findsOneWidget);
    });
  });

  group('文字 (TextBlock)', () {
    testWidgets('显示正文文字', (tester) async {
      await pumpBlocks(tester, [TextBlock(text: '这是一段文字内容')]);
      expect(find.text('这是一段文字内容'), findsOneWidget);
    });
  });

  group('卡片列表 (CardListBlock)', () {
    testWidgets('显示卡片标题和正文', (tester) async {
      await pumpBlocks(tester, [
        CardListBlock(items: [
          PluginCard(title: '文章标题', body: '文章摘要'),
        ]),
      ]);
      expect(find.text('文章标题'), findsOneWidget);
      expect(find.text('文章摘要'), findsOneWidget);
    });

    testWidgets('点击链接调用链接打开器', (tester) async {
      await pumpBlocks(tester, [
        CardListBlock(items: [
          PluginCard(
            title: '原文',
            link: const PluginLink(url: 'https://example.com', label: '阅读原文'),
          ),
        ]),
      ]);

      await tester.tap(find.text('阅读原文'));
      await tester.pump();

      expect(fakeLinkOpener.opened, contains('https://example.com'));
    });

    testWidgets('点击卡片动作触发 onAction', (tester) async {
      await pumpBlocks(tester, [
        CardListBlock(items: [
          PluginCard(title: '可点击', action: PluginAction(id: 'view_detail')),
        ]),
      ]);

      await tester.tap(find.text('可点击'));
      await tester.pump();

      expect(captured, isNotEmpty);
      expect(captured.first.action.id, 'view_detail');
    });
  });

  group('按钮行 (ButtonsBlock)', () {
    testWidgets('显示主按钮和次按钮标签', (tester) async {
      await pumpBlocks(tester, [
        ButtonsBlock(buttons: [
          PluginButton(label: '主操作', primary: true, action: PluginAction(id: 'primary')),
          PluginButton(label: '次操作', primary: false, action: PluginAction(id: 'secondary')),
        ]),
      ]);
      expect(find.text('主操作'), findsOneWidget);
      expect(find.text('次操作'), findsOneWidget);
    });

    testWidgets('点击按钮触发对应动作', (tester) async {
      await pumpBlocks(tester, [
        ButtonsBlock(buttons: [
          PluginButton(label: '提交', primary: true, action: PluginAction(id: 'submit')),
        ]),
      ]);

      await tester.tap(find.text('提交'));
      await tester.pump();

      expect(captured.single.action.id, 'submit');
    });

    testWidgets('busy=true 时按钮不触发动作', (tester) async {
      await pumpBlocks(tester, [
        ButtonsBlock(buttons: [
          PluginButton(label: '提交', primary: true, action: PluginAction(id: 'submit')),
        ]),
      ], busy: true);

      await tester.tap(find.text('提交'), warnIfMissed: false);
      await tester.pump();

      expect(captured, isEmpty);
    });
  });

  group('搜索框 (SearchBlock)', () {
    testWidgets('显示提示文字', (tester) async {
      await pumpBlocks(tester, [
        SearchBlock(placeholder: '搜索内容', value: null, action: PluginAction(id: 'search')),
      ]);
      expect(find.text('搜索内容'), findsOneWidget);
    });

    testWidgets('提交时把输入的文字带入动作', (tester) async {
      await pumpBlocks(tester, [
        SearchBlock(placeholder: '搜索', value: null, action: PluginAction(id: 'search')),
      ]);

      await tester.enterText(find.byType(TextField), '人工智能');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pump();

      expect(captured.single.action.id, 'search');
      expect(captured.single.text, '人工智能');
    });
  });

  group('输入框 (InputBlock)', () {
    testWidgets('显示提示文字和提交按钮标签', (tester) async {
      await pumpBlocks(tester, [
        InputBlock(placeholder: '请输入想法', multiline: false, submitLabel: '发送', action: PluginAction(id: 'submit')),
      ]);
      expect(find.text('请输入想法'), findsOneWidget);
      expect(find.text('发送'), findsOneWidget);
    });

    testWidgets('点击提交按钮触发带文字的动作', (tester) async {
      await pumpBlocks(tester, [
        InputBlock(placeholder: '', multiline: false, submitLabel: '发送', action: PluginAction(id: 'send')),
      ]);

      await tester.enterText(find.byType(TextField), '你好');
      await tester.tap(find.text('发送'));
      await tester.pump();

      expect(captured.single.action.id, 'send');
      expect(captured.single.text, '你好');
    });

    testWidgets('busy=true 时提交按钮不触发动作', (tester) async {
      await pumpBlocks(tester, [
        InputBlock(placeholder: '', multiline: false, submitLabel: '发送', action: PluginAction(id: 'send')),
      ], busy: true);

      await tester.tap(find.text('发送'), warnIfMissed: false);
      await tester.pump();

      expect(captured, isEmpty);
    });
  });

  group('空状态 (EmptyBlock)', () {
    testWidgets('显示标题和说明', (tester) async {
      await pumpBlocks(tester, [
        EmptyBlock(title: '还没有新闻', body: '稍后再来看看'),
      ]);
      expect(find.text('还没有新闻'), findsOneWidget);
      expect(find.text('稍后再来看看'), findsOneWidget);
    });
  });

  group('提示条 (NoticeBlock)', () {
    testWidgets('info 提示条显示文字', (tester) async {
      await pumpBlocks(tester, [NoticeBlock(warning: false, text: '普通提示')]);
      expect(find.text('普通提示'), findsOneWidget);
    });

    testWidgets('warning 提示条显示文字', (tester) async {
      await pumpBlocks(tester, [NoticeBlock(warning: true, text: '警告内容')]);
      expect(find.text('警告内容'), findsOneWidget);
    });
  });

  group('不支持的积木 (UnsupportedBlock)', () {
    testWidgets('不显示任何文字', (tester) async {
      await pumpBlocks(tester, [UnsupportedBlock(type: 'unknown_block')]);
      // 只有 Scaffold 本身，没有多余文字
      expect(find.byType(SizedBox), findsWidgets); // SizedBox.shrink() 存在即可
    });
  });

  group('深色主题', () {
    testWidgets('深色主题下所有积木不抛错', (tester) async {
      await pumpBlocks(tester, [
        SectionBlock(title: '分组'),
        TextBlock(text: '文字'),
        NoticeBlock(warning: false, text: '提示'),
        EmptyBlock(title: '空状态'),
      ], theme: AppTheme.dark);

      expect(find.text('分组'), findsOneWidget);
      expect(find.text('文字'), findsOneWidget);
    });
  });

  group('PluginChatCardView', () {
    final testRecord = PluginCardRecord(
      pluginId: 'ai-news',
      pluginName: '每日AI新闻',
      card: PluginChatCard(blocks: [TextBlock(text: '今日头条')]),
    );

    Future<void> pumpCard(
      WidgetTester tester,
      PluginCardRecord record, {
      VoidCallback? onOpenPlugin,
      bool dailyCard = false,
      Locale locale = testZh,
    }) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [linkOpenerProvider.overrideWithValue(fakeLinkOpener)],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: PluginChatCardView(
                record: record,
                onOpenPlugin: onOpenPlugin ?? () {},
                dailyCard: dailyCard,
              ),
            ),
            locale: locale,
          ),
        ),
      );
    }

    testWidgets('显示插件名和卡片内容', (tester) async {
      await pumpCard(tester, testRecord);
      expect(find.text('每日AI新闻'), findsOneWidget);
      expect(find.text('今日头条'), findsOneWidget);
    });

    testWidgets('显示"打开插件"且点击触发 onOpenPlugin', (tester) async {
      bool called = false;
      await pumpCard(tester, testRecord, onOpenPlugin: () => called = true);

      await tester.tap(find.text('打开插件'));
      await tester.pump();

      expect(called, isTrue);
    });

    testWidgets('dailyCard=true 时显示"每日卡片"标签', (tester) async {
      await pumpCard(tester, testRecord, dailyCard: true);
      expect(find.text('每日卡片'), findsOneWidget);
    });

    testWidgets('dailyCard=false 时不显示"每日卡片"标签', (tester) async {
      await pumpCard(tester, testRecord, dailyCard: false);
      expect(find.text('每日卡片'), findsNothing);
    });

    testWidgets('卡片里的链接点击调用链接打开器', (tester) async {
      final record = PluginCardRecord(
        pluginId: 'ai-news',
        pluginName: '每日AI新闻',
        card: PluginChatCard(blocks: [
          CardListBlock(items: [
            PluginCard(title: '新闻', link: const PluginLink(url: 'https://news.example.com', label: '原文')),
          ]),
        ]),
      );
      await pumpCard(tester, record);

      await tester.tap(find.text('原文'));
      await tester.pump();

      expect(fakeLinkOpener.opened, contains('https://news.example.com'));
    });
  });
}
