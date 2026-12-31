import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/pages/plugins/plugin_list_page.dart';
import 'package:mysecretary/providers/plugin_builder_provider.dart';
import 'package:mysecretary/providers/plugin_market_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'plugin_catalog_pages_test.dart' show makePluginSummary;

class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(List<PluginSummary> plugins) : super() {
    state = PluginsState(plugins: plugins);
  }

  @override
  Future<void> load() async {}
}

// ─── 假 MarketNotifier ────────────────────────────────────────────────────────

class _FakeMarketNotifier extends MarketNotifier {
  _FakeMarketNotifier(List<PluginSummary> items, {bool canReview = false, int pending = 0, int reports = 0}) : super() {
    state = MarketState(
      items: items,
      canReview: canReview,
      pending: pending,
      reports: reports,
    );
  }

  @override
  Future<void> load() async {} // 不自动加载
}

// ─── 夹具 ───────────────────────────────────────────────────────────────────

final _testIcon = PluginIcon.fromJson({'glyph': '📰', 'color': '#F59E0B'});

PluginSummary makeMarketPlugin({
  String id = 'm-abc',
  String name = '每日AI新闻',
  String intro = '每天精选 AI 资讯',
  String? authorName = '张三',
  bool installed = false,
}) =>
    PluginSummary(
      id: id,
      name: name,
      intro: intro,
      icon: _testIcon,
      needsAccount: false,
      hasDailyCard: false,
      installed: installed,
      authorName: authorName,
    );

