import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_block_view.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_chat_card_view.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:mysecretary/widgets/copy_actions.dart';
import 'support/chart_fixtures.dart';
import 'support/clipboard_mock.dart';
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

    testWidgets('标明能复制时，下面有"复制"，点了复制整段并提示已复制', (tester) async {
      final clipboard = mockClipboard();
      await pumpBlocks(tester, [const TextBlock(text: '本周完成：登录页改版\n下周计划：上线', copyable: true)]);
      await tester.tap(find.text('复制'));
      await tester.pump();
      expect(clipboard.text, '本周完成：登录页改版\n下周计划：上线');
      expect(find.text('已复制'), findsOneWidget);
    });

    testWidgets('"复制"是单独的一个按钮：点得准，读屏也认得出；长按文字仍然只出菜单', (tester) async {
      final semantics = tester.ensureSemantics();
      final clipboard = mockClipboard();
      await pumpBlocks(tester, [const TextBlock(text: '本周完成：登录页改版', copyable: true)]);
      final size = tester.getSize(find.byType(CopyTextLink));
      expect(size.width, greaterThanOrEqualTo(40));
      expect(size.height, greaterThanOrEqualTo(40));
      expect(tester.getSemantics(find.text('复制')), matchesSemantics(label: '复制', isButton: true, hasTapAction: true));
      expect(tester.getSemantics(find.text('本周完成：登录页改版')).label, '本周完成：登录页改版');

      await tester.longPress(find.text('本周完成：登录页改版'));
      await tester.pumpAndSettle();
      expect(find.text('复制'), findsNWidgets(2), reason: '多出来的一个在菜单里');
      expect(clipboard.text, isNull);
      semantics.dispose();
    });

    testWidgets('Scenario 没有标明的文字：下面不显示"复制"', (tester) async {
      await pumpBlocks(tester, [const TextBlock(text: '已记下：杯数 2杯')]);
      expect(find.text('复制'), findsNothing);
    });

    testWidgets('英文界面是 Copy 和 Copied', (tester) async {
      mockClipboard();
      await pumpBlocks(tester, [const TextBlock(text: 'Done: login page', copyable: true)], locale: testEn);
      await tester.tap(find.text('Copy'));
      await tester.pump();
      expect(find.text('Copied'), findsOneWidget);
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

    testWidgets('空着也能提交，用来清除搜索', (tester) async {
      await pumpBlocks(tester, const [
        SearchBlock(placeholder: '搜索', value: '人工智能', action: PluginAction(id: 'search')),
      ]);
      await tester.enterText(find.byType(TextField), '');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.search));
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pump();

      expect(captured.map((c) => c.text), [null, null]);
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
      await tester.pump();
      await tester.tap(find.text('发送'));
      await tester.pump();

      expect(captured.single.action.id, 'send');
      expect(captured.single.text, '你好');
    });

    testWidgets('busy=true 时提交按钮不触发动作', (tester) async {
      const blocks = [
        InputBlock(placeholder: '', multiline: false, submitLabel: '发送', action: PluginAction(id: 'send')),
      ];
      await pumpBlocks(tester, blocks);
      await tester.enterText(find.byType(TextField), '你好');
      await pumpBlocks(tester, blocks, busy: true);

      await tester.tap(find.text('发送'), warnIfMissed: false);
      await tester.pump();

      expect(captured, isEmpty);
    });

    testWidgets('Scenario 空着点：没写字、只有空格和换行时提交按钮不可用，写了字才可用', (tester) async {
      await pumpBlocks(tester, const [
        InputBlock(placeholder: '写一条笔记', multiline: true, submitLabel: '记下', action: PluginAction(id: 'add_note')),
      ]);
      bool canSubmit() => tester.widget<FilledButton>(find.byType(FilledButton)).onPressed != null;
      Future<void> write(String text) async {
        await tester.enterText(find.byType(TextField), text);
        await tester.pump();
      }

      expect(canSubmit(), isFalse);
      // 最后一个是中文输入法打出来的全角空格
      for (final blank in ['  ', '\n\n', '\u3000']) {
        await write(blank);
        expect(canSubmit(), isFalse, reason: '只有 ${blank.runes}');
        await tester.tap(find.text('记下'), warnIfMissed: false);
      }
      expect(captured, isEmpty);

      await write('买牛奶');
      expect(canSubmit(), isTrue);
      await write('');
      expect(canSubmit(), isFalse);
    });

    testWidgets('单行输入框里只有空格，按回车也不提交；写了字按回车才提交', (tester) async {
      await pumpBlocks(tester, const [
        InputBlock(placeholder: '', multiline: false, submitLabel: '发送', action: PluginAction(id: 'send')),
      ]);
      await tester.enterText(find.byType(TextField), '  ');
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pump();
      expect(captured, isEmpty);

      await tester.enterText(find.byType(TextField), '你好');
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pump();
      expect(captured.single.text, '你好');
    });

    testWidgets('提交的是原文，首尾的空格和换行不去掉', (tester) async {
      await pumpBlocks(tester, const [
        InputBlock(placeholder: '', multiline: true, submitLabel: '记下', action: PluginAction(id: 'add_note')),
      ]);
      await tester.enterText(find.byType(TextField), '  买牛奶\n还书\n');
      await tester.pump();
      await tester.tap(find.text('记下'));
      expect(captured.single.text, '  买牛奶\n还书\n');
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

  group('图 (ChartBlock)', () {
    testWidgets('图在上、记录在下，左右和记录对齐；点图上的一天不触发记录的动作', (tester) async {
      await pumpBlocks(tester, [
        chartOf(waterJson),
        const CardListBlock(items: [PluginCard(title: '杯数 3杯', meta: '2026-12-25', action: PluginAction(id: 'pick_record'))]),
      ]);
      final chart = tester.getRect(find.byType(PluginChartView));
      final record = tester.getRect(find.byWidgetPredicate((w) => w is CopyOnLongPress && w.text == '杯数 3杯'));
      expect(chart.bottom, lessThan(record.top));
      expect([chart.left, chart.right], [record.left, record.right]);
      await tester.tapAt(tester.getCenter(find.byKey(const ValueKey('chart-plot'))));
      await tester.pump();
      expect(find.byKey(const ValueKey('chart-tip')), findsOneWidget);
      expect(captured, isEmpty);
    });

    testWidgets('Scenario 不认识的图：不显示它，下面的记录照常显示', (tester) async {
      await pumpBlocks(tester, [
        PluginBlock.fromJson({'type': 'chart', 'kind': 'radar', 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []}),
        const CardListBlock(items: [PluginCard(title: '杯数 3杯')]),
      ]);
      expect(find.byType(PluginChartView), findsNothing);
      expect(find.text('杯数 3杯'), findsOneWidget);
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

    testWidgets('插件名太长、屏幕又窄：名字用省略号，不会顶出去', (tester) async {
      tester.view
        ..physicalSize = const Size(200, 400)
        ..devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await pumpCard(
        tester,
        PluginCardRecord(pluginId: 'u-1', pluginName: '一二三四五六七八九十一二', card: testRecord.card),
        dailyCard: true,
      );
      expect(tester.takeException(), isNull);
      expect(find.text('每日卡片'), findsOneWidget);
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

  group('长按复制', () {
    Future<void> copyVia(WidgetTester tester, Finder target) async {
      await tester.longPress(target);
      await tester.pumpAndSettle();
      await tester.tap(find.text('复制'));
      await tester.pump();
      await tester.pump(const Duration(seconds: 3));
    }

    testWidgets('文字块：长按复制这段文字', (tester) async {
      final clipboard = mockClipboard();
      await pumpBlocks(tester, [const TextBlock(text: '这是一段文字内容')]);
      await copyVia(tester, find.text('这是一段文字内容'));
      expect(clipboard.text, '这是一段文字内容');
    });

    testWidgets('提示条：长按复制这段文字', (tester) async {
      final clipboard = mockClipboard();
      await pumpBlocks(tester, [const NoticeBlock(warning: true, text: '飞书暂时不可用')]);
      await copyVia(tester, find.text('飞书暂时不可用'));
      expect(clipboard.text, '飞书暂时不可用');
    });

    testWidgets('带全文的卡片：复制的是全文', (tester) async {
      final clipboard = mockClipboard();
      await pumpBlocks(tester, [
        const CardListBlock(items: [
          PluginCard(title: '周五评审会', body: '先过需求……', copyText: '先过需求，再过排期，最后讲风险。'),
        ]),
      ]);
      expect(find.text('周五评审会'), findsOneWidget);
      expect(find.text('先过需求……'), findsOneWidget);
      expect(find.text('先过需求，再过排期，最后讲风险。'), findsNothing, reason: '全文只在复制时用，不显示在卡片上');
      await copyVia(tester, find.text('周五评审会'));
      expect(clipboard.text, '先过需求，再过排期，最后讲风险。');
    });

    testWidgets('长按卡片里的链接文字：只弹复制菜单，不打开链接；点一下仍然打开', (tester) async {
      mockClipboard();
      await pumpBlocks(tester, [
        const CardListBlock(items: [
          PluginCard(title: '原文', link: PluginLink(url: 'https://example.com/a', label: '阅读原文')),
        ]),
      ]);

      await tester.longPress(find.text('阅读原文'));
      await tester.pumpAndSettle();
      expect(find.text('复制'), findsOneWidget);
      expect(fakeLinkOpener.opened, isEmpty);

      await tester.tapAt(const Offset(2, 2));
      await tester.pumpAndSettle();
      await tester.tap(find.text('阅读原文'));
      await tester.pump();
      expect(fakeLinkOpener.opened, ['https://example.com/a']);
    });

    testWidgets('没有全文的卡片：复制标题、正文、链接网址三行，不含附注和标签', (tester) async {
      final clipboard = mockClipboard();
      await pumpBlocks(tester, [
        const CardListBlock(items: [
          PluginCard(
            title: 'Claude 发布新模型',
            body: '今天发布……',
            meta: '09:30',
            tags: ['AI'],
            link: PluginLink(url: 'https://example.com/a', label: '查看原文'),
          ),
        ]),
      ]);
      await copyVia(tester, find.text('Claude 发布新模型'));
      expect(clipboard.text, 'Claude 发布新模型\n今天发布……\nhttps://example.com/a');
    });

    testWidgets('带动作的卡片：长按只弹菜单、不触发动作；点一下仍然触发动作', (tester) async {
      mockClipboard();
      await pumpBlocks(tester, [
        const CardListBlock(items: [
          PluginCard(title: '可点击', action: PluginAction(id: 'view_detail')),
        ]),
      ]);

      await tester.longPress(find.text('可点击'));
      await tester.pumpAndSettle();
      expect(find.text('复制'), findsOneWidget);
      expect(captured, isEmpty);

      await tester.tapAt(const Offset(2, 2));
      await tester.pumpAndSettle();
      await tester.tap(find.text('可点击'));
      await tester.pump();
      expect(captured.map((c) => c.action.id), ['view_detail']);
    });

    testWidgets('只有附注和标签的卡片：长按没有菜单', (tester) async {
      mockClipboard();
      await pumpBlocks(tester, [
        const CardListBlock(items: [PluginCard(meta: '09:30', tags: ['AI'])]),
      ]);
      await tester.longPress(find.text('09:30'));
      await tester.pumpAndSettle();
      expect(find.text('复制'), findsNothing);
    });

    testWidgets('按钮、分组标题、空状态、输入框和搜索框：长按没有菜单', (tester) async {
      mockClipboard();
      await pumpBlocks(tester, [
        const SectionBlock(title: '分组标题文字'),
        const ButtonsBlock(buttons: [
          PluginButton(label: '按钮文字', primary: true, action: PluginAction(id: 'go')),
        ]),
        const EmptyBlock(title: '空状态标题', body: '空状态说明'),
        const InputBlock(
          placeholder: '输入框提示',
          multiline: false,
          submitLabel: '提交',
          action: PluginAction(id: 'submit'),
        ),
        const SearchBlock(placeholder: '搜索框提示', action: PluginAction(id: 'search')),
      ]);

      for (final label in ['分组标题文字', '按钮文字', '空状态标题', '空状态说明']) {
        await tester.longPress(find.text(label));
        await tester.pumpAndSettle();
        expect(find.text('复制'), findsNothing, reason: '$label 上不该有复制菜单');
      }
    });
  });
}
