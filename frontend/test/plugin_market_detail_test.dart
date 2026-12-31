import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/plugin_market.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/providers/plugin_builder_provider.dart';
import 'package:mysecretary/providers/plugin_market_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'plugin_catalog_pages_test.dart' show makePluginSummary, makeDetailJson;

class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(List<PluginSummary> plugins) : super() {
    state = PluginsState(plugins: plugins);
  }

  @override
  Future<void> load() async {}
}

// ─── 夹具 ───────────────────────────────────────────────────────────────────

Map<String, dynamic> makeMarketDetailJson({
  String id = 'm-abc',
  bool installed = false,
  String marketState = 'listed',
  String authorName = '张三',
  String? marketReason,
}) =>
    {
      'id': id,
      'name': '每日AI新闻',
      'intro': '每天精选 AI 资讯',
      'icon': {'glyph': '📰', 'color': '#F59E0B'},
      'needsAccount': false,
      'hasDailyCard': false,
      'installed': installed,
      'kind': 'plugin',
      'mine': false,
      'needsFix': false,
      'hasPlan': false,
      'description': '详细说明。',
      'dataLocation': '存在服务器。',
      'willDo': [],
      'cannotDo': [],
      'market': {
        'authorName': authorName,
        'state': marketState,
        'reason': marketReason,
      },
    };

PluginSummary makeMarketSummary({
  String id = 'm-abc',
  bool installed = false,
  String? authorName = '张三',
}) =>
    PluginSummary(
      id: id,
      name: '每日AI新闻',
      intro: '每天精选 AI 资讯',
      icon: PluginIcon.fromJson({'glyph': '📰', 'color': '#F59E0B'}),
      needsAccount: false,
      hasDailyCard: false,
      installed: installed,
      authorName: authorName,
    );

