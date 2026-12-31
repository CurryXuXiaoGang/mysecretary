import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/providers/plugin_page_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _id = 'youdao-notes';
const _guideUrl = 'https://mopen.163.com/';
const _button = '同意并连接有道云笔记';
const _fakeKey = 'fake-api-key';

Map<String, dynamic> _json({required bool installed, required String connection}) => {
      'id': _id,
      'name': '有道云笔记',
      'intro': '说一句就记下',
      'icon': {'glyph': '有', 'color': '#D9362B'},
      'needsAccount': true,
      'hasDailyCard': false,
      'installed': installed,
      'serviceName': '有道云笔记',
      'connection': connection,
      'description': '说一句就记下，存进你的有道云笔记',
      'dataLocation': '笔记存在你自己的账号里',
      'willDo': ['记'],
      'cannotDo': ['删'],
      'keyGuide': {
        'url': _guideUrl,
        'steps': ['用手机号登录开发者平台', '复制那一长串'],
        'label': 'API Key',
      },
    };

void main() {
  late FakeHttp http;
  Uri? launched;
  late bool installed;
  late String connection;
  int? keyStatus; // 提交密钥的响应码，null 是 200

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    launched = null;
    installed = false;
    connection = 'none';
    keyStatus = null;
    http = FakeHttp();
    http.statusOf = (req) {
      if (req.path == '/plugins/$_id/page') return 500; // 背后的插件页没取到，连上后要重取
      return req.path == '/plugins/$_id/connection/key' ? keyStatus ?? 200 : 200;
    };
    http.bodyOf = (req) {
      if (req.method == 'GET' && req.path == '/plugins') {
        return [_json(installed: installed, connection: connection)];
      }
      if (req.method == 'GET' && req.path == '/plugins/$_id') {
        return _json(installed: installed, connection: connection);
      }
      if (req.path == '/plugins/$_id/installation') installed = true;
      if (req.path == '/plugins/$_id/connection/key') {
        if (keyStatus != null) return {'message': '服务端的原话 $keyStatus'};
        connection = 'connected';
        return {'connected': true};
      }
      return <String, dynamic>{};
    };
    ApiService().init(httpClientAdapter: http);
  });

  Future<ProviderContainer> pump(WidgetTester tester) async {
    tester.view.physicalSize = const Size(400, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final container = ProviderContainer(overrides: [
      pluginsProvider.overrideWith((_) => PluginsNotifier()),
      linkOpenerProvider.overrideWithValue(LinkOpener(launch: (uri, {mode = LaunchMode.platformDefault}) async {
        launched = uri;
        return true;
      })),
    ]);
    addTearDown(container.dispose);
    await tester.pumpWidget(UncontrolledProviderScope(
      container: container,
      child: testMaterialApp(theme: AppTheme.light, home: const PluginDetailPage(pluginId: _id)),
    ));
    await tester.pumpAndSettle();
    return container;
  }

  FilledButton connectButton(WidgetTester tester) =>
      tester.widget<FilledButton>(find.widgetWithText(FilledButton, _button));

  List<String> posts() => [for (final r in http.requests) if (r.method == 'POST') r.path];

  Future<void> submit(WidgetTester tester) async {
    await tester.enterText(find.byType(TextField), _fakeKey);
    await tester.pump();
    await tester.tap(find.text(_button));
    await tester.pumpAndSettle();
  }

  testWidgets('未连接：说明下面是填密钥区块，上面不再有连接按钮', (tester) async {
    await pump(tester);

    for (final text in ['怎么拿到密钥', '用手机号登录开发者平台', '复制那一长串', 'API Key', '打开有道云笔记取密钥的页面',
      '密钥只在这一页填，不要发到聊天里。它会加密保存，断开连接就删掉。']) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.text(_button), findsOneWidget);
    expect(tester.getTopLeft(find.text(_button)).dy, greaterThan(tester.getTopLeft(find.text('删')).dy));
    expect(connectButton(tester).onPressed, isNull); // 没填不可点

    final field = tester.widget<TextField>(find.byType(TextField));
    expect(field.obscureText, isTrue);
    expect(field.autocorrect, isFalse);
    expect(field.enableSuggestions, isFalse);
  });

  testWidgets('链接用系统浏览器打开', (tester) async {
    await pump(tester);
    await tester.tap(find.text('打开有道云笔记取密钥的页面'));
    await tester.pumpAndSettle();
    expect(launched.toString(), _guideUrl);
  });

  testWidgets('没安装：先安装再提交密钥；成功后区块消失、背后的插件页重新取', (tester) async {
    final container = await pump(tester);
    container.listen(pluginPageProvider(_id), (_, __) {});
    await tester.pumpAndSettle();
    int pageLoads() => http.requests.where((r) => r.path == '/plugins/$_id/page').length;
    final before = pageLoads();

    await submit(tester);

    expect(posts(), ['/plugins/$_id/installation', '/plugins/$_id/connection/key']);
    expect(http.requests.firstWhere((r) => r.path.endsWith('/connection/key')).data, {'key': _fakeKey});
    expect(find.byType(TextField), findsNothing);
    expect(find.text('已连接有道云笔记'), findsOneWidget);
    expect(find.text('断开连接'), findsOneWidget);
    expect(pageLoads(), greaterThan(before));

    // 断开后再出现的输入框是空的
    connection = 'none';
    container.read(pluginsProvider.notifier).load(); // ignore: discarded_futures
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, isEmpty);
  });

  for (final status in [400, 502]) {
    testWidgets('$status：服务端的话原样显示在区块里，输入保留，可以再试', (tester) async {
      installed = true;
      keyStatus = status;
      await pump(tester);

      await submit(tester);

      expect(posts(), ['/plugins/$_id/connection/key']); // 装过了不再装
      expect(find.text('服务端的原话 $status'), findsOneWidget);
      expect(find.byType(SnackBar), findsNothing);
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, _fakeKey);
      expect(connectButton(tester).onPressed, isNotNull);
    });
  }

  testWidgets('授权失效：警示还在，用填密钥区块重连', (tester) async {
    installed = true;
    connection = 'needs_reauth';
    await pump(tester);
    expect(find.text('授权已失效，需要重新连接有道云笔记'), findsOneWidget);
    expect(find.byType(TextField), findsOneWidget);
    expect(find.text(_button), findsOneWidget);
  });

  testWidgets('已连接：没有填密钥区块', (tester) async {
    installed = true;
    connection = 'connected';
    await pump(tester);
    expect(find.byType(TextField), findsNothing);
    expect(find.text('怎么拿到密钥'), findsNothing);
  });

  testWidgets('安装还没回来就换了账户：密钥不发出去', (tester) async {
    final install = Completer<void>();
    http.beforeFetch = (req) async {
      if (req.path == '/plugins/$_id/installation') await install.future;
    };
    await pump(tester);

    await tester.enterText(find.byType(TextField), _fakeKey);
    await tester.pump();
    await tester.tap(find.text(_button));
    await tester.pump();
    ApiService().enterTestMode(); // ignore: discarded_futures
    await tester.pump();
    install.complete();
    await tester.pumpAndSettle();

    expect(posts(), ['/plugins/$_id/installation']);
  });

  testWidgets('安装失败：不发密钥，说明显示在区块里', (tester) async {
    http.statusOf = (req) => req.path == '/plugins/$_id/installation' ? 500 : 200;
    final ok = http.bodyOf!;
    http.bodyOf = (req) => req.path == '/plugins/$_id/installation' ? {'message': '装不上'} : ok(req);
    await pump(tester);

    await submit(tester);

    expect(posts(), ['/plugins/$_id/installation']);
    expect(find.text('装不上'), findsOneWidget);
    expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, _fakeKey);
  });

  for (final detailFails in [false, true]) {
    testWidgets('密钥存好了但列表没刷新出来（详情${detailFails ? '也取不到：提示' : '取得到：显示已连接'}）', (tester) async {
      installed = true;
      http.statusOf = (req) {
        final refreshing = req.method == 'GET' && connection == 'connected';
        if (refreshing && (req.path == '/plugins' || (detailFails && req.path == '/plugins/$_id'))) return 500;
        return 200;
      };
      await pump(tester);

      await submit(tester);

      expect(http.requests.where((r) => r.path == '/plugins/$_id').length, 2, reason: '重取了详情');
      expect(find.text('已连接有道云笔记'), detailFails ? findsNothing : findsOneWidget);
      expect(find.text('密钥已保存，但状态没刷新出来，请稍后重新打开这一页。'), detailFails ? findsOneWidget : findsNothing);
    });
  }

  test('没有 keyGuide 的插件解析成 null', () {
    final json = _json(installed: false, connection: 'none')..['keyGuide'] = null;
    expect(PluginDetail.fromJson(json).keyGuide, isNull);
  });
}
