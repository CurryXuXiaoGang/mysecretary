import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/pages/plugins/plugin_list_page.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

// ——— 测试用的假 PluginsNotifier ———

class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(this._plugins) : super();

  final List<PluginSummary> _plugins;
  bool installCalled = false;
  String? installedId;
  Object? installError;

  @override
  Future<void> load() async {
    // 覆盖基类的自动加载：直接设置测试数据
    state = PluginsState(plugins: _plugins);
  }

  @override
  Future<void> install(String id) async {
    if (installError != null) throw installError!;
    installCalled = true;
    installedId = id;
    state = PluginsState(
      plugins: state.plugins
          .map((p) => p.id == id ? p.copyWith(installed: true) : p)
          .toList(),
    );
  }

  @override
  Future<void> uninstall(String id) async {
    state = PluginsState(
      plugins: state.plugins
          .map((p) => p.id == id ? p.copyWith(installed: false) : p)
          .toList(),
    );
  }
}

// ——— 测试夹具 ———

final _testIcon = PluginIcon.fromJson({'glyph': '📰', 'color': '#F59E0B'});

PluginSummary makePluginSummary({
  String id = 'ai-news',
  String name = '每日AI新闻',
  String intro = '每天精选 AI 资讯',
  bool needsAccount = false,
  bool installed = false,
  String kind = 'plugin',
}) =>
    PluginSummary(
      id: id,
      name: name,
      intro: intro,
      icon: _testIcon,
      needsAccount: needsAccount,
      hasDailyCard: true,
      installed: installed,
      kind: kind,
    );

Map<String, dynamic> makeDetailJson({bool installed = false, String kind = 'plugin'}) => {
  'id': 'ai-news',
  'name': '每日AI新闻',
  'intro': '每天精选 AI 资讯',
  'icon': {'glyph': '📰', 'color': '#F59E0B'},
  'needsAccount': false,
  'hasDailyCard': true,
  'installed': installed,
  'kind': kind,
  'description': '每天用 AI 为你精选最新的人工智能资讯。',
  'dataLocation': '摘要存在你的账号里，原文在各新闻网站上。',
  'willDo': ['查看今日 AI 新闻'],
  'cannotDo': ['访问你的任务', '读取聊天记录'],
};

