import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

// ——— 假 PluginsNotifier ———
class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(List<PluginSummary> plugins) {
    state = PluginsState(plugins: plugins);
  }

  @override
  Future<void> load() async {} // 测试期间不改状态

  @override
  Future<void> install(String id) async {
    // 实际发 HTTP，让 FakeHttp 能记录请求；安装后把本地状态标为已安装
    await ApiService().installPlugin(id);
    state = PluginsState(
      plugins: state.plugins.map((p) => p.id == id ? p.copyWith(installed: true) : p).toList(),
    );
  }

  @override
  Future<void> uninstall(String id) async {}
}

// 断开成功场景专用：load() 把对应插件的 connection 改为 none，并统计调用次数
class _FakePluginsNotifierDisconnectable extends _FakePluginsNotifier {
  int loadCallCount = 0;

  _FakePluginsNotifierDisconnectable(super.plugins);

  @override
  Future<void> load() async {
    loadCallCount++;
    state = PluginsState(
      plugins: state.plugins.map((p) {
        if (p.id != 'feishu-notes') return p;
        return PluginSummary(
          id: p.id,
          name: p.name,
          intro: p.intro,
          icon: p.icon,
          needsAccount: p.needsAccount,
          hasDailyCard: p.hasDailyCard,
          installed: p.installed,
          serviceName: p.serviceName,
          connection: PluginConnection.none,
        );
      }).toList(),
    );
  }
}

// ——— 夹具 ———
const _feishuIcon = PluginIcon(glyph: '笔', color: '#3370FF');

PluginSummary _notInstalled() => const PluginSummary(
      id: 'feishu-notes',
      name: '飞书笔记',
      intro: '说一句就记下',
      icon: _feishuIcon,
      needsAccount: true,
      hasDailyCard: false,
      installed: false,
      serviceName: '飞书',
      connection: PluginConnection.none,
    );

PluginSummary _installedConnected() => const PluginSummary(
      id: 'feishu-notes',
      name: '飞书笔记',
      intro: '说一句就记下',
      icon: _feishuIcon,
      needsAccount: true,
      hasDailyCard: false,
      installed: true,
      serviceName: '飞书',
      connection: PluginConnection.connected,
    );

PluginSummary _installedNeedsReauth() => const PluginSummary(
      id: 'feishu-notes',
      name: '飞书笔记',
      intro: '说一句就记下',
      icon: _feishuIcon,
      needsAccount: true,
      hasDailyCard: false,
      installed: true,
      serviceName: '飞书',
      connection: PluginConnection.needsReauth,
    );

Map<String, dynamic> _detailJson({bool installed = false, String connection = 'none'}) => {
      'id': 'feishu-notes',
      'name': '飞书笔记',
      'intro': '说一句就记下',
      'icon': {'glyph': '笔', 'color': '#3370FF'},
      'needsAccount': true,
      'hasDailyCard': false,
      'installed': installed,
      'serviceName': '飞书',
      'connection': connection,
      'description': '说一句就记下，存进你的飞书',
      'dataLocation': '笔记存在你自己飞书里',
      'willDo': ['把你让它记的内容写进这张表'],
      'cannotDo': ['你的日程'],
    };