Future<void> pumpListWithMarket(
  WidgetTester tester, {
  List<PluginSummary> myPlugins = const [],
  List<PluginSummary> marketPlugins = const [],
  bool marketEnabled = true,
  bool canReview = false,
  int pending = 0,
  int reports = 0,
  Locale locale = testZh,
}) async {
  final fakePlugins = _FakePluginsNotifier(myPlugins);
  final fakeMarket = _FakeMarketNotifier(
    marketPlugins,
    canReview: canReview,
    pending: pending,
    reports: reports,
  );
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        pluginsProvider.overrideWith((_) => fakePlugins),
        marketProvider.overrideWith((_) => fakeMarket),
        pluginBuilderInfoProvider.overrideWith(
          (_) async => BuilderInfo(
            canCreate: false,
            colors: [],
            limits: {},
            market: marketEnabled,
          ),
        ),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: const PluginListPage(),
        locale: locale,
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    final http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  // ─── 切换标签 ───────────────────────────────────────────────────────────────

  group('market tab switch', () {
    testWidgets('builder.market=false 时不出现切换，标题还是「全部插件」', (tester) async {
      await pumpListWithMarket(tester, marketEnabled: false);
      expect(find.text('全部插件'), findsOneWidget);
      expect(find.text('我的插件'), findsNothing);
      expect(find.text('市场'), findsNothing);
    });

    testWidgets('builder.market=true 时 AppBar 有「我的插件」和「市场」两个切换', (tester) async {
      await pumpListWithMarket(tester);
      expect(find.text('我的插件'), findsOneWidget);
      expect(find.text('市场'), findsOneWidget);
      expect(find.text('所有插件'), findsNothing);
    });

    testWidgets('默认显示「我的插件」内容，原有插件列表不变', (tester) async {
      await pumpListWithMarket(tester, myPlugins: [makePluginSummary()]);
      expect(find.text('每日AI新闻'), findsOneWidget);
      // 市场列表此时不显示
      expect(find.text('搜插件名、简介、作者'), findsNothing);
    });

    testWidgets('点「市场」切换到市场列表，出现搜索框', (tester) async {
      await pumpListWithMarket(tester);
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      expect(find.text('搜插件名、简介、作者'), findsOneWidget);
    });

    testWidgets('切回「我的插件」市场列表消失，我的插件回来', (tester) async {
      await pumpListWithMarket(tester, myPlugins: [makePluginSummary()]);
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('我的插件'));
      await tester.pumpAndSettle();
      expect(find.text('每日AI新闻'), findsOneWidget);
      expect(find.text('搜插件名、简介、作者'), findsNothing);
    });

    testWidgets('市场标签显示时不显示「新建插件」按钮', (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => _FakePluginsNotifier([])),
            marketProvider.overrideWith((_) => _FakeMarketNotifier([])),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: true, colors: [], limits: {}, market: true),
            ),
          ],
          child: testMaterialApp(theme: AppTheme.light, home: const PluginListPage()),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      expect(find.text('新建插件'), findsNothing);
    });
  });

  // ─── 市场列表内容 ────────────────────────────────────────────────────────────

  group('market list content', () {
    testWidgets('市场为空：显示「市场里还没有插件」', (tester) async {
      await pumpListWithMarket(tester, marketPlugins: []);
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      expect(find.text('市场里还没有插件'), findsOneWidget);
    });

    testWidgets('市场有插件：显示名字、简介、作者', (tester) async {
      await pumpListWithMarket(
        tester,
        marketPlugins: [makeMarketPlugin()],
      );
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      expect(find.text('每日AI新闻'), findsOneWidget);
      expect(find.text('每天精选 AI 资讯'), findsOneWidget);
      expect(find.text('作者：张三'), findsOneWidget);
    });

    testWidgets('已装的市场插件显示「已安装」', (tester) async {
      await pumpListWithMarket(
        tester,
        marketPlugins: [makeMarketPlugin(installed: true)],
      );
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      expect(find.text('已安装'), findsOneWidget);
      expect(find.byIcon(Icons.check_circle_outline), findsOneWidget);
    });

    testWidgets('未装的市场插件没有「已安装」标记', (tester) async {
      await pumpListWithMarket(
        tester,
        marketPlugins: [makeMarketPlugin(installed: false)],
      );
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      expect(find.text('已安装'), findsNothing);
    });

    testWidgets('搜索按名字过滤', (tester) async {
      await pumpListWithMarket(
        tester,
        marketPlugins: [
          makeMarketPlugin(id: 'm-1', name: '每日AI新闻'),
          makeMarketPlugin(id: 'm-2', name: '健身记录', intro: '记录每次锻炼', authorName: '李四'),
        ],
      );
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), '健身');
      await tester.pump();
      expect(find.text('每日AI新闻'), findsNothing);
      expect(find.text('健身记录'), findsOneWidget);
    });

    testWidgets('搜索按作者名过滤', (tester) async {
      await pumpListWithMarket(
        tester,
        marketPlugins: [
          makeMarketPlugin(id: 'm-1', name: '每日AI新闻', authorName: '张三'),
          makeMarketPlugin(id: 'm-2', name: '健身记录', authorName: '李四'),
        ],
      );
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), '李四');
      await tester.pump();
      expect(find.text('每日AI新闻'), findsNothing);
      expect(find.text('健身记录'), findsOneWidget);
    });

    testWidgets('搜索不到结果显示「没找到」', (tester) async {
      await pumpListWithMarket(
        tester,
        marketPlugins: [makeMarketPlugin()],
      );
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), '不存在的关键词xyz');
      await tester.pump();
      expect(find.text('没找到'), findsOneWidget);
    });

    testWidgets('canReview=true 时底部出现「审核」行', (tester) async {
      await pumpListWithMarket(
        tester,
        marketPlugins: [makeMarketPlugin()],
        canReview: true,
        pending: 3,
        reports: 1,
      );
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      expect(find.text('审核'), findsOneWidget);
      expect(find.text('待审核 3 · 问题反映 1'), findsOneWidget);
    });

    testWidgets('市场里一个插件都没有、或搜不到时，审核账户照样看得到「审核」', (tester) async {
      await pumpListWithMarket(tester, marketPlugins: [], canReview: true, pending: 1);
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      expect(find.text('市场里还没有插件'), findsOneWidget);
      expect(find.text('审核'), findsOneWidget);
    });

    testWidgets('canReview=false 时没有「审核」行', (tester) async {
      await pumpListWithMarket(
        tester,
        marketPlugins: [makeMarketPlugin()],
        canReview: false,
      );
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      expect(find.text('审核'), findsNothing);
    });

    testWidgets('点市场插件行进详情页', (tester) async {
      final fakePlugins = _FakePluginsNotifier([]);
      final fakeMarket = _FakeMarketNotifier([makeMarketPlugin(id: 'm-news')]);
      final router = GoRouter(routes: [
        GoRoute(path: '/', builder: (_, __) => const PluginListPage()),
        GoRoute(
          path: '/plugins/:id',
          builder: (_, state) => Text('detail-${state.pathParameters['id']}'),
        ),
      ]);
      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginsProvider.overrideWith((_) => fakePlugins),
          marketProvider.overrideWith((_) => fakeMarket),
          pluginBuilderInfoProvider.overrideWith(
            (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: true),
          ),
        ],
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.text('市场'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('每日AI新闻'));
      await tester.pumpAndSettle();
      expect(find.text('detail-m-news'), findsOneWidget);
    });

    testWidgets('英文界面：市场相关文字是英文', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpListWithMarket(
        tester,
        marketPlugins: [makeMarketPlugin(authorName: 'John')],
        canReview: true,
        pending: 2,
        reports: 0,
        locale: testEn,
      );
      await tester.tap(find.text('Market'));
      await tester.pumpAndSettle();
      expect(find.text('Search name, description or author'), findsOneWidget);
      expect(find.text('By John'), findsOneWidget);
      expect(find.text('Review'), findsOneWidget);
      expect(find.text('2 to review · 0 reports'), findsOneWidget);
    });
  });
}
