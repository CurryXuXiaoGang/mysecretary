import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/chat/widgets/plugin_drawer.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

PluginSummary _plugin({String id = 'ai-news', bool installed = true}) => PluginSummary(
  id: id,
  name: '每日AI新闻',
  intro: '每天的 AI 新闻',
  icon: const PluginIcon(glyph: '新', color: '#F59E0B'),
  needsAccount: false,
  hasDailyCard: true,
  installed: installed,
);

class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(PluginsState initial) {
    state = initial;
  }

  @override Future<void> load() async {}
  @override Future<void> install(String id) async {}
  @override Future<void> uninstall(String id) async {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<void> pump(WidgetTester tester, PluginsState pluginsState, {Locale locale = testZh}) async {
    final router = GoRouter(
      initialLocation: '/home',
      routes: [
        GoRoute(
          path: '/home',
          builder: (_, __) => Scaffold(
            drawer: const PluginDrawer(),
            appBar: AppBar(
              leading: Builder(
                builder: (ctx) => IconButton(
                  key: const Key('open-drawer'),
                  icon: const Icon(Icons.menu),
                  onPressed: () => Scaffold.of(ctx).openDrawer(),
                ),
              ),
              title: const Text('聊天'),
            ),
            body: const SizedBox(),
          ),
        ),
        GoRoute(
          path: '/plugin/:id',
          builder: (_, __) => const Scaffold(body: Center(child: Text('plugin-page'))),
        ),
        GoRoute(
          path: '/plugins',
          builder: (_, __) => const Scaffold(body: Center(child: Text('plugins-list'))),
        ),
        GoRoute(
          path: '/settings/plugins',
          builder: (_, __) => const Scaffold(body: Center(child: Text('manage-plugins'))),
        ),
      ],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [pluginsProvider.overrideWith((ref) => _FakePluginsNotifier(pluginsState))],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router, locale: locale),
    ));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('open-drawer')));
    await tester.pumpAndSettle();
  }

  testWidgets('英文界面：抽屉的固定文字是英文', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await pump(tester, const PluginsState(), locale: testEn);
    expect(find.text('No plugins installed yet'), findsOneWidget);
    expect(find.text('All plugins'), findsOneWidget);
    expect(find.text('Manage plugins'), findsOneWidget);
    expectNoCjk(tester, allow: {'聊天'}); // '聊天' 是测试外壳自己的标题
  });

  testWidgets('空状态：显示"还没有安装插件"和"全部插件"', (tester) async {
    await pump(tester, const PluginsState());
    expect(find.text('还没有安装插件'), findsOneWidget);
    expect(find.text('全部插件'), findsOneWidget);
  });

  testWidgets('有已安装插件：显示插件名和简介', (tester) async {
    await pump(tester, PluginsState(plugins: [_plugin()]));
    expect(find.text('每日AI新闻'), findsAtLeastNWidgets(1));
    expect(find.text('每天的 AI 新闻'), findsOneWidget);
  });

  testWidgets('底部始终有"全部插件"和"管理插件"', (tester) async {
    await pump(tester, PluginsState(plugins: [_plugin()]));
    expect(find.text('全部插件'), findsOneWidget);
    expect(find.text('管理插件'), findsOneWidget);
  });

  testWidgets('点击已安装插件：关闭抽屉并导航到 /plugin/:id', (tester) async {
    await pump(tester, PluginsState(plugins: [_plugin(id: 'ai-news')]));
    await tester.tap(find.text('每日AI新闻').first);
    await tester.pumpAndSettle();
    expect(find.text('plugin-page'), findsOneWidget);
  });

  testWidgets('点击"全部插件"：关闭抽屉并导航到 /plugins', (tester) async {
    await pump(tester, const PluginsState());
    await tester.tap(find.text('全部插件'));
    await tester.pumpAndSettle();
    expect(find.text('plugins-list'), findsOneWidget);
    // 返回主页后抽屉应已关闭
    tester.state<NavigatorState>(find.byType(Navigator).first).pop();
    await tester.pumpAndSettle();
    expect(find.text('全部插件'), findsNothing);
    expect(find.text('管理插件'), findsNothing);
  });

  testWidgets('点击"管理插件"：关闭抽屉并导航到 /settings/plugins', (tester) async {
    await pump(tester, const PluginsState());
    await tester.tap(find.text('管理插件'));
    await tester.pumpAndSettle();
    expect(find.text('manage-plugins'), findsOneWidget);
    // 返回主页后抽屉应已关闭
    tester.state<NavigatorState>(find.byType(Navigator).first).pop();
    await tester.pumpAndSettle();
    expect(find.text('全部插件'), findsNothing);
    expect(find.text('管理插件'), findsNothing);
  });
}