void main() {
  late FakeHttp http;
  late Uri? launchedUri;
  late LaunchMode? launchedMode;
  late bool launchResult;
  late LinkOpener fakeLinkOpener;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    launchedUri = null;
    launchedMode = null;
    launchResult = true;
    fakeLinkOpener = LinkOpener(
      launch: (uri, {mode = LaunchMode.platformDefault}) async {
        launchedUri = uri;
        launchedMode = mode;
        return launchResult;
      },
    );
    ApiService().init(httpClientAdapter: http);
  });

  Future<void> pump(WidgetTester tester, List<PluginSummary> plugins,
      {bool installed = false, String connection = 'none'}) async {
    http.bodyOf = (req) {
      if (req.method == 'GET' && req.path == '/plugins/feishu-notes') {
        return _detailJson(installed: installed, connection: connection);
      }
      if (req.method == 'POST' && req.path == '/plugins/feishu-notes/installation') {
        return <String, dynamic>{};
      }
      if (req.method == 'POST' && req.path == '/plugins/feishu-notes/connection/start') {
        return {'authorizeUrl': 'https://open.feishu.cn/authorize?test=1'};
      }
      if (req.method == 'DELETE' && req.path == '/plugins/feishu-notes/connection') {
        return {'connected': false};
      }
      return <String, dynamic>{};
    };
    final fakeNotifier = _FakePluginsNotifier(plugins);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        pluginsProvider.overrideWith((_) => fakeNotifier),
        linkOpenerProvider.overrideWithValue(fakeLinkOpener),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: const PluginDetailPage(pluginId: 'feishu-notes'),
      ),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('未安装未连接时显示"同意并连接飞书"按钮', (tester) async {
    await pump(tester, [_notInstalled()]);
    expect(find.text('同意并连接飞书'), findsOneWidget);
  });

  testWidgets('点击连接：先安装再发起授权，请求顺序正确，LinkOpener 以 externalApplication 打开', (tester) async {
    await pump(tester, [_notInstalled()]);

    await tester.tap(find.text('同意并连接飞书'));
    await tester.pumpAndSettle();

    // 请求顺序：POST /installation → POST /connection/start
    final postInstall = http.requests.where((r) => r.path == '/plugins/feishu-notes/installation').toList();
    final postStart = http.requests.where((r) => r.path == '/plugins/feishu-notes/connection/start').toList();
    expect(postInstall.length, 1, reason: '应只有一次安装请求');
    expect(postStart.length, 1, reason: '应只有一次 start 请求');
    expect(http.requests.indexOf(postInstall.first) < http.requests.indexOf(postStart.first), isTrue,
        reason: '安装必须在 start 之前');

    // LinkOpener 收到正确的 URL 和模式
    expect(launchedUri.toString(), 'https://open.feishu.cn/authorize?test=1');
    expect(launchedMode, LaunchMode.externalApplication);
  });

  testWidgets('LinkOpener 打开失败时 SnackBar 提示 linkOpenFailed，按钮保持不变', (tester) async {
    launchResult = false;
    await pump(tester, [_notInstalled()]);

    await tester.tap(find.text('同意并连接飞书'));
    await tester.pumpAndSettle();

    expect(find.byType(SnackBar), findsOneWidget);
    expect(find.text('打不开这个链接'), findsOneWidget);
    // 页面上仍显示连接按钮（状态未改变）
    expect(find.text('同意并连接飞书'), findsOneWidget);
  });

  testWidgets('startPluginConnection 失败时 SnackBar 提示，按钮不变', (tester) async {
    // 插件已安装但未连接，跳过安装步骤，直接 start
    http.statusOf = (req) {
      if (req.path == '/plugins/feishu-notes/connection/start') return 500;
      return 200;
    };
    http.bodyOf = (req) {
      if (req.method == 'GET' && req.path == '/plugins/feishu-notes') {
        return _detailJson(installed: true, connection: 'none');
      }
      return {'message': '服务暂时不可用'};
    };
    final fakeNotifier = _FakePluginsNotifier([
      const PluginSummary(
        id: 'feishu-notes',
        name: '飞书笔记',
        intro: '说一句就记下',
        icon: _feishuIcon,
        needsAccount: true,
        hasDailyCard: false,
        installed: true,
        serviceName: '飞书',
        connection: PluginConnection.none,
      )
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        pluginsProvider.overrideWith((_) => fakeNotifier),
        linkOpenerProvider.overrideWithValue(fakeLinkOpener),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: const PluginDetailPage(pluginId: 'feishu-notes'),
      ),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('同意并连接飞书'));
    await tester.pumpAndSettle();

    expect(find.byType(SnackBar), findsOneWidget);
    expect(find.text('同意并连接飞书'), findsOneWidget); // 按钮不变
    expect(launchedUri, isNull); // LinkOpener 未被调用
  });

  testWidgets('needsReauth 时警示色文字可见，连接按钮正常显示', (tester) async {
    await pump(tester, [_installedNeedsReauth()], installed: true, connection: 'needs_reauth');

    // 警示色提示文字可见
    expect(find.text('授权已失效，需要重新连接飞书'), findsOneWidget);
    // 连接按钮也在（行为与 none 相同）
    expect(find.text('同意并连接飞书'), findsOneWidget);
    // 断开连接按钮不出现
    expect(find.text('断开连接'), findsNothing);
  });

  testWidgets('已连接时显示断开按钮；取消确认不发 DELETE 请求', (tester) async {
    await pump(tester, [_installedConnected()], installed: true, connection: 'connected');

    expect(find.text('断开连接'), findsOneWidget);
    await tester.tap(find.text('断开连接'));
    await tester.pumpAndSettle();

    // 显示确认块
    expect(find.text('取消'), findsOneWidget);
    // 点取消
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();

    final deleteCount =
        http.requests.where((r) => r.method == 'DELETE' && r.path == '/plugins/feishu-notes/connection').length;
    expect(deleteCount, 0, reason: '取消后不应发 DELETE 请求');
    expect(find.text('断开连接'), findsOneWidget);
  });

  // ── 连接还在但没安装（测试账户清空数据之后）──────────────────────────────

  testWidgets('Scenario 测试账户清空后重新安装：显示「安装」，装完直接能用，不用再去飞书授权', (tester) async {
    await pump(tester, [_installedConnected().copyWith(installed: false)], connection: 'connected');

    expect(find.text('已连接飞书'), findsOneWidget);
    expect(find.text('安装'), findsOneWidget);
    for (final label in ['打开', '断开连接', '同意并连接飞书']) {
      expect(find.text(label), findsNothing);
    }

    await tester.tap(find.text('安装'));
    await tester.pumpAndSettle();

    expect(find.text('打开'), findsOneWidget);
    expect(find.text('断开连接'), findsOneWidget);
    expect(find.text('安装'), findsNothing);
    expect(http.requests.where((r) => r.method == 'POST').map((r) => r.path), ['/plugins/feishu-notes/installation']);
    expect(launchedUri, isNull);
  });

  testWidgets('没装、授权也失效了：还是「同意并连接」，不是「安装」', (tester) async {
    await pump(tester, [_installedNeedsReauth().copyWith(installed: false)], connection: 'needs_reauth');
    expect(find.text('同意并连接飞书'), findsOneWidget);
    expect(find.text('安装'), findsNothing);
  });

  // ── F9：断开确认流程 ───────────────────────────────────────────────────────

  testWidgets('F9：已连接 → 断开 → 确认 → DELETE 发出、load 被调用、页面回到连接按钮', (tester) async {
    final fakeNotifier = _FakePluginsNotifierDisconnectable([_installedConnected()]);
    // PluginsNotifier 基类构造时会调一次 load()；重置计数器，只统计断开流程中的调用
    fakeNotifier.loadCallCount = 0;
    var connection = 'connected';
    http.bodyOf = (req) {
      if (req.method == 'GET' && req.path == '/plugins/feishu-notes') {
        return _detailJson(installed: true, connection: connection);
      }
      if (req.method == 'DELETE' && req.path == '/plugins/feishu-notes/connection') {
        connection = 'none';
        return {'connected': false};
      }
      return <String, dynamic>{};
    };

    await tester.pumpWidget(ProviderScope(
      overrides: [
        pluginsProvider.overrideWith((_) => fakeNotifier),
        linkOpenerProvider.overrideWithValue(fakeLinkOpener),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: const PluginDetailPage(pluginId: 'feishu-notes'),
      ),
    ));
    await tester.pumpAndSettle();

    // 点触发按钮（OutlinedButton 断开连接）
    await tester.tap(find.text('断开连接'));
    await tester.pumpAndSettle();

    // 点确认按钮（FilledButton 断开连接 in _DisconnectConfirmBlock）
    await tester.tap(find.text('断开连接'));
    await tester.pumpAndSettle();

    final deleteCount = http.requests
        .where((r) => r.method == 'DELETE' && r.path == '/plugins/feishu-notes/connection')
        .length;
    expect(deleteCount, 1, reason: '应发出恰好一次 DELETE /plugins/feishu-notes/connection');
    expect(fakeNotifier.loadCallCount, 1, reason: 'load 应在断开后被调用一次');
    expect(find.text('同意并连接飞书'), findsOneWidget);
  });

  testWidgets('F9：断开失败（DELETE 500）显示 SnackBar、仍显示已连接', (tester) async {
    http.statusOf = (req) {
      if (req.method == 'DELETE' && req.path == '/plugins/feishu-notes/connection') return 500;
      return 200;
    };
    http.bodyOf = (req) {
      if (req.method == 'GET' && req.path == '/plugins/feishu-notes') {
        return _detailJson(installed: true, connection: 'connected');
      }
      return {'message': '断开失败'};
    };

    await tester.pumpWidget(ProviderScope(
      overrides: [
        pluginsProvider.overrideWith((_) => _FakePluginsNotifier([_installedConnected()])),
        linkOpenerProvider.overrideWithValue(fakeLinkOpener),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: const PluginDetailPage(pluginId: 'feishu-notes'),
      ),
    ));
    await tester.pumpAndSettle();

    // 点断开
    await tester.tap(find.text('断开连接'));
    await tester.pumpAndSettle();

    // 点确认
    await tester.tap(find.text('断开连接'));
    await tester.pumpAndSettle();

    // SnackBar 出现、连接状态未变（断开按钮仍在）
    expect(find.byType(SnackBar), findsOneWidget);
    expect(find.text('断开连接'), findsOneWidget);
  });
}
