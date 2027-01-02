// 飞书笔记各连各的：详情页按服务端给的 appConnect 显示卡片、打开飞书、轮询
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _id = 'feishu-notes';
const _base = '/plugins/$_id';
const _app = '$_base/connection/app';
const _check = '$_base/connection/app/check';
const _link = 'https://open.feishu.cn/page/cli?user_code=ABCD';

Map<String, dynamic> _flow({
  String state = 'waiting',
  int step = 1,
  int totalSteps = 2,
  String title = '第 1 步：在飞书里创建应用',
  String text = '打开飞书点确认，什么都不用填。做完切回这里。',
  String? notice,
  String? link = _link,
  String? retryLabel,
  int? pollAfterMs = 3000,
}) =>
    {
      'state': state,
      'step': step,
      'totalSteps': totalSteps,
      'title': title,
      'text': text,
      'notice': notice,
      'link': link,
      'openLabel': '打开飞书',
      'checkLabel': '我做完了，查一下',
      'scanHint': '用手机飞书扫一扫',
      'expiresText': link == null ? null : '链接 10 分钟内有效',
      'retryLabel': retryLabel,
      'reason': state == 'failed' ? 'denied' : null,
      'pollAfterMs': pollAfterMs,
    };

final _step2 = _flow(step: 2, title: '第 2 步：允许读写笔记表', text: '应用建好了。再打开飞书，点一次同意。');
final _failed = _flow(
    state: 'failed', title: '你点了拒绝', text: '没有连接。', link: null, retryLabel: '重新开始', pollAfterMs: null);
final _done = _flow(state: 'connected', step: 2, title: '连上了', text: '', link: null, pollAfterMs: null);

