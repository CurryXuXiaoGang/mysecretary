import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/pages/plugins/plugin_list_page.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

/// 移出名单以后：列表里照样有一行，详情只剩断开和卸载（自己接入的是删除）
Map<String, Object?> _off({bool installed = true, bool mine = false, String connection = 'connected'}) => {
      'id': mine ? 'r-abc' : 'youdao-notes',
      'name': '有道笔记',
      'icon': {'glyph': '记', 'color': '#2563EB'},
      'intro': '暂时不能用',
      'needsAccount': true,
      'hasDailyCard': false,
      'installed': installed,
      'serviceName': '有道云笔记',
      'connection': connection,
      'kind': 'plugin',
      'mine': mine,
      'needsFix': false,
      'reminder': null,
      'hasPlan': false,
      'unavailable': true,
      'description': '这个插件现在不能用',
      'dataLocation': '',
      'willDo': <String>[],
      'cannotDo': <String>[],
      'planStart': null,
      'keyGuide': null,
    };

void main() {
  setUp(() {
    TestWidgetsFlutterBinding.ensureInitialized();
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({'access_token': 't'});
  });

  Future<void> open(WidgetTester tester, String path, Map<String, Object?> plugin) async {
    ApiService().init(
        httpClientAdapter: FakeHttp()
          ..bodyOf = (o) => switch (o.path) {
                '/plugins/builder' => {'canCreate': false, 'purposes': [], 'colors': <String>[], 'limits': <String, int>{}},
                '/plugins' => [plugin],
                _ => plugin,
              });
    final router = GoRouter(initialLocation: path, routes: [
      GoRoute(path: '/plugins', builder: (_, __) => const PluginListPage()),
      GoRoute(path: '/plugins/:id', builder: (_, s) => PluginDetailPage(pluginId: s.pathParameters['id']!)),
    ]);
    await tester.pumpWidget(ProviderScope(child: testMaterialAppRouter(routerConfig: router, theme: AppTheme.light)));
    await tester.pumpAndSettle();
  }

  testWidgets('列表里有一行，写着暂时不能用，不叫人安装', (tester) async {
    await open(tester, '/plugins', _off(installed: false, mine: true, connection: 'none'));
    expect(find.text('有道笔记'), findsOneWidget);
    expect(find.text('暂时不能用'), findsOneWidget);
    expect(find.text(zhL10n.pluginInstall), findsNothing);
  });

  testWidgets('详情只有断开连接和卸载', (tester) async {
    await open(tester, '/plugins/youdao-notes', _off());
    expect(find.text(zhL10n.pluginDisconnect), findsOneWidget);
    expect(find.text(zhL10n.pluginUninstall), findsOneWidget);
    expect(find.text(zhL10n.pluginOpen), findsNothing);
    expect(find.text(zhL10n.pluginInstall), findsNothing);
    expect(find.text('这个插件现在不能用'), findsOneWidget);
  });

  testWidgets('卸掉以后回插件列表', (tester) async {
    await open(tester, '/plugins', _off(connection: 'none'));
    await tester.tap(find.text('有道笔记'));
    await tester.pumpAndSettle();
    await tester.tap(find.text(zhL10n.pluginUninstall));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, zhL10n.pluginUninstall));
    await tester.pumpAndSettle();
    expect(find.byType(PluginDetailPage), findsNothing);
    expect(find.byType(PluginListPage), findsOneWidget);
  });

  testWidgets('自己接入的、卸载过的：只有删除', (tester) async {
    await open(tester, '/plugins/r-abc', _off(installed: false, mine: true, connection: 'none'));
    expect(find.text(zhL10n.pluginDelete), findsOneWidget);
    for (final gone in [zhL10n.pluginDisconnect, zhL10n.pluginUninstall, zhL10n.pluginInstall, zhL10n.pluginEdit]) {
      expect(find.text(gone), findsNothing);
    }
  });
}