void main() {
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  Future<void> pumpList(
    WidgetTester tester,
    List<PluginSummary> plugins, {
    Locale locale = testZh,
  }) async {
    final fake = _FakePluginsNotifier(plugins);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [pluginsProvider.overrideWith((_) => fake)],
        child: testMaterialApp(
          theme: AppTheme.light,
          home: const PluginListPage(),
          locale: locale,
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> pumpDetail(
    WidgetTester tester,
    List<PluginSummary> plugins, {
    Map<String, dynamic>? detailJson,
    _FakePluginsNotifier? fakeNotifier,
    Locale locale = testZh,
  }) async {
    http.body = detailJson ?? makeDetailJson();
    final fake = fakeNotifier ?? _FakePluginsNotifier(plugins);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [pluginsProvider.overrideWith((_) => fake)],
        child: testMaterialApp(
          theme: AppTheme.light,
          home: const PluginDetailPage(pluginId: 'ai-news'),
          locale: locale,
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  // ——— PluginListPage ———

  group('PluginListPage', () {
    testWidgets('英文界面：列表页的固定文字是英文', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpList(tester, [makePluginSummary(installed: false), makePluginSummary(id: 'other', installed: true)], locale: testEn);
      expect(find.text('All plugins'), findsOneWidget);
      expect(find.text('Install'), findsOneWidget);
      expect(find.text('Installed'), findsOneWidget);
      expectNoCjk(tester, allow: {'每日AI新闻', '每天精选 AI 资讯'});
    });

    testWidgets('显示插件名和简介', (tester) async {
      await pumpList(tester, [makePluginSummary()]);
      expect(find.text('每日AI新闻'), findsOneWidget);
      expect(find.text('每天精选 AI 资讯'), findsOneWidget);
    });

    testWidgets('已安装插件显示已安装图标和"已安装"文字', (tester) async {
      await pumpList(tester, [makePluginSummary(installed: true)]);
      // 通过颜色语义找到安装标记图标
      expect(find.byIcon(Icons.check_circle_outline), findsOneWidget);
      expect(find.text('已安装'), findsOneWidget);
    });

    testWidgets('未安装插件显示"安装"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(installed: false)]);
      expect(find.text('安装'), findsOneWidget);
    });

    testWidgets('needsAccount=true 时显示"需要连接账号"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(needsAccount: true)]);
      expect(find.text('需要连接账号'), findsOneWidget);
    });

    testWidgets('点击插件条目导航到详情页', (tester) async {
      final fake = _FakePluginsNotifier([makePluginSummary()]);
      http.body = makeDetailJson();
      final router = GoRouter(routes: [
        GoRoute(path: '/', builder: (_, __) => const PluginListPage()),
        GoRoute(
          path: '/plugins/:id',
          builder: (_, state) => Text('detail-${state.pathParameters['id']}'),
        ),
      ]);
      await tester.pumpWidget(ProviderScope(
        overrides: [pluginsProvider.overrideWith((_) => fake)],
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('每日AI新闻'));
      await tester.pumpAndSettle();

      expect(find.text('detail-ai-news'), findsOneWidget);
    });
  });

  // ——— PluginDetailPage ———

  group('PluginDetailPage', () {
    testWidgets('英文界面：详情页三块标题和按钮是英文', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpDetail(tester, [makePluginSummary(installed: false)], locale: testEn);
      expect(find.text('Where your data is stored'), findsOneWidget);
      expect(find.text('What it does'), findsOneWidget);
      expect(find.text("What it can't access"), findsOneWidget);
      expect(find.text('Install'), findsOneWidget);
    });

    testWidgets('显示插件说明和三块文案标题', (tester) async {
      await pumpDetail(tester, [makePluginSummary()]);

      expect(find.text('每天用 AI 为你精选最新的人工智能资讯。'), findsOneWidget);
      expect(find.text('数据存在哪'), findsOneWidget);
      expect(find.text('它会'), findsOneWidget);
      expect(find.text('它碰不到'), findsOneWidget);
      expect(find.text('摘要存在你的账号里，原文在各新闻网站上。'), findsOneWidget);
    });

    testWidgets('未安装时显示"安装"按钮，不显示"打开"和"卸载"', (tester) async {
      await pumpDetail(tester, [makePluginSummary(installed: false)]);

      expect(find.text('安装'), findsOneWidget);
      expect(find.text('打开'), findsNothing);
      expect(find.text('卸载'), findsNothing);
    });

    testWidgets('安装成功后按钮变为"打开"和"卸载"', (tester) async {
      final plugins = [makePluginSummary(installed: false)];
      final fake = _FakePluginsNotifier(plugins);
      await pumpDetail(tester, plugins, fakeNotifier: fake);

      await tester.tap(find.text('安装'));
      await tester.pumpAndSettle();

      expect(find.text('打开'), findsOneWidget);
      expect(find.text('卸载'), findsOneWidget);
      expect(find.text('安装'), findsNothing);
    });

    testWidgets('安装失败时显示 SnackBar 且按钮保持"安装"', (tester) async {
      final plugins = [makePluginSummary(installed: false)];
      final fake = _FakePluginsNotifier(plugins)
        ..installError = Exception('网络错误');
      await pumpDetail(tester, plugins, fakeNotifier: fake);

      await tester.tap(find.text('安装'));
      await tester.pumpAndSettle();

      expect(find.text('安装'), findsOneWidget);
      // SnackBar 包含错误提示文字
      expect(find.byType(SnackBar), findsOneWidget);
    });

    testWidgets('卸载确认对话框含警告文案，取消不调用卸载', (tester) async {
      final plugins = [makePluginSummary(installed: true)];
      await pumpDetail(tester, plugins,
          detailJson: makeDetailJson(installed: true));

      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();

      // 确认对话框
      expect(find.text('卸载后，这个插件为你保存的数据会被删除'), findsOneWidget);

      // 取消
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();

      // 状态不变，仍然显示已安装按钮
      expect(find.text('打开'), findsOneWidget);
    });

    testWidgets('方案插件的卸载确认说明不会删除已经排好的任务', (tester) async {
      final plugins = [makePluginSummary(installed: true, kind: 'plan', name: '表达力 12 周')];
      await pumpDetail(tester, plugins,
          detailJson: makeDetailJson(installed: true, kind: 'plan'));

      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();

      expect(find.text('卸载后不会删除已经排好的任务，之后按普通目标继续排'), findsOneWidget);
      expect(find.text('卸载后，这个插件为你保存的数据会被删除'), findsNothing);
    });

    testWidgets('确认卸载后按钮变回"安装"', (tester) async {
      final plugins = [makePluginSummary(installed: true)];
      final fake = _FakePluginsNotifier(plugins);
      await pumpDetail(tester, plugins,
          detailJson: makeDetailJson(installed: true),
          fakeNotifier: fake);

      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('卸载')); // 对话框里的"卸载"确认
      await tester.pumpAndSettle();

      expect(find.text('安装'), findsOneWidget);
    });
  });

  // ——— 方案标签 ———

  group('方案标签', () {
    testWidgets('列表页：kind=plan 时显示"方案"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(kind: 'plan', name: '表达力 12 周')]);
      expect(find.text('方案'), findsOneWidget);
      expect(find.text('表达力 12 周'), findsOneWidget);
    });

    testWidgets('列表页：kind=plugin 时不显示"方案"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(kind: 'plugin')]);
      expect(find.text('方案'), findsNothing);
    });

    testWidgets('详情页：kind=plan 时标题下方显示"方案"标签', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(kind: 'plan', name: '表达力 12 周')],
        detailJson: makeDetailJson(kind: 'plan'),
      );
      expect(find.text('方案'), findsOneWidget);
    });

    testWidgets('详情页：kind=plugin 时不显示"方案"标签', (tester) async {
      await pumpDetail(tester, [makePluginSummary(kind: 'plugin')]);
      expect(find.text('方案'), findsNothing);
    });

    testWidgets('英文界面：kind=plan 列表页显示 Plan 标签', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpList(
        tester,
        [makePluginSummary(kind: 'plan', name: 'Expression 12W')],
        locale: testEn,
      );
      expect(find.text('Plan'), findsOneWidget);
    });
  });
}