Future<void> pumpMarketDetail(
  WidgetTester tester,
  FakeHttp http, {
  required Map<String, dynamic> detailJson,
  List<PluginSummary>? plugins,
  bool hasMarket = true,
  MyMarketStatus? myMarketStatus,
}) async {
  http.body = detailJson;
  final fake = _FakePluginsNotifier(plugins ?? [makeMarketSummary()]);
  final id = detailJson['id'] as String;
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        pluginsProvider.overrideWith((_) => fake),
        pluginBuilderInfoProvider.overrideWith(
          (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: hasMarket),
        ),
        if (myMarketStatus != null)
          myMarketStatusProvider(id).overrideWith((_) async => myMarketStatus),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: PluginDetailPage(pluginId: id),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  // ─── 市场插件详情 ────────────────────────────────────────────────────────────

  group('市场插件详情页', () {
    testWidgets('显示作者名', (tester) async {
      await pumpMarketDetail(tester, http, detailJson: makeMarketDetailJson());
      expect(find.text('作者：张三'), findsOneWidget);
    });

    testWidgets('listed 状态：没有状态提示，显示「安装」', (tester) async {
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(marketState: 'listed', installed: false),
      );
      expect(find.text('安装'), findsOneWidget);
      expect(find.text('已下架，不会再更新'), findsNothing);
    });

    testWidgets('delisted 状态：显示已下架提示，未装时不显示「安装」', (tester) async {
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(marketState: 'delisted', installed: false),
      );
      expect(find.text('已下架，不会再更新'), findsOneWidget);
      expect(find.text('安装'), findsNothing);
    });

    testWidgets('blocked 状态有原因：显示含原因的停用提示，未装时不显示「安装」', (tester) async {
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(
          marketState: 'blocked',
          marketReason: '含有误导内容',
          installed: false,
        ),
      );
      expect(find.text('已下架，暂停使用：含有误导内容'), findsOneWidget);
      expect(find.text('安装'), findsNothing);
    });

    testWidgets('停用以后没有「它会」「它碰不到」的内容：两个标题都不显示', (tester) async {
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(marketState: 'blocked'), // willDo、cannotDo 都是空的
      );
      expect(find.text('它会'), findsNothing);
      expect(find.text('它碰不到'), findsNothing);
      expect(find.text('数据存在哪'), findsOneWidget);
    });

    testWidgets('blocked 状态无原因：显示无原因的停用提示', (tester) async {
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(
          marketState: 'blocked',
          marketReason: null,
          installed: false,
        ),
      );
      expect(find.text('已下架，暂停使用'), findsOneWidget);
    });

    testWidgets('delisted 状态但已装：显示「打开」和「卸载」，以及已下架提示', (tester) async {
      final sum = makeMarketSummary(installed: true);
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(marketState: 'delisted', installed: true),
        plugins: [sum],
      );
      expect(find.text('打开'), findsOneWidget);
      expect(find.text('卸载'), findsOneWidget);
      expect(find.text('已下架，不会再更新'), findsOneWidget);
    });

    testWidgets('市场插件已装显示「反映问题」按钮', (tester) async {
      final sum = makeMarketSummary(installed: true);
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(marketState: 'listed', installed: true),
        plugins: [sum],
      );
      expect(find.text('反映问题'), findsOneWidget);
    });

    testWidgets('市场插件未装不显示「反映问题」', (tester) async {
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(marketState: 'listed', installed: false),
      );
      expect(find.text('反映问题'), findsNothing);
    });

    testWidgets('市场插件没有「编辑」和「删除」（mine=false）', (tester) async {
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(marketState: 'listed', installed: false),
      );
      expect(find.text('编辑'), findsNothing);
      expect(find.text('删除'), findsNothing);
    });

    testWidgets('反映问题弹窗 → 成功 → 显示「已收到」', (tester) async {
      final sum = makeMarketSummary(installed: true);
      http.bodyOf = (opts) {
        if (opts.method == 'POST' && opts.path.contains('/report')) {
          return <String, dynamic>{};
        }
        return makeMarketDetailJson(marketState: 'listed', installed: true);
      };
      await pumpMarketDetail(
        tester,
        http,
        detailJson: makeMarketDetailJson(marketState: 'listed', installed: true),
        plugins: [sum],
      );
      await tester.tap(find.text('反映问题'));
      await tester.pumpAndSettle();
      // 弹窗出现
      expect(find.text('哪里有问题？只有审核的人看得到'), findsOneWidget);
      await tester.enterText(find.byType(TextField), '这个插件不好用');
      await tester.tap(find.text('提交'));
      await tester.pumpAndSettle();
      // POST /plugins/m-abc/report
      expect(
        http.requests.any((r) => r.method == 'POST' && r.path == '/plugins/market/m-abc/report'),
        isTrue,
      );
      // SnackBar 显示「已收到」
      expect(find.text('已收到'), findsOneWidget);
    });
  });

  // ─── 自建插件 + 市场功能 ──────────────────────────────────────────────────────

  group('自建插件的市场区块', () {
    Map<String, dynamic> ownDetailJson({bool installed = false}) => {
          ...makeDetailJson(installed: installed, mine: true),
          'id': 'u-abc',
        };

    testWidgets('hasMarket=true + mine=true：显示「插件市场」标题', (tester) async {
      http.bodyOf = (opts) {
        if (opts.path.contains('market/mine')) {
          return {'id': null, 'state': 'none', 'pending': false, 'rejectReason': null, 'blockReason': null, 'authorName': null};
        }
        return ownDetailJson();
      };
      final fake = _FakePluginsNotifier([makePluginSummary(id: 'u-abc', mine: true)]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => fake),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: true),
            ),
            myMarketStatusProvider('u-abc').overrideWith(
              (_) async => MyMarketStatus(state: 'none', pending: false),
            ),
          ],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: const PluginDetailPage(pluginId: 'u-abc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('插件市场'), findsOneWidget);
    });

    testWidgets('hasMarket=false + mine=true：不显示「插件市场」标题', (tester) async {
      http.body = ownDetailJson();
      final fake = _FakePluginsNotifier([makePluginSummary(id: 'u-abc', mine: true)]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => fake),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: false),
            ),
          ],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: const PluginDetailPage(pluginId: 'u-abc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('插件市场'), findsNothing);
    });

    testWidgets('state=none：显示「还没上架」和「申请上架」按钮', (tester) async {
      http.body = ownDetailJson();
      final fake = _FakePluginsNotifier([makePluginSummary(id: 'u-abc', mine: true)]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => fake),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: true),
            ),
            myMarketStatusProvider('u-abc').overrideWith(
              (_) async => MyMarketStatus(state: 'none', pending: false),
            ),
          ],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: const PluginDetailPage(pluginId: 'u-abc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('还没上架'), findsOneWidget);
      expect(find.text('申请上架'), findsOneWidget);
    });

    testWidgets('state=listed + pending=false：显示「已上架」和两个按钮', (tester) async {
      http.body = ownDetailJson();
      final fake = _FakePluginsNotifier([makePluginSummary(id: 'u-abc', mine: true)]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => fake),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: true),
            ),
            myMarketStatusProvider('u-abc').overrideWith(
              (_) async => MyMarketStatus(state: 'listed', pending: false),
            ),
          ],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: const PluginDetailPage(pluginId: 'u-abc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('已上架'), findsOneWidget);
      expect(find.text('提交新版本'), findsOneWidget);
      expect(find.text('下架'), findsOneWidget);
    });

    testWidgets('state=listed + pending=true：显示「已上架，新版审核中」和「撤回申请」', (tester) async {
      http.body = ownDetailJson();
      final fake = _FakePluginsNotifier([makePluginSummary(id: 'u-abc', mine: true)]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => fake),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: true),
            ),
            myMarketStatusProvider('u-abc').overrideWith(
              (_) async => MyMarketStatus(state: 'listed', pending: true),
            ),
          ],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: const PluginDetailPage(pluginId: 'u-abc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('已上架，新版审核中'), findsOneWidget);
      expect(find.text('撤回申请'), findsOneWidget);
    });

    testWidgets('pending=true 且 state=none：显示「审核中」和「撤回申请」', (tester) async {
      http.body = ownDetailJson();
      final fake = _FakePluginsNotifier([makePluginSummary(id: 'u-abc', mine: true)]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => fake),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: true),
            ),
            myMarketStatusProvider('u-abc').overrideWith(
              (_) async => MyMarketStatus(state: 'none', pending: true),
            ),
          ],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: const PluginDetailPage(pluginId: 'u-abc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('审核中'), findsOneWidget);
      expect(find.text('撤回申请'), findsOneWidget);
    });

    testWidgets('rejectReason 非空：显示「没通过：{reason}」', (tester) async {
      http.body = ownDetailJson();
      final fake = _FakePluginsNotifier([makePluginSummary(id: 'u-abc', mine: true)]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => fake),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: true),
            ),
            myMarketStatusProvider('u-abc').overrideWith(
              (_) async => MyMarketStatus(
                state: 'delisted',
                pending: false,
                rejectReason: '格式不符合要求',
              ),
            ),
          ],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: const PluginDetailPage(pluginId: 'u-abc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('没通过：格式不符合要求'), findsOneWidget);
    });
  });

  // ─── 删除确认中的市场提示 ──────────────────────────────────────────────────────

  group('删除确认中的市场提示', () {
    testWidgets('市场 state=listed：删除确认多一句「市场上的也会一起下架，装了的人照常能用」', (tester) async {
      http.body = makeDetailJson(installed: true, mine: true)..['id'] = 'u-abc';
      final fake = _FakePluginsNotifier([makePluginSummary(id: 'u-abc', mine: true, installed: true)]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => fake),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: true),
            ),
            myMarketStatusProvider('u-abc').overrideWith(
              (_) async => MyMarketStatus(state: 'listed', pending: false),
            ),
          ],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: const PluginDetailPage(pluginId: 'u-abc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('删除'));
      await tester.pumpAndSettle();
      expect(find.text('市场上的也会一起下架，装了的人照常能用。'), findsOneWidget);
    });

    testWidgets('市场 state=none：删除确认没有市场那一句', (tester) async {
      http.body = makeDetailJson(installed: true, mine: true)..['id'] = 'u-abc';
      final fake = _FakePluginsNotifier([makePluginSummary(id: 'u-abc', mine: true, installed: true)]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            pluginsProvider.overrideWith((_) => fake),
            pluginBuilderInfoProvider.overrideWith(
              (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}, market: true),
            ),
            myMarketStatusProvider('u-abc').overrideWith(
              (_) async => MyMarketStatus(state: 'none', pending: false),
            ),
          ],
          child: testMaterialApp(
            theme: AppTheme.light,
            home: const PluginDetailPage(pluginId: 'u-abc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('删除'));
      await tester.pumpAndSettle();
      expect(find.text('市场上的也会一起下架，装了的人照常能用。'), findsNothing);
    });
  });
}
