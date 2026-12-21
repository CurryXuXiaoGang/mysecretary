import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/chat/widgets/plugin_drawer.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/pages/plugins/plugin_list_page.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:url_launcher/url_launcher.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(List<PluginSummary> plugins) {
    state = PluginsState(plugins: plugins);
  }

  @override
  Future<void> load() async {}

  @override
  Future<void> install(String id) async {}

  @override
  Future<void> uninstall(String id) async {}
}

final _feishuIcon = PluginIcon(glyph: '笔', color: '#3370FF');
final _feishuEnIcon = PluginIcon(glyph: 'FN', color: '#3370FF');

PluginSummary _feishuWith(PluginConnection conn, {bool installed = true}) => PluginSummary(
      id: 'feishu-notes',
      name: '飞书笔记',
      intro: '说一句就记下',
      icon: _feishuIcon,
      needsAccount: true,
      hasDailyCard: false,
      installed: installed,
      serviceName: '飞书',
      connection: conn,
    );

PluginSummary _feishuEnWith(PluginConnection conn, {bool installed = true}) => PluginSummary(
      id: 'feishu-notes',
      name: 'Feishu Notes',
      intro: 'Say it once and it is saved',
      icon: _feishuEnIcon,
      needsAccount: true,
      hasDailyCard: false,
      installed: installed,
      serviceName: 'Feishu',
      connection: conn,
    );

Widget _listApp(List<PluginSummary> plugins, {Locale locale = testZh}) => ProviderScope(
      overrides: [pluginsProvider.overrideWith((_) => _FakePluginsNotifier(plugins))],
      child: testMaterialApp(theme: AppTheme.light, home: const PluginListPage(), locale: locale),
    );

Widget _drawerApp(List<PluginSummary> plugins, {Locale locale = testZh}) => ProviderScope(
      overrides: [pluginsProvider.overrideWith((_) => _FakePluginsNotifier(plugins))],
      child: testMaterialApp(
        theme: AppTheme.light,
        locale: locale,
        home: Scaffold(
          drawer: const PluginDrawer(),
          body: Builder(builder: (ctx) => ElevatedButton(
            onPressed: () => Scaffold.of(ctx).openDrawer(),
            child: const Text('open'),
          )),
        ),
      ),
    );

void main() {
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  // ——— 插件列表页 ———

  group('列表页状态', () {
    testWidgets('未连接：显示"未连接"', (tester) async {
      await tester.pumpWidget(_listApp([_feishuWith(PluginConnection.none, installed: false)]));
      await tester.pumpAndSettle();
      expect(find.text('未连接'), findsOneWidget);
    });

    testWidgets('已连接：显示"已连接"', (tester) async {
      await tester.pumpWidget(_listApp([_feishuWith(PluginConnection.connected)]));
      await tester.pumpAndSettle();
      expect(find.text('已连接'), findsOneWidget);
    });

    testWidgets('需要重新连接：显示"需要重新连接"', (tester) async {
      await tester.pumpWidget(_listApp([_feishuWith(PluginConnection.needsReauth)]));
      await tester.pumpAndSettle();
      expect(find.text('需要重新连接'), findsOneWidget);
    });

    testWidgets('英文模式无 CJK', (tester) async {
      await tester.pumpWidget(_listApp([_feishuEnWith(PluginConnection.needsReauth)], locale: testEn));
      await tester.pumpAndSettle();
      expectNoCjk(tester);
      expect(find.text('Reconnect required'), findsOneWidget);
    });
  });

  // ——— 抽屉 ———

  group('抽屉状态', () {
    testWidgets('已连接：抽屉显示"已连接"', (tester) async {
      await tester.pumpWidget(_drawerApp([_feishuWith(PluginConnection.connected)]));
      await tester.pumpAndSettle();
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(find.text('已连接'), findsOneWidget);
    });

    testWidgets('需要重新连接：抽屉显示"需要重新连接"', (tester) async {
      await tester.pumpWidget(_drawerApp([_feishuWith(PluginConnection.needsReauth)]));
      await tester.pumpAndSettle();
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(find.text('需要重新连接'), findsOneWidget);
    });

    testWidgets('英文模式无 CJK', (tester) async {
      await tester.pumpWidget(_drawerApp([_feishuEnWith(PluginConnection.needsReauth)], locale: testEn));
      await tester.pumpAndSettle();
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expectNoCjk(tester);
    });
  });

  // ——— 详情页 ———

  group('详情页状态', () {
    Future<void> pumpDetail(WidgetTester tester, PluginSummary summary,
        {String connection = 'none', Locale locale = testZh}) async {
      final isEn = locale == testEn;
      http.bodyOf = (req) => {
            'id': 'feishu-notes',
            'name': summary.name,
            'intro': summary.intro,
            'icon': {'glyph': isEn ? 'FN' : '笔', 'color': '#3370FF'},
            'needsAccount': true,
            'hasDailyCard': false,
            'installed': summary.installed,
            'serviceName': summary.serviceName,
            'connection': connection,
            'description': isEn ? 'Description text' : '说明文字',
            'dataLocation': isEn ? 'In Feishu' : '飞书里',
            'willDo': <String>[],
            'cannotDo': <String>[],
          };
      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginsProvider.overrideWith((_) => _FakePluginsNotifier([summary])),
          linkOpenerProvider.overrideWithValue(LinkOpener(launch: (_, {mode = LaunchMode.platformDefault}) async => true)),
        ],
        child: testMaterialApp(
          theme: AppTheme.light,
          locale: locale,
          home: const PluginDetailPage(pluginId: 'feishu-notes'),
        ),
      ));
      await tester.pumpAndSettle();
    }

    testWidgets('未连接：详情页 header 显示"未连接"', (tester) async {
      await pumpDetail(tester, _feishuWith(PluginConnection.none, installed: false), connection: 'none');
      expect(find.text('未连接'), findsOneWidget);
    });

    testWidgets('已连接：详情页 header 显示"已连接飞书"', (tester) async {
      await pumpDetail(tester, _feishuWith(PluginConnection.connected), connection: 'connected');
      expect(find.text('已连接飞书'), findsOneWidget);
    });

    testWidgets('需要重新连接：详情页 header 显示"需要重新连接"', (tester) async {
      await pumpDetail(tester, _feishuWith(PluginConnection.needsReauth), connection: 'needs_reauth');
      expect(find.text('需要重新连接'), findsOneWidget);
    });

    testWidgets('英文模式无 CJK', (tester) async {
      await pumpDetail(tester, _feishuEnWith(PluginConnection.needsReauth), connection: 'needs_reauth', locale: testEn);
      expectNoCjk(tester, allow: {'Feishu Notes', 'Feishu', 'Say it once and it is saved'});
      expect(find.text('Reconnect required'), findsOneWidget);
    });
  });
}
