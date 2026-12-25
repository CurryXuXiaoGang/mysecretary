import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/plugins/plugin_page.dart';
import 'package:mysecretary/providers/plugin_page_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/clipboard_mock.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

void main() {
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  // 页面说明书的典型 JSON
  Map<String, dynamic> pageJson({String title = '测试插件', List<Map<String, dynamic>> blocks = const []}) =>
      {'title': title, 'blocks': blocks};

  Future<void> pumpPluginPage(WidgetTester tester, String pluginId, {Locale locale = testZh}) async {
    await tester.pumpWidget(
      ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: PluginPageScreen(pluginId: pluginId),
          locale: locale,
        ),
      ),
    );
  }

  group('加载状态', () {
    testWidgets('加载中显示进度指示器', (tester) async {
      http.body = pageJson(title: '每日AI新闻');

      await pumpPluginPage(tester, 'ai-news');
      await tester.pump(); // 第一帧：load() 已发出但还未 await 结束

      expect(find.byType(CircularProgressIndicator), findsOneWidget);

      // 排干 Dio 拦截器链的 pending timer，避免 test framework 断言失败
      await tester.pumpAndSettle();
    });

    testWidgets('加载成功显示页面积木', (tester) async {
      http.body = pageJson(title: '每日AI新闻', blocks: [
        {'type': 'text', 'text': '今日内容'},
      ]);

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      expect(find.text('今日内容'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsNothing);
    });
  });

  group('加载失败', () {
    testWidgets('英文界面：加载失败时按钮为 Retry', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      http.statusOf = (_) => 403;
      http.body = {'message': '请先安装这个插件'};
      await pumpPluginPage(tester, 'ai-news', locale: testEn);
      await tester.pumpAndSettle();
      expect(find.text('Retry'), findsOneWidget);
    });

    testWidgets('失败时显示错误文字和重试按钮', (tester) async {
      http.statusOf = (_) => 403;
      http.body = {'message': '请先安装这个插件'};

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      expect(find.text('请先安装这个插件'), findsOneWidget);
      expect(find.text('重试'), findsOneWidget);
    });

    testWidgets('点击重试重新发请求', (tester) async {
      http.statusOf = (_) => 403;
      http.body = {'message': '请先安装这个插件'};

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      // 修改 FakeHttp 让下一次请求成功
      http.statusOf = (_) => 200;
      http.body = pageJson(title: '成功页面', blocks: [
        {'type': 'text', 'text': '已重试成功'},
      ]);

      await tester.tap(find.text('重试'));
      await tester.pumpAndSettle();

      expect(find.text('已重试成功'), findsOneWidget);
      expect(find.text('重试'), findsNothing);
    });
  });

  group('动作 busy 保护', () {
    test('busy 中 runAction 直接返回 null 且不多发请求', () async {
      http.body = pageJson(title: '测试', blocks: []);
      final notifier = PluginPageNotifier('ai-news');

      // Dio v5 拦截器链需要多个事件循环才能完成，循环等待直到 load() 返回
      for (var i = 0; i < 20 && notifier.state.loading; i++) {
        await Future<void>.delayed(Duration.zero);
      }
      expect(notifier.state.page, isNotNull);
      expect(notifier.state.busy, isFalse);

      // 触发第一个 runAction，不 await，此时 busy 立即变为 true
      http.body = {'page': null, 'toast': '完成'};
      final first = notifier.runAction(PluginAction(id: 'do_something'));
      expect(notifier.state.busy, isTrue, reason: 'busy 应在 await 之前同步置 true');

      // 此时再触发第二个 runAction，应立即返回 null
      final second = notifier.runAction(PluginAction(id: 'do_something'));
      expect(await second, isNull, reason: 'busy 中的 runAction 应直接返回 null');

      await first;
      // 第一个动作完成后 busy 应为 false
      expect(notifier.state.busy, isFalse);
      // 只有 1 次 load + 1 次 action，不多于 2 条
      expect(http.requests.where((r) => r.path.contains('/actions')).length, 1);
    });
  });

  group('Toast 显示', () {
    testWidgets('动作返回 toast 时显示底部提示条', (tester) async {
      http.bodyOf = (options) {
        if (options.path.contains('/actions')) {
          return {'page': null, 'toast': '操作成功，已为你生成摘要'};
        }
        return pageJson(title: '测试', blocks: [
          {'type': 'buttons', 'buttons': [
            {'label': '触发', 'style': 'primary', 'action': {'id': 'generate'}},
          ]},
        ]);
      };

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      await tester.tap(find.text('触发'));
      await tester.pumpAndSettle();

      expect(find.text('操作成功，已为你生成摘要'), findsOneWidget);
    });
  });

  group('app:open_detail 本地导航', () {
    testWidgets('点击 app:open_detail 按钮导航至详情页，不发动作请求', (tester) async {
      http.body = pageJson(title: '测试', blocks: [
        {'type': 'buttons', 'buttons': [
          {'label': '打开详情', 'style': 'primary', 'action': {'id': 'app:open_detail'}},
        ]},
      ]);

      final router = GoRouter(routes: [
        GoRoute(path: '/', builder: (_, __) => const PluginPageScreen(pluginId: 'ai-news')),
        GoRoute(
          path: '/plugins/:id',
          builder: (_, state) => Text('detail-${state.pathParameters['id']}'),
        ),
      ]);

      await tester.pumpWidget(ProviderScope(
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('打开详情'));
      await tester.pumpAndSettle();

      expect(find.text('detail-ai-news'), findsOneWidget);
      // 没有向服务端发 action 请求
      expect(http.requests.where((r) => r.path.contains('/actions')).length, 0);
    });
  });

  group('输入框提交带文字', () {
    testWidgets('输入框提交时把文字带入 action 请求体', (tester) async {
      http.bodyOf = (options) {
        if (options.path.contains('/actions')) {
          return {'page': null, 'toast': '提交成功'};
        }
        return pageJson(title: '测试', blocks: [
          {'type': 'input', 'placeholder': '请输入', 'multiline': false, 'submitLabel': '发送', 'action': {'id': 'send_text'}},
        ]);
      };

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), '你好世界');
      await tester.pump();
      await tester.tap(find.text('发送'));
      await tester.pumpAndSettle();

      final actionReq = http.requests.firstWhere((r) => r.path.contains('/actions'));
      expect((actionReq.data as Map<String, dynamic>)['text'], '你好世界');
      expect(find.text('提交成功'), findsOneWidget);
    });
  });

  group('动作返回新页面后的显示', () {
    // 飞书笔记的插件页（feishu-notes.page.ts）：输入框在最上面，下面是笔记
    Map<String, dynamic> notesPage({List<String> notes = const [], String? warning}) => pageJson(title: '飞书笔记', blocks: [
          {'type': 'input', 'placeholder': '写一条笔记', 'multiline': true, 'submitLabel': '记下', 'action': {'id': 'add_note'}},
          if (warning != null) {'type': 'notice', 'tone': 'warning', 'text': warning},
          if (notes.isNotEmpty) ...[
            {'type': 'section', 'title': '12月25日'},
            {'type': 'card_list', 'items': [for (final note in notes) {'title': note}]},
          ],
        ]);

    // 自建插件的插件页（recipe.provider.ts）：50 条记录，点一条就在它下面问要不要删；gone 是删掉的那条
    Map<String, dynamic> recordsPage({int? asking, int? gone}) {
      Map<String, dynamic> records(int from, int to) => {
            'type': 'card_list',
            'items': [
              for (var i = from; i <= to; i++)
                if (i != gone)
                  {'title': '第 $i 杯', 'meta': '2026-12-25', 'action': {'id': 'pick_record', 'payload': {'recordId': '$i'}}},
            ],
          };
      return pageJson(title: '喝水', blocks: [
        {'type': 'text', 'text': '记下每天喝了几杯水'},
        records(1, asking ?? 50),
        if (asking != null) ...[
          {'type': 'notice', 'tone': 'warning', 'text': '删除这条记录？ 第 $asking 杯'},
          {'type': 'buttons', 'buttons': [
            {'label': '删除', 'style': 'primary', 'action': {'id': 'delete_record'}},
            {'label': '取消', 'style': 'secondary', 'action': {'id': 'cancel'}},
          ]},
          records(asking + 1, 50),
        ],
      ]);
    }

    // onAction、status：点了动作之后服务端返回什么
    Future<void> open(
      WidgetTester tester,
      Map<String, dynamic> page, {
      Object onAction = const <String, dynamic>{},
      int status = 200,
    }) async {
      bool isAction(String path) => path.contains('/actions');
      http.bodyOf = (o) => isAction(o.path) ? onAction : page;
      http.statusOf = (o) => isAction(o.path) ? status : 200;
      await pumpPluginPage(tester, 'some-plugin');
      await tester.pumpAndSettle();
    }

    Future<void> write(WidgetTester tester, String text) async {
      await tester.enterText(find.byType(TextField), text);
      await tester.pump();
    }

    String boxText(WidgetTester tester) => tester.widget<TextField>(find.byType(TextField)).controller!.text;

    List<Object?> sentTexts() => [
          for (final r in http.requests)
            if (r.path.contains('/actions')) (r.data as Map<String, dynamic>)['text'],
        ];

    testWidgets('Scenario 记下一条笔记：存上后输入框清空，再点「记下」不会再存一条', (tester) async {
      await open(tester, notesPage(), onAction: {
        'page': notesPage(notes: ['王老师推荐《置身事内》']),
        'toast': '已记到飞书',
      });
      await write(tester, '王老师推荐《置身事内》');
      await tester.tap(find.text('记下'));
      await tester.pumpAndSettle();

      expect(boxText(tester), isEmpty);
      expect(find.text('已记到飞书'), findsOneWidget);

      await tester.tap(find.text('记下'), warnIfMissed: false);
      await tester.pumpAndSettle();
      expect(sentTexts(), ['王老师推荐《置身事内》']);
    });

    testWidgets('Scenario 存上了但列表没取回来：输入框也清空，页面说明已经存好', (tester) async {
      const notice = '已经记到飞书了，只是最近的笔记没取到，稍后再打开看';
      await open(tester, notesPage(notes: ['旧笔记']), onAction: {
        'page': notesPage(warning: notice),
        'toast': '已记到飞书',
      });
      await write(tester, '买牛奶');
      await tester.tap(find.text('记下'));
      await tester.pumpAndSettle();

      expect(boxText(tester), isEmpty);
      expect(find.text('已记到飞书'), findsOneWidget);
      expect(find.text(notice), findsOneWidget);
    });

    testWidgets('返回的内容和原来一模一样，也算新页面：输入框清空', (tester) async {
      await open(tester, notesPage(), onAction: {'page': notesPage(), 'toast': '已记到飞书'});
      await write(tester, '买牛奶');
      await tester.tap(find.text('记下'));
      await tester.pumpAndSettle();
      expect(boxText(tester), isEmpty);
    });

    for (final (name, status, reply) in [
      ('Scenario 没存上（只返回提示）', 200, {'toast': '飞书暂时不可用，请稍后再试'}),
      ('请求失败（500）', 500, {'message': '飞书暂时不可用，请稍后再试'}),
    ]) {
      testWidgets('$name：显示原因，写好的字还在，再点一次就能重新提交', (tester) async {
        await open(tester, notesPage(), onAction: reply, status: status);
        await write(tester, '买牛奶');
        await tester.tap(find.text('记下'));
        await tester.pumpAndSettle();

        expect(find.text('飞书暂时不可用，请稍后再试'), findsOneWidget);
        expect(boxText(tester), '买牛奶');

        await tester.tap(find.text('记下'));
        await tester.pumpAndSettle();
        expect(sentTexts(), ['买牛奶', '买牛奶']);
      });
    }

    testWidgets('Scenario 往下翻着点一条记录：留在原来的位置，确认就在那一条下面', (tester) async {
      await open(tester, recordsPage(), onAction: {'page': recordsPage(asking: 40)});
      await tester.ensureVisible(find.text('第 40 杯'));
      await tester.pump();
      final before = tester.getRect(find.text('第 40 杯'));
      await tester.tap(find.text('第 40 杯'));
      await tester.pumpAndSettle();
      expect(tester.getRect(find.text('第 40 杯')), before);
      final screenHeight = tester.view.physicalSize.height / tester.view.devicePixelRatio;
      expect(tester.getRect(find.text('删除这条记录？ 第 40 杯')).top, greaterThan(before.bottom));
      expect(tester.getRect(find.widgetWithText(OutlinedButton, '取消')).bottom, lessThanOrEqualTo(screenHeight));
    });

    for (final (label, page) in [('取消', recordsPage()), ('删除', recordsPage(gone: 40))]) {
      testWidgets('接着点「$label」：还在原来的位置，不跳回顶部', (tester) async {
        await open(tester, recordsPage(), onAction: {'page': recordsPage(asking: 40)});
        await tester.ensureVisible(find.text('第 40 杯'));
        await tester.pump();
        final before = tester.getRect(find.text('第 39 杯'));
        await tester.tap(find.text('第 40 杯'));
        await tester.pumpAndSettle();
        await tester.pump(const Duration(milliseconds: 500)); // 刚出来的半秒里点了不算
        http.bodyOf = (_) => {'page': page};
        await tester.tap(find.text(label));
        await tester.pumpAndSettle();
        expect(find.textContaining('删除这条记录？'), findsNothing);
        expect(find.text('第 40 杯'), label == '取消' ? findsOneWidget : findsNothing);
        expect(tester.getRect(find.text('第 39 杯')), before);
      });
    }

    testWidgets('新页面只有提示条、没有要选的按钮：照旧回到顶部', (tester) async {
      final blocks = [
        ...recordsPage()['blocks'] as List,
        {'type': 'notice', 'tone': 'warning', 'text': '最近的笔记没取到'},
        {'type': 'text', 'text': '过一会儿再试'},
      ];
      await open(tester, recordsPage(), onAction: {'page': {...recordsPage(), 'blocks': blocks}});
      await tester.ensureVisible(find.text('第 40 杯'));
      await tester.pump();
      await tester.tap(find.text('第 40 杯'));
      await tester.pumpAndSettle();
      expect(find.text('最近的笔记没取到'), findsOneWidget);
      expect(tester.state<ScrollableState>(find.byType(Scrollable).first).position.pixels, 0);
    });

    testWidgets('打开时就有提示和按钮的（比如飞书没连上），不是在问刚点的那条：点了别的照旧回到顶部', (tester) async {
      await open(tester, recordsPage(asking: 1), onAction: {'page': recordsPage()});
      await tester.ensureVisible(find.text('第 40 杯'));
      await tester.pump();
      await tester.tap(find.text('第 40 杯'));
      await tester.pumpAndSettle();
      expect(tester.state<ScrollableState>(find.byType(Scrollable).first).position.pixels, 0);
    });

    testWidgets('翻到下面点一条，只返回提示：停在原来的位置', (tester) async {
      await open(tester, recordsPage(), onAction: {'toast': '这条记录刚刚改过'});
      await tester.ensureVisible(find.text('第 40 杯'));
      await tester.pump();
      final before = tester.getTopLeft(find.text('第 40 杯'));
      await tester.tap(find.text('第 40 杯'));
      await tester.pumpAndSettle();

      expect(find.text('这条记录刚刚改过'), findsOneWidget);
      expect(tester.getTopLeft(find.text('第 40 杯')), before);
    });

    testWidgets('搜索之后，搜索框里是新页面给的搜索词', (tester) async {
      Map<String, dynamic> searchPage({String? value}) => pageJson(blocks: [
            {'type': 'search', 'placeholder': '搜笔记', if (value != null) 'value': value, 'action': {'id': 'search'}},
          ]);
      await open(tester, searchPage(), onAction: {'page': searchPage(value: '王老师')});
      await write(tester, '  王老师 ');
      await tester.tap(find.byIcon(Icons.search));
      await tester.pumpAndSettle();
      expect(boxText(tester), '王老师');
    });

    testWidgets('长按弹出了「复制」，这时换成了新页面：点「复制」照样复制按住的那段', (tester) async {
      final clipboard = mockClipboard();
      final reply = Completer<void>();
      http.beforeFetch = (o) => o.path.contains('/actions') ? reply.future : Future<void>.value();
      const hint = '生成一次按输出 token 扣点，通常约 1 点';
      await open(
        tester,
        pageJson(title: '今日 AI 新闻', blocks: [
          {'type': 'notice', 'tone': 'info', 'text': hint},
          {'type': 'buttons', 'buttons': [
            {'label': '生成今日新闻', 'style': 'primary', 'action': {'id': 'generate'}},
          ]},
        ]),
        onAction: {'page': pageJson(title: '今日 AI 新闻', blocks: [{'type': 'text', 'text': '生成于 09:30'}])},
      );
      await tester.tap(find.text('生成今日新闻'));
      await tester.pump();
      await tester.longPress(find.text(hint));
      await tester.pumpAndSettle();
      reply.complete();
      await tester.pumpAndSettle();
      expect(find.text('生成于 09:30'), findsOneWidget);
      expect(find.text(hint), findsNothing);

      await tester.tap(find.text('复制'));
      await tester.pumpAndSettle();
      expect(clipboard.text, hint);
      expect(find.text('已复制'), findsOneWidget);
    });

    // 下面两条的结果都回得比下一帧还快：「忙」和「加载中」没来得及画，屏幕上还是原来的输入框，键盘也还开着
    testWidgets('键盘还开着就换成新页面：键盘收起，再点开时里面没有刚才的字', (tester) async {
      await open(tester, notesPage(), onAction: {'page': notesPage(notes: ['买牛奶'])});
      await write(tester, '买牛奶');
      await tester.tap(find.text('记下'));
      await tester.binding.delayed(const Duration(milliseconds: 100));
      expect(tester.testTextInput.isVisible, isTrue);
      await tester.pump();
      expect(tester.testTextInput.isVisible, isFalse);

      await tester.showKeyboard(find.byType(TextField));
      expect(tester.testTextInput.editingState!['text'], '');
    });

    testWidgets('重新加载也算收到新页面：输入框清空', (tester) async {
      await open(tester, notesPage());
      await write(tester, '写了一半');
      final container = ProviderScope.containerOf(tester.element(find.byType(PluginPageScreen)));
      unawaited(container.read(pluginPageProvider('some-plugin').notifier).load());
      await tester.binding.delayed(const Duration(milliseconds: 100));
      await tester.pump();
      expect(boxText(tester), isEmpty);
    });
  });

  group('动作还没有结果，页面又重新取过', () {
    const doing = {'label': '生成', 'style': 'primary', 'action': {'id': 'generate'}};
    Map<String, dynamic> page(String text, {int cards = 0}) => pageJson(title: '测试', blocks: [
          {'type': 'text', 'text': text},
          {'type': 'buttons', 'buttons': [doing]},
          if (cards > 0) {'type': 'card_list', 'items': [for (var i = 1; i <= cards; i++) {'title': '第 $i 条'}]},
        ]);

    /// 点了「生成」、结果还没回来时重新取一次页面，取回来的是 [reloaded]；返回的函数放行动作的结果
    Future<Future<void> Function()> reloadWhileWaiting(
      WidgetTester tester, {
      required Map<String, dynamic> reloaded,
      required Object result,
      int status = 200,
      int reloadStatus = 200,
    }) async {
      final reply = Completer<void>();
      http.beforeFetch = (o) => o.path.contains('/actions') ? reply.future : Future<void>.value();
      http.bodyOf = (o) => o.path.contains('/actions') ? result : page('原来的内容');
      await pumpPluginPage(tester, 'some-plugin');
      await tester.pumpAndSettle();
      await tester.tap(find.text('生成'));
      await tester.pump();

      http.bodyOf = (o) => o.path.contains('/actions') ? result : reloaded;
      http.statusOf = (o) => o.path.contains('/actions') ? status : reloadStatus;
      final container = ProviderScope.containerOf(tester.element(find.byType(PluginPageScreen)));
      unawaited(container.read(pluginPageProvider('some-plugin').notifier).load());
      await tester.pumpAndSettle();
      return () async {
        reply.complete();
        await tester.pumpAndSettle();
      };
    }

    int actions() => http.requests.where((r) => r.path.contains('/actions')).length;

    for (final (name, status, result) in [
      ('只返回提示', 200, {'toast': '稍后再试'}),
      ('失败了', 500, {'message': '稍后再试'}),
    ]) {
      testWidgets('$name：留在新取的页面，不退回原来的', (tester) async {
        final release = await reloadWhileWaiting(tester, reloaded: page('新取的内容'), result: result, status: status);
        await release();
        expect(find.text('稍后再试'), findsOneWidget);
        expect(find.text('新取的内容'), findsOneWidget);
        expect(find.text('原来的内容'), findsNothing);
      });
    }

    testWidgets('重新取失败了，动作才返回提示：失败的原因和「重试」还在', (tester) async {
      final release = await reloadWhileWaiting(
        tester,
        reloaded: {'message': '插件暂时不可用'},
        reloadStatus: 502,
        result: {'toast': '稍后再试'},
      );
      await release();
      expect(find.text('稍后再试'), findsOneWidget);
      expect(find.text('插件暂时不可用'), findsOneWidget);
      expect(find.text('重试'), findsOneWidget);
    });

    testWidgets('返回新页面：在新取的页面上翻到了下面，也回到顶部', (tester) async {
      final release = await reloadWhileWaiting(
        tester,
        reloaded: page('新取的内容', cards: 50),
        result: {'page': page('生成好了', cards: 50)},
      );
      await tester.ensureVisible(find.text('第 40 条'));
      await tester.pump();
      await release();
      expect(tester.getTopLeft(find.text('生成好了')).dy, inInclusiveRange(0, 600));
    });

    testWidgets('新取的页面上也不能再点一次；有结果之后才可以', (tester) async {
      final release = await reloadWhileWaiting(tester, reloaded: page('新取的内容'), result: {'toast': '稍后再试'});
      await tester.tap(find.text('生成'), warnIfMissed: false);
      await tester.pump();
      await release();
      expect(actions(), 1);

      await tester.tap(find.text('生成'));
      await tester.pumpAndSettle();
      expect(actions(), 2);
    });
  });

  group('连点两下只算一次：第二下不点中新页面上刚出现的按钮', () {
    /// 自建插件的插件页（recipe.provider.ts）：开头两行，然后是记录；点一条，就在它下面问要不要删
    Map<String, dynamic> records({int? asking}) {
      Map<String, dynamic> list(int from, int to) => {'type': 'card_list', 'items': [
            for (var i = from; i <= to; i++)
              {'title': '第 $i 条：早上起床先喝了一杯温水，下午又喝了两杯', 'action': {'id': 'pick_record', 'payload': {'recordId': i}}},
          ]};
      return pageJson(title: '喝水', blocks: [
        {'type': 'text', 'text': '记下每天喝了几杯水'},
        {'type': 'text', 'text': '你可以说"喝了两杯水"'},
        list(1, asking ?? 50),
        if (asking != null) ...[
          {'type': 'notice', 'tone': 'warning', 'text': '删除这条记录？'},
          {'type': 'buttons', 'buttons': [
            {'label': '删除', 'style': 'primary', 'action': {'id': 'delete_record'}},
            {'label': '取消', 'style': 'secondary', 'action': {'id': 'cancel'}},
          ]},
          list(asking + 1, 50),
        ],
      ]);
    }

    /// 屏幕最下面：点中的那条下面放不下确认，页面往上让，同一个位置变成「删除」
    const spot = Offset(100, 885);

    Future<void> openRecords(WidgetTester tester) async {
      tester.view
        ..physicalSize = const Size(412, 915)
        ..devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      http.bodyOf = (o) => !o.path.contains('/actions')
          ? records()
          : (o.data as Map)['action'] == 'pick_record'
              ? {'page': records(asking: ((o.data as Map)['payload'] as Map)['recordId'] as int)}
              : {'page': records(), 'toast': '已删除'};
      await pumpPluginPage(tester, 'u-1');
      await tester.pumpAndSettle();
    }

    /// 点一下 [spot]，0.1 秒后确认出来，再过 0.2 秒页面让好了位置
    Future<void> pickRecord(WidgetTester tester) async {
      await tester.tapAt(spot);
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));
      expect(tester.getRect(find.widgetWithText(FilledButton, '删除')).contains(spot), isTrue);
    }

    List<Object?> sent(String field) => [
          for (final r in http.requests)
            if (r.path.contains('/actions')) (r.data as Map<String, dynamic>)[field],
        ];

    for (final (where, scrolled) in [('在顶部', false), ('翻到下面', true)]) {
      testWidgets('$where双击一条记录：只出现确认，不删除', (tester) async {
        await openRecords(tester);
        if (scrolled) await tester.drag(find.byType(SingleChildScrollView), const Offset(0, -2000));
        await tester.pumpAndSettle();
        await pickRecord(tester);
        await tester.tapAt(spot);
        await tester.pumpAndSettle();
        expect(sent('action'), ['pick_record']);
        expect(find.text('删除这条记录？'), findsOneWidget);
      });
    }

    testWidgets('新页面刚出来时按下、过一会儿才松手，也不算', (tester) async {
      await openRecords(tester);
      await pickRecord(tester);
      final finger = await tester.startGesture(spot);
      await tester.pump(const Duration(milliseconds: 600));
      await finger.up();
      await tester.pumpAndSettle();
      expect(sent('action'), ['pick_record']);
    });

    testWidgets('新页面出来 0.3 秒时再点还不算，过了半秒点「删除」照常删除', (tester) async {
      await openRecords(tester);
      await pickRecord(tester); // 这时已经出来 0.2 秒
      await tester.pump(const Duration(milliseconds: 100));
      await tester.tapAt(spot);
      await tester.pump(const Duration(milliseconds: 100)); // 要是算了，请求这时已经送到
      expect(sent('action'), ['pick_record']);

      await tester.pump(const Duration(milliseconds: 100));
      await tester.tapAt(spot);
      await tester.pumpAndSettle();
      expect(sent('action'), ['pick_record', 'delete_record']);
    });

    testWidgets('就在那一下里：按钮看不出不能用，能滚动，读屏软件点「删除」有效', (tester) async {
      final semantics = tester.ensureSemantics();
      await openRecords(tester);
      await pickRecord(tester);
      expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, '删除')).onPressed, isNotNull);

      final before = tester.getTopLeft(find.text('删除这条记录？')).dy;
      await tester.drag(find.byType(SingleChildScrollView), const Offset(0, -60));
      await tester.pump();
      expect(tester.getTopLeft(find.text('删除这条记录？')).dy, lessThan(before));

      final finger = await tester.startGesture(spot);
      await finger.cancel(); // 比如系统的返回手势接走了
      tester.semantics.tap(find.semantics.byLabel('删除'));
      await tester.pumpAndSettle();
      expect(sent('action'), ['pick_record', 'delete_record']);
      semantics.dispose();
    });

    Future<void> openInput(WidgetTester tester, {required bool multiline}) async {
      final page = pageJson(title: '飞书笔记', blocks: [
        {'type': 'input', 'placeholder': '写一条笔记', 'multiline': multiline, 'submitLabel': '记下', 'action': {'id': 'add_note'}},
      ]);
      http.bodyOf = (o) => o.path.contains('/actions') ? {'page': page} : page;
      await pumpPluginPage(tester, 'feishu-notes');
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), '第一条');
      await tester.pump();
      await tester.tap(find.text('记下'));
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump();
    }

    testWidgets('连着记两条不同的笔记：都存上', (tester) async {
      await openInput(tester, multiline: true);
      await tester.tap(find.byType(TextField));
      await tester.pump(const Duration(milliseconds: 500)); // 打字的时间
      tester.testTextInput.enterText('第二条');
      await tester.pump();
      await tester.tap(find.text('记下'));
      await tester.pumpAndSettle();
      expect(sent('text'), ['第一条', '第二条']);
    });

    testWidgets('存上之后马上点输入框：键盘照常打开，写完按回车也照常提交', (tester) async {
      await openInput(tester, multiline: false);
      await tester.tap(find.byType(TextField));
      await tester.pump();
      expect(tester.testTextInput.isVisible, isTrue);
      tester.testTextInput.enterText('第二条');
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pumpAndSettle();
      expect(sent('text'), ['第一条', '第二条']);
    });
  });

  for (final (name, status) in [('后到', 200), ('后来才失败', 500)]) {
    testWidgets('连着重新取两次，先问的$name：留着后问的那份', (tester) async {
      final slow = Completer<void>();
      http.statusOf = (o) => o.extra['turn'] == 2 ? status : 200;
      var asked = 0;
      http.beforeFetch = (o) {
        if (!o.path.endsWith('/page')) return Future<void>.value();
        o.extra['turn'] = ++asked;
        return asked == 2 ? slow.future : Future<void>.value();
      };
      http.bodyOf = (o) => pageJson(blocks: [{'type': 'text', 'text': '第 ${o.extra['turn']} 次问到的'}]);
      await pumpPluginPage(tester, 'some-plugin');
      await tester.pumpAndSettle();

      final notifier = ProviderScope.containerOf(tester.element(find.byType(PluginPageScreen)))
          .read(pluginPageProvider('some-plugin').notifier);
      unawaited(notifier.load());
      unawaited(notifier.load());
      await tester.pumpAndSettle();
      expect(find.text('第 3 次问到的'), findsOneWidget);

      slow.complete();
      await tester.pumpAndSettle();
      expect(find.text('第 3 次问到的'), findsOneWidget);
    });
  }

  group('结果回来时已经离开这一页：丢掉，不报错', () {
    for (final (name, holding, status) in [
      ('页面还在加载', '/page', 200),
      ('页面还在加载，后来失败了', '/page', 500),
      ('动作还没有结果', '/actions', 200),
      ('动作还没有结果，后来失败了', '/actions', 500),
    ]) {
      testWidgets(name, (tester) async {
        final reply = Completer<void>();
        final page = pageJson(title: '测试', blocks: [
          {'type': 'buttons', 'buttons': [
            {'label': '触发', 'style': 'primary', 'action': {'id': 'generate'}},
          ]},
        ]);
        http
          ..beforeFetch = ((o) => o.path.contains(holding) ? reply.future : Future<void>.value())
          ..statusOf = ((o) => o.path.contains(holding) ? status : 200)
          ..bodyOf = ((o) => o.path.contains('/actions') ? {'page': page, 'toast': '好了'} : page);
        await tester.pumpWidget(ProviderScope(
          child: testMaterialApp(
            theme: AppTheme.light,
            home: Builder(
              builder: (context) => TextButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => const PluginPageScreen(pluginId: 'ai-news')),
                ),
                child: const Text('进插件页'),
              ),
            ),
          ),
        ));
        await tester.tap(find.text('进插件页'));
        await tester.pump();
        await tester.pump(const Duration(seconds: 1));
        if (holding == '/actions') await tester.tap(find.text('触发'));
        await tester.pump();

        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        expect(find.byType(PluginPageScreen), findsNothing);

        // 这时才有结果；有没处理的异常，测试自己会失败
        reply.complete();
        await tester.pumpAndSettle();
        expect(http.requests.where((r) => r.path.contains(holding)), hasLength(1));
      });
    }
  });

  group('点一条记录，问要不要删', () {
    /// 60 条记录；点第 n 条，返回的页面在第 n 条后面断开，中间是确认
    Future<void> openRecords(WidgetTester tester) async {
      Map<String, dynamic> records(int from, int to) => {
            'type': 'card_list',
            'items': [
              for (var i = from; i <= to; i++)
                {'title': '第 $i 条', 'action': {'id': 'pick_record', 'payload': {'recordId': '$i'}}},
            ],
          };
      http.bodyOf = (options) {
        if (!options.path.contains('/actions')) return pageJson(title: '喝水记录', blocks: [records(1, 60)]);
        final picked = int.parse(((options.data as Map)['payload'] as Map)['recordId'] as String);
        return {
          'page': pageJson(title: '喝水记录', blocks: [
            records(1, picked),
            {'type': 'notice', 'tone': 'warning', 'text': '删除这条记录？'},
            {'type': 'buttons', 'buttons': [
              {'label': '删除', 'style': 'primary', 'action': {'id': 'delete_record'}},
              {'label': '取消', 'style': 'secondary', 'action': {'id': 'cancel'}},
            ]},
            records(picked + 1, 60),
          ]),
        };
      };
      await pumpPluginPage(tester, 'u-abcd1234');
      await tester.pumpAndSettle();
      await tester.drag(find.byType(SingleChildScrollView), const Offset(0, -1000));
      await tester.pumpAndSettle();
    }

    Rect screen(WidgetTester tester) => tester.getRect(find.byType(SingleChildScrollView));

    /// 现在整条都看得见的那几条
    List<int> seen(WidgetTester tester) => [
          for (var i = 1; i <= 60; i++)
            if (tester.getRect(find.text('第 $i 条')) case final r when r.top > screen(tester).top && r.bottom < screen(tester).bottom) i,
        ];

    testWidgets('Scenario 点屏幕最下面的一条：页面往下滚到问的话和两个按钮都看得见，点的那条也还在', (tester) async {
      await openRecords(tester);
      final last = seen(tester).last;
      await tester.tap(find.text('第 $last 条'));
      await tester.pumpAndSettle();
      final inside = screen(tester);
      for (final text in ['第 $last 条', '删除这条记录？', '删除', '取消']) {
        final at = tester.getRect(find.text(text));
        expect(at.top >= inside.top && at.bottom <= inside.bottom, isTrue, reason: '$text 在 $at，屏幕是 $inside');
      }
      // 往下翻一点，换一条点，照样滚到看得见
      await tester.drag(find.byType(SingleChildScrollView), const Offset(0, -400));
      await tester.pumpAndSettle();
      final next = seen(tester).last;
      expect(next, greaterThan(last));
      await tester.tap(find.text('第 $next 条'));
      await tester.pumpAndSettle();
      expect(tester.getRect(find.text('取消')).bottom, lessThanOrEqualTo(inside.bottom));
    });

    testWidgets('本来就看得见时，页面不动', (tester) async {
      await openRecords(tester);
      final middle = seen(tester)[2];
      final before = tester.getRect(find.text('第 $middle 条'));
      await tester.tap(find.text('第 $middle 条'));
      await tester.pumpAndSettle();
      expect(find.text('删除这条记录？'), findsOneWidget);
      expect(tester.getRect(find.text('第 $middle 条')), before);
    });

    testWidgets('手机底下有系统导航栏：按钮要滚到导航栏上面，不是压在它底下', (tester) async {
      tester.view.padding = FakeViewPadding(bottom: 48 * tester.view.devicePixelRatio);
      addTearDown(tester.view.reset);
      await openRecords(tester);
      double cancelBottom() => tester.getRect(find.widgetWithText(OutlinedButton, '取消')).bottom;
      await tester.tap(find.text('第 ${seen(tester).last} 条'));
      await tester.pumpAndSettle();
      expect(cancelBottom(), lessThanOrEqualTo(screen(tester).bottom - 48));
      // 点最后一条：页面底下要留出导航栏的地方，不然已经到底、滚不上来
      await tester.scrollUntilVisible(find.text('第 60 条'), 400, scrollable: find.byType(Scrollable).first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('第 60 条'));
      await tester.pumpAndSettle();
      expect(cancelBottom(), lessThanOrEqualTo(screen(tester).bottom - 48));
    });

    testWidgets('问出来以后自己滚走了，点"删除"等结果时页面不会又滚回去', (tester) async {
      await openRecords(tester);
      await tester.tap(find.text('第 ${seen(tester).last} 条'));
      await tester.pumpAndSettle();
      final delete = tester.widget<FilledButton>(find.widgetWithText(FilledButton, '删除')).onPressed!;
      await tester.drag(find.byType(SingleChildScrollView), const Offset(0, 500));
      await tester.pumpAndSettle();
      final before = tester.getRect(find.text('第 2 条'));
      http.statusOf = (_) => 500; // 等结果时按钮变灰、失败后变回来，都是同一份页面重画
      delete();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(tester.getRect(find.text('第 2 条')), before);
      await tester.pumpAndSettle();
      expect(tester.getRect(find.text('第 2 条')), before);
      await tester.pump(const Duration(seconds: 5));
    });
  });
}
