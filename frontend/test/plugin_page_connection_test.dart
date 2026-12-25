import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/pages/plugins/plugin_list_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'support/auth_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _input = '写一条笔记';
const _notConnected = '还没有连接飞书';
const _needsReauth = '飞书连接已失效，请重新连接';

/// 假服务端，飞书笔记的连接状态和真的一样变：授权在飞书那边过期了，要等用到它的时候才发现
class _Server {
  /// 数据库里记的状态，列表和详情给的都是它
  String connection = 'connected';
  bool installed = true;

  /// 授权已经过期，但还没有请求用到它
  bool expired = false;
  int pageFetches = 0;

  /// 接下来取页面失败几次
  int failPages = 0;

  /// 用户在飞书的页面上点了同意
  void agree() {
    connection = 'connected';
    expired = false;
  }

  Map<String, dynamic> get _summary => {
        'id': 'feishu-notes', 'name': '飞书笔记', 'intro': '说一句就记下，存进你的飞书',
        'icon': {'glyph': '笔', 'color': '#3370FF'}, 'needsAccount': true, 'hasDailyCard': false,
        'installed': installed, 'serviceName': '飞书', 'connection': connection,
        'kind': 'plugin', 'mine': false, 'needsFix': false,
      };

  /// 没连上时的页面（feishu-notes.page.ts）：提示和去连接的按钮；[unsaved] 是点了「记下」却没存上的那条
  Map<String, dynamic> _connectPage(String notice, {String? unsaved}) => {
        'title': '飞书笔记',
        'blocks': [
          {'type': 'notice', 'tone': 'warning', 'text': notice},
          if (unsaved != null) ...[
            {'type': 'text', 'text': '这条笔记还没记下。先复制下面的文字，重新连接飞书后再粘贴进来'},
            {'type': 'text', 'text': unsaved, 'copyable': true},
          ],
          {'type': 'buttons', 'buttons': [
            {'label': '连接飞书', 'style': 'primary', 'action': {'id': 'app:open_detail'}},
          ]},
        ],
      };

  /// 取首页要用到授权，过期了就在这时发现
  Map<String, dynamic> _page() {
    if (expired && connection == 'connected') connection = 'needs_reauth';
    return switch (connection) {
      'none' => _connectPage(_notConnected),
      'needs_reauth' => _connectPage(_needsReauth),
      _ => {
          'title': '飞书笔记',
          'blocks': [
            {'type': 'input', 'placeholder': _input, 'multiline': true, 'submitLabel': '记下', 'action': {'id': 'add_note'}},
            {'type': 'section', 'title': '12月25日'},
            {'type': 'card_list', 'items': [{'title': '王老师推荐《置身事内》'}]},
          ],
        },
    };
  }

  Object answer(RequestOptions o) {
    switch ('${o.method} ${o.path}') {
      case 'GET /plugins':
        return [_summary];
      case 'GET /plugins/builder':
        return {'canCreate': false, 'purposes': [], 'colors': [], 'limits': {}};
      case 'GET /plugins/feishu-notes':
        return {..._summary, 'description': '说一句就记下', 'dataLocation': '你自己的飞书', 'willDo': ['记笔记'], 'cannotDo': ['看日程']};
      case 'GET /plugins/feishu-notes/page':
        pageFetches++;
        if (failPages > 0) {
          failPages--;
          o.extra['status'] = 502;
          return {'message': '插件暂时不可用，请稍后再试'};
        }
        return _page();
      case 'POST /plugins/feishu-notes/actions':
        final page = _page();
        final unsaved = (o.data as Map)['text'] as String;
        return {'page': connection == 'connected' ? page : _connectPage(_needsReauth, unsaved: unsaved)};
      case 'POST /plugins/feishu-notes/connection/start':
        return {'authorizeUrl': 'https://open.feishu.cn/authorize?test=1'};
      case 'DELETE /plugins/feishu-notes/connection':
        connection = 'none';
        return {'connected': false};
      default:
        return const {'success': true};
    }
  }
}