void main() {
  late FakeHttp http;
  late bool installed;
  late String connection;
  late bool hasAppConnect;
  Map<String, dynamic>? flow; // 服务端手上的这次连接
  late int checkStatus;
  late List<(Uri, LaunchMode)> launched;
  late bool launchResult;

  Map<String, dynamic> json() => {
        'id': _id,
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
        'willDo': ['记'],
        'cannotDo': ['删'],
        'appConnect': hasAppConnect
            ? {
                'notes': ['第一条说明', '第二条说明'],
                'buttonLabel': '同意并连接飞书',
                'disconnectNote': '断开后笔记不会删。',
                'uninstallNote': '飞书里的应用要你自己删。',
                'flow': flow,
              }
            : null,
      };

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    installed = false;
    connection = 'none';
    hasAppConnect = true;
    flow = null;
    checkStatus = 200;
    launched = [];
    launchResult = true;
    http = FakeHttp();
    http.statusOf = (req) => req.path == _check ? checkStatus : 200;
    http.bodyOf = (req) {
      if (req.method == 'GET' && req.path == '/plugins') return [json()];
      if (req.method == 'GET' && req.path == _base) return json();
      if (req.path == '$_base/installation') installed = req.method == 'POST';
      if (req.path == _app) return {'flow': flow ??= _flow()};
      if (req.path == _check) {
        if (flow?['state'] == 'connected') connection = 'connected';
        return {'flow': flow};
      }
      if (req.method == 'DELETE' && req.path == '$_base/connection') {
        connection = 'none';
        flow = null;
        hasAppConnect = true;
      }
      return <String, dynamic>{};
    };
    ApiService().init(httpClientAdapter: http);
  });

  Future<void> pump(WidgetTester tester,
      {Size size = const Size(400, 1600), ThemeData? theme, Locale locale = testZh, double textScale = 1}) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = textScale;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        pluginsProvider.overrideWith((_) => PluginsNotifier()),
        linkOpenerProvider.overrideWithValue(LinkOpener(launch: (uri, {mode = LaunchMode.platformDefault}) async {
          launched.add((uri, mode));
          return launchResult;
        })),
      ],
      child: testMaterialApp(
          theme: theme ?? AppTheme.light, locale: locale, home: const PluginDetailPage(pluginId: _id)),
    ));
    await tester.pumpAndSettle();
  }

  List<String> posts() => [for (final r in http.requests) if (r.method == 'POST') r.path];
  int checks() => posts().where((p) => p == _check).length;
  int gets(String path) => http.requests.where((r) => r.method == 'GET' && r.path == path).length;

  Future<void> wait(WidgetTester tester, int ms) async {
    await tester.pump(Duration(milliseconds: ms));
    await tester.pumpAndSettle();
  }

  Future<void> tap(WidgetTester tester, String text) async {
    await tester.ensureVisible(find.text(text));
    await tester.tap(find.text(text));
    await tester.pumpAndSettle();
  }

  Future<void> lifecycle(WidgetTester tester, List<AppLifecycleState> states) async {
    for (final s in states) {
      tester.binding.handleAppLifecycleStateChanged(s);
    }
    await tester.pumpAndSettle();
  }

  Future<void> leaveApp(WidgetTester tester) =>
      lifecycle(tester, [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]);
  Future<void> returnToApp(WidgetTester tester) =>
      lifecycle(tester, [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]);

  testWidgets('appConnect 为 null：照旧走 connection/start', (tester) async {
    hasAppConnect = false;
    installed = true;
    await pump(tester);
    expect(find.text('第一条说明'), findsNothing);
    final ok = http.bodyOf!;
    http.bodyOf = (req) =>
        req.path == '$_base/connection/start' ? {'authorizeUrl': 'https://open.feishu.cn/a'} : ok(req);
    await tap(tester, '同意并连接飞书');
    expect(posts(), ['$_base/connection/start']);
  });

  testWidgets('没连上：说明在按钮上方；点按钮先安装再开始连接，换成卡片', (tester) async {
    await pump(tester);
    final button = tester.getTopLeft(find.text('同意并连接飞书')).dy;
    expect(tester.getTopLeft(find.text('第一条说明')).dy, lessThan(tester.getTopLeft(find.text('第二条说明')).dy));
    expect(tester.getTopLeft(find.text('第二条说明')).dy, lessThan(button));

    await tap(tester, '同意并连接飞书');

    expect(posts(), ['$_base/installation', _app]);
    for (final text in ['第 1 步：在飞书里创建应用', '打开飞书点确认，什么都不用填。做完切回这里。', '打开飞书', '链接 10 分钟内有效', '我做完了，查一下']) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    for (final text in ['同意并连接飞书', '第一条说明', '用手机飞书扫一扫']) {
      expect(find.text(text), findsNothing, reason: text);
    }
    expect(launched, isEmpty, reason: '不自动跳走');
  });

  testWidgets('开始连接失败：提示服务端的话，按钮还在', (tester) async {
    installed = true;
    http.statusOf = (req) => req.path == _app ? 429 : 200;
    final ok = http.bodyOf!;
    http.bodyOf = (req) => req.path == _app ? {'message': '太频繁了'} : ok(req);
    await pump(tester);
    await tap(tester, '同意并连接飞书');
    expect(find.text('太频繁了'), findsOneWidget);
    expect(find.text('同意并连接飞书'), findsOneWidget);
  });

  testWidgets('授权失效：警示语、说明和按钮都在', (tester) async {
    installed = true;
    connection = 'needs_reauth';
    await pump(tester);
    expect(find.text('授权已失效，需要重新连接飞书'), findsOneWidget);
    expect(find.text('第一条说明'), findsOneWidget);
    expect(find.text('同意并连接飞书'), findsOneWidget);
  });

  testWidgets('进度条：段数是 totalSteps，亮 step 段', (tester) async {
    installed = true;
    flow = _step2;
    await pump(tester);
    Color segment(int i) => (tester.widget<Container>(find.byKey(ValueKey('app-step-$i'))).decoration as BoxDecoration).color!;
    final c = tester.element(find.byType(PluginDetailPage)).colors;
    expect(segment(0), c.primary);
    expect(segment(1), c.primary);
    expect(find.byKey(const ValueKey('app-step-2')), findsNothing);
  });

  testWidgets('打开飞书：核对过的链接用 externalApplication 打开', (tester) async {
    installed = true;
    flow = _flow(notice: '上一个链接过期了，换了一个新的');
    await pump(tester);
    expect(find.text('上一个链接过期了，换了一个新的'), findsOneWidget);
    await tap(tester, '打开飞书');
    expect(launched, [(Uri.parse(_link), LaunchMode.externalApplication)]);
  });

  for (final url in ['https://feishu.cn/x', 'https://a.b.feishu.cn/x']) {
    testWidgets('放行 $url', (tester) async {
      installed = true;
      flow = _flow(link: url);
      await pump(tester);
      await tap(tester, '打开飞书');
      expect(launched.single.$1.toString(), url);
    });
  }

  for (final url in [
    'http://open.feishu.cn/x',
    'https://feishu.cn.example.com/x',
    'https://notfeishu.cn/x',
    'https://feishu.cn@example.com/x',
    'feishu://open',
  ]) {
    testWidgets('不打开 $url，给提示，卡片留着', (tester) async {
      installed = true;
      flow = _flow(link: url);
      await pump(tester);
      await tap(tester, '打开飞书');
      expect(launched, isEmpty);
      expect(find.text('打不开这个链接'), findsOneWidget);
      expect(find.text('第 1 步：在飞书里创建应用'), findsOneWidget);
    });
  }

  testWidgets('系统打不开：给提示，卡片留着', (tester) async {
    installed = true;
    flow = _flow();
    launchResult = false;
    await pump(tester);
    await tap(tester, '打开飞书');
    expect(find.text('打不开这个链接'), findsOneWidget);
    expect(find.text('打开飞书'), findsOneWidget);
  });

  testWidgets('进页面时有进行中的连接：按 pollAfterMs 轮询，走到第 2 步', (tester) async {
    installed = true;
    flow = _flow();
    await pump(tester);
    await wait(tester, 2000); // 进页面时 pumpAndSettle 已经走掉一点时间
    expect(checks(), 0);
    flow = _step2;
    await wait(tester, 1100);
    expect(checks(), 1);
    expect(find.text('第 2 步：允许读写笔记表'), findsOneWidget);
    await wait(tester, 3100);
    expect(checks(), 2);
  });

  testWidgets('到后台就停，回到前台马上查一次', (tester) async {
    installed = true;
    flow = _flow();
    await pump(tester);
    await leaveApp(tester);
    await wait(tester, 60000);
    expect(checks(), 0);
    flow = _step2;
    await returnToApp(tester);
    expect(checks(), 1);
    expect(find.text('第 2 步：允许读写笔记表'), findsOneWidget);
    await wait(tester, 3100);
    expect(checks(), 2);
  });

  testWidgets('查到一半切到后台：结果回来也不接着排', (tester) async {
    installed = true;
    flow = _flow();
    final held = Completer<void>();
    http.beforeFetch = (req) async {
      if (req.path == _check) await held.future;
    };
    await pump(tester);
    await tester.pump(const Duration(milliseconds: 3100));
    await leaveApp(tester);
    held.complete();
    await wait(tester, 60000);
    expect(checks(), 1);
    await returnToApp(tester);
    expect(checks(), 2);
  });

  testWidgets('离开页面就停', (tester) async {
    installed = true;
    flow = _flow();
    await pump(tester);
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 60));
    expect(checks(), 0);
  });

  testWidgets('查询失败：保留卡片，5 秒后再试', (tester) async {
    installed = true;
    flow = _flow();
    checkStatus = 500;
    await pump(tester);
    await wait(tester, 3100);
    expect(checks(), 1);
    expect(find.text('第 1 步：在飞书里创建应用'), findsOneWidget);
    expect(find.byType(SnackBar), findsNothing);
    await wait(tester, 4000);
    expect(checks(), 1);
    checkStatus = 200;
    flow = _step2;
    await wait(tester, 1100);
    expect(checks(), 2);
    expect(find.text('第 2 步：允许读写笔记表'), findsOneWidget);
  });

  testWidgets('查询被拒（403）：不再重试', (tester) async {
    installed = true;
    flow = _flow();
    checkStatus = 403;
    await pump(tester);
    await wait(tester, 3100);
    await wait(tester, 60000);
    expect(checks(), 1);
  });

  testWidgets('「我做完了，查一下」马上查；查不动时提示', (tester) async {
    installed = true;
    flow = _flow(pollAfterMs: null);
    await pump(tester);
    await wait(tester, 60000);
    expect(checks(), 0, reason: 'pollAfterMs 为 null 不轮询');
    flow = _step2;
    await tap(tester, '我做完了，查一下');
    expect(checks(), 1);
    expect(find.text('第 2 步：允许读写笔记表'), findsOneWidget);

    checkStatus = 500;
    await tap(tester, '我做完了，查一下');
    expect(find.byType(SnackBar), findsOneWidget);
    expect(find.text('第 2 步：允许读写笔记表'), findsOneWidget);
  });

  testWidgets('查询没回来时按钮转圈，点不动，不再发第二次', (tester) async {
    installed = true;
    flow = _flow(pollAfterMs: 3000);
    final held = Completer<void>();
    http.beforeFetch = (req) async {
      if (req.path == _check) await held.future;
    };
    await pump(tester);
    final button = find.widgetWithText(OutlinedButton, '我做完了，查一下');
    await tester.tap(button);
    await tester.pump();
    final spinner = find.descendant(of: find.byType(OutlinedButton), matching: find.byType(CircularProgressIndicator));
    expect(spinner, findsOneWidget);
    expect(tester.widget<OutlinedButton>(find.ancestor(of: spinner, matching: find.byType(OutlinedButton))).onPressed, isNull);
    // 轮询到点、切走又回来，也不再发
    await tester.pump(const Duration(seconds: 10));
    await tester.binding.runAsync(() async {});
    for (final s in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused,
      AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
      tester.binding.handleAppLifecycleStateChanged(s);
    }
    await tester.pump();
    flow = _step2;
    held.complete();
    await tester.pumpAndSettle();
    expect(checks(), 1);
    expect(find.text('第 2 步：允许读写笔记表'), findsOneWidget);
    expect(spinner, findsNothing);
  });

  testWidgets('自动查询没回来时点按钮：按钮转圈，还是只有一次请求', (tester) async {
    installed = true;
    flow = _flow();
    final held = Completer<void>();
    http.beforeFetch = (req) async {
      if (req.path == _check) await held.future;
    };
    await pump(tester);
    await tester.pump(const Duration(milliseconds: 3100));
    await tester.tap(find.widgetWithText(OutlinedButton, '我做完了，查一下'));
    await tester.pump();
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    held.complete();
    await tester.pumpAndSettle();
    expect(checks(), 1);
    expect(find.byType(CircularProgressIndicator), findsNothing);
  });

  testWidgets('失败：标题、原因和重新开始；重新开始调第一个接口', (tester) async {
    installed = true;
    flow = _failed;
    await pump(tester);
    expect(find.text('你点了拒绝'), findsOneWidget);
    expect(find.text('没有连接。'), findsOneWidget);
    expect(find.text('打开飞书'), findsNothing);
    expect(find.text('我做完了，查一下'), findsNothing);
    expect(find.byKey(const ValueKey('app-step-0')), findsNothing);
    final semantics = tester.ensureSemantics();
    expect(find.bySemanticsLabel(RegExp('你点了拒绝[\\s\\S]*没有连接')), findsOneWidget);
    semantics.dispose();

    flow = null;
    await tap(tester, '重新开始');
    expect(posts(), [_app]);
    expect(find.text('第 1 步：在飞书里创建应用'), findsOneWidget);
  });

  testWidgets('重新开始还没回来就切走又回来：结果不丢', (tester) async {
    installed = true;
    flow = _failed;
    final held = Completer<void>();
    http.beforeFetch = (req) async {
      if (req.path == _app) await held.future;
    };
    await pump(tester);
    await tester.tap(find.text('重新开始'));
    await tester.pump();
    await leaveApp(tester);
    await returnToApp(tester);
    flow = null;
    held.complete();
    await tester.pumpAndSettle();
    expect(find.text('第 1 步：在飞书里创建应用'), findsOneWidget);
  });

  testWidgets('查到连上了：重取详情和列表，显示已连接', (tester) async {
    installed = true;
    flow = _flow();
    await pump(tester);
    final details = gets(_base), lists = gets('/plugins');
    flow = _done;
    await wait(tester, 3100);

    expect(gets(_base), details + 1);
    expect(gets('/plugins'), lists + 1);
    expect(find.text('已连接飞书'), findsOneWidget);
    expect(find.text('打开'), findsOneWidget);
    expect(find.text('断开连接'), findsOneWidget);
    await wait(tester, 60000);
    expect(checks(), 1);
  });

  testWidgets('连上了但没重取到：5 秒后再取', (tester) async {
    installed = true;
    flow = _flow();
    await pump(tester);
    var broken = true;
    http.statusOf = (req) => broken && req.method == 'GET' ? 500 : 200;
    flow = _done;
    await wait(tester, 3100);
    expect(find.text('已连接飞书'), findsNothing);
    broken = false;
    await wait(tester, 5100);
    expect(find.text('已连接飞书'), findsOneWidget);
  });

  testWidgets('查回来没有进行中的连接了：重取一次，按服务端的显示', (tester) async {
    installed = true;
    flow = _flow();
    await pump(tester);
    flow = null;
    connection = 'connected';
    await wait(tester, 3100);
    expect(find.text('已连接飞书'), findsOneWidget);
  });

  testWidgets('查询还没回来就换了账户：不画、不再查', (tester) async {
    installed = true;
    flow = _flow();
    final held = Completer<void>();
    http.beforeFetch = (req) async {
      if (req.path == _check) await held.future;
    };
    await pump(tester);
    await tester.pump(const Duration(milliseconds: 3100));
    ApiService().enterTestMode(); // ignore: discarded_futures
    await tester.pump();
    flow = _step2;
    held.complete();
    await wait(tester, 60000);
    expect(find.text('第 2 步：允许读写笔记表'), findsNothing);
    await returnToApp(tester);
    expect(checks(), 1);
  });

  testWidgets('换了账户以后点按钮：不发请求', (tester) async {
    installed = true;
    await pump(tester);
    await ApiService().enterTestMode();
    await tap(tester, '同意并连接飞书');
    expect(posts(), isEmpty);
  });

  testWidgets('断开确认用 disconnectNote；断开后重取详情，出现各连各的说明', (tester) async {
    installed = true;
    connection = 'connected';
    await pump(tester);
    await tap(tester, '断开连接');
    expect(find.text('断开后笔记不会删。'), findsOneWidget);
    await tap(tester, '断开连接');
    expect(find.text('第一条说明'), findsOneWidget);
    expect(find.text('同意并连接飞书'), findsOneWidget);
  });

  testWidgets('老连接断开以后也按服务端新给的显示', (tester) async {
    installed = true;
    connection = 'connected';
    hasAppConnect = false;
    await pump(tester);
    await tap(tester, '断开连接');
    expect(find.textContaining('断开后秘书不能再读写你在飞书里的内容'), findsOneWidget);
    await tap(tester, '断开连接');
    expect(find.text('第一条说明'), findsOneWidget);
  });

  testWidgets('卸载确认：原来那句后面另起一段 uninstallNote', (tester) async {
    installed = true;
    connection = 'connected';
    hasAppConnect = true;
    // 连着账号的插件页上是打开和断开；移出名单的才有卸载
    final ok = http.bodyOf!;
    http.bodyOf = (req) => req.method == 'GET' && req.path == _base
        ? {...json(), 'unavailable': true}
        : ok(req);
    await pump(tester);
    await tap(tester, '卸载');
    final note = find.text('飞书里的应用要你自己删。');
    expect(note, findsOneWidget);
    expect(tester.getTopLeft(note).dy, greaterThan(tester.getTopLeft(find.textContaining('卸载后')).dy));
  });

  for (final (name, theme) in [('浅色', AppTheme.light), ('深色', AppTheme.dark)]) {
    testWidgets('小屏、大字、英文、$name：不溢出', (tester) async {
      installed = true;
      flow = {
        ..._flow(
            title: 'Step 1: Create the app in Feishu',
            text: 'Open Feishu and confirm. Nothing to fill in. Then come back here.',
            notice: 'The last link expired, so here is a new one'),
        'openLabel': 'Open Feishu',
        'checkLabel': "I'm done, check now",
        'expiresText': 'Link valid for 10 minutes',
      };
      await pump(tester, size: const Size(320, 568), theme: theme, locale: testEn, textScale: 2);
      await tester.ensureVisible(find.text("I'm done, check now"));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('英文界面：卡片上没有 App 自己写死的中文', (tester) async {
    installed = true;
    flow = {..._flow(title: 'Step 1', text: 'Open Feishu'), 'openLabel': 'Open', 'checkLabel': 'Check', 'expiresText': '10 min'};
    await pump(tester, locale: testEn);
    expectNoCjk(tester, allow: {'飞书', '说一句', '笔', '记', '删'});
  });
}
