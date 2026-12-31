import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/settings/plugins_manage_page.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

PluginSummary _plugin({String id = 'ai-news', String name = '每日AI新闻', String kind = 'plugin', bool hasPlan = false}) => PluginSummary(
  id: id,
  name: name,
  intro: '每天的 AI 新闻',
  icon: const PluginIcon(glyph: '新', color: '#F59E0B'),
  needsAccount: false,
  hasDailyCard: true,
  installed: true,
  kind: kind,
  hasPlan: hasPlan,
);

class _FakePluginsNotifier extends PluginsNotifier {
  final List<String> uninstallCalls = [];

  _FakePluginsNotifier(PluginsState initial) {
    state = initial;
  }

  @override Future<void> load() async {}
  @override Future<void> install(String id) async {}

  @override
  Future<void> uninstall(String id) async {
    uninstallCalls.add(id);
    state = PluginsState(plugins: state.plugins.where((p) => p.id != id).toList());
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('PluginsManagePage', () {
    late _FakePluginsNotifier notifier;

    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
      ApiService().init(httpClientAdapter: FakeHttp());
    });

    Future<void> pumpManage(WidgetTester tester, List<PluginSummary> plugins, {Locale locale = testZh}) async {
      notifier = _FakePluginsNotifier(PluginsState(plugins: plugins));
      await tester.pumpWidget(ProviderScope(
        overrides: [pluginsProvider.overrideWith((ref) => notifier)],
        child: testMaterialApp(theme: AppTheme.light, home: const PluginsManagePage(), locale: locale),
      ));
      await tester.pumpAndSettle();
    }

    testWidgets('英文界面：管理页和卸载确认是英文', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpManage(tester, [_plugin()], locale: testEn);
      expect(find.text('Installed plugins'), findsOneWidget);
      await tester.tap(find.text('Uninstall'));
      await tester.pumpAndSettle();
      expect(find.text('Uninstalling deletes the data this plugin saved for you.'), findsOneWidget);
      expect(find.text('Cancel'), findsOneWidget);
    });

    testWidgets('列出已安装插件和卸载按钮', (tester) async {
      await pumpManage(tester, [_plugin()]);
      expect(find.text('每日AI新闻'), findsOneWidget);
      expect(find.text('卸载'), findsOneWidget);
    });

    testWidgets('空列表：显示"还没有安装插件"', (tester) async {
      await pumpManage(tester, []);
      expect(find.text('还没有安装插件'), findsOneWidget);
    });

    testWidgets('点击卸载：显示确认对话框，含指定文案', (tester) async {
      await pumpManage(tester, [_plugin()]);
      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();
      expect(find.text('卸载后，这个插件为你保存的数据会被删除'), findsOneWidget);
      expect(find.textContaining('已经排好的任务'), findsNothing, reason: '没有练习计划的，还是原来那一句');
    });

    testWidgets('方案插件：卸载确认说明不会删除已经排好的任务', (tester) async {
      await pumpManage(tester, [_plugin(id: 'plan-expression-12w', name: '表达力 12 周', kind: 'plan', hasPlan: true)]);
      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();
      expect(find.text('卸载后不会删除已经排好的任务，之后按普通目标继续排'), findsOneWidget);
      expect(find.text('卸载后，这个插件为你保存的数据会被删除'), findsNothing);
    });

    testWidgets('又记东西又有计划的：卸载确认里两句都说，先说数据会删除', (tester) async {
      await pumpManage(tester, [_plugin(id: 'u-abc12345', name: '体重记录', kind: 'recipe', hasPlan: true)]);
      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();
      final data = find.text('卸载后，这个插件为你保存的数据会被删除');
      final tasks = find.text('卸载后不会删除已经排好的任务，之后按普通目标继续排');
      expect([data.evaluate().length, tasks.evaluate().length], [1, 1]);
      expect(tester.getTopLeft(tasks).dy, greaterThan(tester.getBottomLeft(data).dy));
    });

    for (final (locale, scale) in [(testZh, 2.0), (testEn, 1.3)]) {
      testWidgets('又记东西又有计划的：小屏加大字号，卸载确认也看得全（$locale，$scale 倍）', (tester) async {
        tester.view
          ..physicalSize = const Size(320, 568)
          ..devicePixelRatio = 1;
        tester.platformDispatcher.textScaleFactorTestValue = scale;
        addTearDown(tester.view.reset);
        addTearDown(tester.platformDispatcher.clearAllTestValues);
        await pumpManage(tester, [_plugin(id: 'u-abc12345', name: '体重记录', kind: 'recipe', hasPlan: true)], locale: locale);
        await tester.tap(find.byType(TextButton));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      });
    }

    testWidgets('取消卸载：不发出卸载请求', (tester) async {
      await pumpManage(tester, [_plugin()]);
      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      expect(notifier.uninstallCalls, isEmpty);
    });

    testWidgets('确认卸载：触发卸载，插件从列表消失', (tester) async {
      await pumpManage(tester, [_plugin()]);
      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(TextButton, '卸载').last);
      await tester.pumpAndSettle();
      expect(notifier.uninstallCalls, ['ai-news']);
      expect(find.text('每日AI新闻'), findsNothing);
    });
  });

  group('SettingsPage 插件分区', () {
    Future<void> pumpSettings(WidgetTester tester,
        {List<PluginSummary> plugins = const []}) async {
      SharedPreferences.setMockInitialValues({});
      FlutterSecureStorage.setMockInitialValues({});
      ApiService().init(httpClientAdapter: FakeHttp());
      tester.view.physicalSize = const Size(800, 3200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);
      final router = GoRouter(
        initialLocation: '/settings',
        routes: [
          GoRoute(path: '/settings', builder: (_, __) => const SettingsPage()),
          GoRoute(
            path: '/settings/plugins',
            builder: (_, __) => const Scaffold(body: Center(child: Text('manage-plugins'))),
          ),
        ],
      );
      await tester.pumpWidget(ProviderScope(
        overrides: [
          authProvider.overrideWith((ref) => LoggedInAuth()),
          billingApiProvider.overrideWithValue(FakeBillingApi()),
          taskReminderSchedulerProvider.overrideWithValue(
              makeScheduler(FakeReminderPlatform(),
                  permissions: FakeReminderPermissions(), supported: false)),
          pluginsProvider.overrideWith(
              (ref) => _FakePluginsNotifier(PluginsState(plugins: plugins))),
        ],
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();
    }

    testWidgets('显示"插件"分区标题和"已安装的插件"条目', (tester) async {
      await pumpSettings(tester, plugins: [_plugin()]);
      expect(find.text('插件'), findsOneWidget);
      expect(find.text('已安装的插件'), findsOneWidget);
      expect(find.text('1 个插件'), findsOneWidget);
    });

    testWidgets('未安装时显示 0 个插件', (tester) async {
      await pumpSettings(tester, plugins: []);
      expect(find.text('0 个插件'), findsOneWidget);
    });

    testWidgets('点击"已安装的插件"：导航到 /settings/plugins', (tester) async {
      await pumpSettings(tester, plugins: []);
      await tester.tap(find.text('已安装的插件'));
      await tester.pumpAndSettle();
      expect(find.text('manage-plugins'), findsOneWidget);
    });
  });
}