void main() {
  late _Server server;
  late FakeHttp http;
  late List<Uri> opened;
  late Map<String, Completer<void>> delayed;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    server = _Server();
    delayed = {};
    // 服务端收到请求时就按那时的情况答好了；送到可能很晚
    http = FakeHttp()
      ..beforeFetch = (o) {
        o.extra['answer'] = server.answer(o);
        return delayed.remove('${o.method} ${o.path}')?.future ?? Future<void>.value();
      }
      ..statusOf = ((o) => o.extra['status'] as int? ?? 200)
      ..bodyOf = (o) => o.extra['answer'] as Object;
    opened = [];
    ApiService().init(httpClientAdapter: http);
  });

  /// 打开真的 App，停在 [location]
  Future<void> openApp(WidgetTester tester, {String location = '/plugins'}) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((_) => LoggedInAuth()),
        testLanguageOverride,
        linkOpenerProvider.overrideWithValue(LinkOpener(
          launch: (uri, {mode = LaunchMode.platformDefault}) async {
            opened.add(uri);
            return true;
          },
        )),
      ],
      child: MySecretaryApp(initialLocation: location),
    ));
    // 不用 pumpAndSettle：页面扣着没送到时一直在转圈，停不下来
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  /// 下一个 [request] 的回答先扣着，等到调用返回的函数才送到
  Future<void> Function() delay(WidgetTester tester, String request) {
    final arrive = delayed[request] = Completer<void>();
    return () async {
      arrive.complete();
      await tester.pumpAndSettle();
    };
  }

  /// 和插件抽屉里点一下一样，压在现在这一页上面
  Future<void> openPluginPage(WidgetTester tester) async {
    unawaited(GoRouter.of(tester.element(find.byType(PluginListPage))).push('/plugin/feishu-notes'));
    await tester.pumpAndSettle();
  }

  Future<void> tapText(WidgetTester tester, String text) async {
    await tester.tap(find.text(text));
    await tester.pumpAndSettle();
  }

  Future<void> write(WidgetTester tester, String text) async {
    await tester.enterText(find.byType(TextField), text);
    await tester.pump();
  }

  Future<void> goBack(WidgetTester tester) async {
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
  }

  /// 切出去再回到 App
  Future<void> leaveAndReturn(WidgetTester tester) async {
    for (final state in const [
      AppLifecycleState.inactive,
      AppLifecycleState.hidden,
      AppLifecycleState.paused,
      AppLifecycleState.hidden,
      AppLifecycleState.inactive,
      AppLifecycleState.resumed,
    ]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await tester.pumpAndSettle();
  }

  /// 详情页上点「同意并连接」，在浏览器里同意，回到 App
  Future<void> connectInFeishu(WidgetTester tester) async {
    await tapText(tester, '同意并连接飞书');
    expect(opened, hasLength(1));
    server.agree();
    await leaveAndReturn(tester);
  }

  for (final (situation, known) in [('列表里已经是需要重新连接', true), ('打开插件页时才发现授权过期', false)]) {
    testWidgets('Scenario 重新连接后打开（$situation）：看到输入框和最近的笔记，没有之前的提示', (tester) async {
      server.expired = true;
      if (known) server.connection = 'needs_reauth';
      await openApp(tester);
      await openPluginPage(tester);
      expect(find.text(_needsReauth), findsOneWidget);

      await tapText(tester, '连接飞书');
      await connectInFeishu(tester);
      await tapText(tester, '打开');

      expect(find.text(_needsReauth), findsNothing);
      expect(find.text(_input), findsOneWidget);
      expect(find.text('王老师推荐《置身事内》'), findsOneWidget);
      expect(server.pageFetches, 2);
    });
  }

  testWidgets('重新连接后直接返回，不点「打开」：插件页也已经是新的', (tester) async {
    server.expired = true;
    await openApp(tester);
    await openPluginPage(tester);
    await tapText(tester, '连接飞书');
    await connectInFeishu(tester);
    await goBack(tester);
    expect(find.text(_needsReauth), findsNothing);
    expect(find.text(_input), findsOneWidget);
  });

  testWidgets('重新连接后那一次没取到：点「打开」再取', (tester) async {
    server.expired = true;
    await openApp(tester);
    await openPluginPage(tester);
    await tapText(tester, '连接飞书');
    server.failPages = 1;
    await connectInFeishu(tester);
    await tapText(tester, '打开');
    expect(find.text(_input), findsOneWidget);
  });

  testWidgets('还没断开完就一路返回到插件列表：不报错，列表写着未连接', (tester) async {
    server.connection = 'none';
    await openApp(tester);
    await openPluginPage(tester);
    await tapText(tester, '连接飞书');
    await connectInFeishu(tester);
    final disconnected = delay(tester, 'DELETE /plugins/feishu-notes/connection');
    await tapText(tester, '断开连接');
    await tapText(tester, '断开连接'); // 确认
    await goBack(tester);
    await goBack(tester);
    expect(find.text('已连接'), findsOneWidget);

    await disconnected();
    expect(find.text('未连接'), findsOneWidget);
  });

  for (final (situation, early) in [('断开完了再返回', false), ('还没断开完就返回', true)]) {
    testWidgets('Scenario 断开后返回（$situation）：看到还没有连接的提示，不再列着之前的笔记', (tester) async {
      server.connection = 'none';
      await openApp(tester);
      await openPluginPage(tester);
      await tapText(tester, '连接飞书');
      await connectInFeishu(tester);
      await tapText(tester, '打开');
      expect(find.text('王老师推荐《置身事内》'), findsOneWidget);
      await goBack(tester);

      final disconnected = delay(tester, 'DELETE /plugins/feishu-notes/connection');
      await tapText(tester, '断开连接');
      await tapText(tester, '断开连接'); // 确认
      if (early) await goBack(tester);
      await disconnected();
      if (!early) await goBack(tester);

      expect(find.text(_notConnected), findsOneWidget);
      expect(find.text('王老师推荐《置身事内》'), findsNothing);
      expect(find.text(_input), findsNothing);
    });
  }

  for (final (situation, disconnected) in [('记下时才发现授权过期', false), ('在网页上断开了，手机上才点「记下」', true)]) {
    testWidgets('$situation：没记下的那条一直在，看过详情页、切出去再回来都还在', (tester) async {
      await openApp(tester);
      await openPluginPage(tester);
      disconnected ? server.connection = 'none' : server.expired = true;
      await write(tester, '买牛奶');
      await tapText(tester, '记下');
      expect(find.text(_needsReauth), findsOneWidget);
      expect(find.text('买牛奶'), findsOneWidget);

      await tester.pump(const Duration(milliseconds: 500));
      await tapText(tester, '连接飞书');
      expect(find.text('同意并连接飞书'), findsOneWidget);
      await goBack(tester);
      expect(find.text('买牛奶'), findsOneWidget);

      await leaveAndReturn(tester);
      expect(find.text('买牛奶'), findsOneWidget);
    });
  }

  testWidgets('正写着的时候在网页上断开了：切出去再回来，写了一半的字还在', (tester) async {
    await openApp(tester);
    await openPluginPage(tester);
    await write(tester, '写了一半');
    server.connection = 'none';
    await leaveAndReturn(tester);
    expect(find.text('写了一半'), findsOneWidget);
  });

  testWidgets('先发的列表请求后到，还写着已连接：「同意并连接」不消失，没记下的那条还在', (tester) async {
    await openApp(tester);
    await openPluginPage(tester);
    await write(tester, '买牛奶');
    final listArrives = delay(tester, 'GET /plugins');
    await leaveAndReturn(tester);
    server.expired = true;
    await tapText(tester, '记下');
    await tester.pump(const Duration(milliseconds: 500));
    await tapText(tester, '连接飞书');
    expect(find.text('同意并连接飞书'), findsOneWidget);

    await listArrives();
    expect(find.text('同意并连接飞书'), findsOneWidget);
    await goBack(tester);
    expect(find.text('买牛奶'), findsOneWidget);
  });

  testWidgets('Scenario 在网页上重新连接：手机上的列表一直写着已连接，点「打开」也看到输入框和最近的笔记', (tester) async {
    server.expired = true;
    await openApp(tester);
    await openPluginPage(tester);
    expect(find.text(_needsReauth), findsOneWidget);
    server.agree();
    await leaveAndReturn(tester);

    await tapText(tester, '连接飞书');
    await tapText(tester, '打开');
    expect(find.text(_needsReauth), findsNothing);
    expect(find.text(_input), findsOneWidget);
    expect(find.text('王老师推荐《置身事内》'), findsOneWidget);
  });

  testWidgets('插件列表这时才加载出来，或者切出去再回来、连接没变：不重新取，写了一半的字还在', (tester) async {
    final listArrives = delay(tester, 'GET /plugins');
    await openApp(tester, location: '/plugin/feishu-notes');
    await write(tester, '写了一半');

    await listArrives();
    expect(find.text('写了一半'), findsOneWidget);

    await leaveAndReturn(tester);
    expect(find.text('写了一半'), findsOneWidget);
    expect(server.pageFetches, 1);
  });

  testWidgets('页面还没取到，插件列表先加载出来：不多取一次', (tester) async {
    final pageArrives = delay(tester, 'GET /plugins/feishu-notes/page');
    await openApp(tester, location: '/plugin/feishu-notes');
    expect(http.requests.map((r) => r.path), contains('/plugins')); // 列表已经送到了
    expect(server.pageFetches, 1);

    await pageArrives();
    expect(find.text(_input), findsOneWidget);
  });

  testWidgets('页面已经是连上之后的，列表才跟上：不重新取，写了一半的字还在', (tester) async {
    server.connection = 'needs_reauth';
    await openApp(tester);
    server.agree(); // 在网页上重新连接的，手机没切出去过
    await openPluginPage(tester);
    await write(tester, '写了一半');
    await leaveAndReturn(tester);
    expect(find.text('写了一半'), findsOneWidget);
  });

  testWidgets('在别处卸载了：不重新取', (tester) async {
    await openApp(tester);
    await openPluginPage(tester);
    server
      ..installed = false
      ..connection = 'none';
    await leaveAndReturn(tester);
    expect(server.pageFetches, 1);
  });
}
