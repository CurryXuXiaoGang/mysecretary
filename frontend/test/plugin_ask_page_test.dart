import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/pages/legal/legal_reconfirm_page.dart';
import 'package:mysecretary/pages/login/login_page.dart';
import 'package:mysecretary/pages/login/offline_page.dart';
import 'package:mysecretary/pages/plugins/plugin_ask_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/builder_fixtures.dart';
import 'support/builder_host.dart' show type;
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');
const _question = '今天体重多少？';

Map<String, dynamic> _plugin(String id, {String name = '体重记录', String text = _question, bool installed = true, bool reminds = true}) => {
      'id': id,
      'name': name,
      'intro': '',
      'icon': {'glyph': '重', 'color': '#4F6AF0'},
      'installed': installed,
      'mine': true,
      'reminder': reminds
          ? {'times': ['21:00'], 'days': [1, 2, 3, 4, 5, 6, 7], 'text': text, 'schedule': '每天 21:00'}
          : null,
    };

Map<String, dynamic> _saved(String id, int role, String content) =>
    {'id': id, 'userId': 'u', 'role': role, 'content': content, 'inputType': 1,
     'createdAt': DateTime.now().add(Duration(milliseconds: int.parse(id))).toUtc().toIso8601String()}; // 刚存进去的

void main() {
  late FakeHttp http;
  late List<Object> plugins, history;
  late int pluginsStatus;
  late List<(String, ChatContext?)> sent;
  late StreamController<Map<String, dynamic>> reply;
  late ProviderContainer container;

  setUp(() {
    final now = DateTime.now();
    final today = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    // 今天的问候都发过了，聊天里只有测试放的几句
    SharedPreferences.setMockInitialValues({'day_greeting_$today': true, 'night_greeting_$today': true});
    FlutterSecureStorage.setMockInitialValues({});
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_calendarChannel, (_) async => 0);
    plugins = [_plugin('u-1'), _plugin('u-2', name: '喝水', text: '喝水了吗？')];
    history = [_saved('1', 2, '改好了')];
    pluginsStatus = 200;
    sent = [];
    http = FakeHttp()
      ..statusOf = ((o) => o.path == '/plugins' ? pluginsStatus : 200)
      ..bodyOf = ((o) => switch (o.path) {
            '/plugins' => pluginsStatus == 200 ? plugins : <String, dynamic>{},
            '/chat/messages' => history,
            '/plugins/builder' => builderJson(),
            _ => const {'tasks': <Object>[], 'marks': <String, Object>{}, 'success': true},
          });
    ApiService().init(httpClientAdapter: http);
  });

  tearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
      .setMockMethodCallHandler(_calendarChannel, null));

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 100)); // 转圈的时候停不下来，不用 pumpAndSettle
    }
  }

  /// 打开真的 App；[tapped] 是点了哪条通知启动的
  Future<void> openApp(WidgetTester tester, {String? tapped = 'plugin:u-1', String location = '/chat', AuthNotifier Function()? auth}) async {
    container = ProviderContainer(overrides: [
      authProvider.overrideWith((_) => auth?.call() ?? LoggedInAuth()),
      testLanguageOverride,
      taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform())),
      chatProvider.overrideWith((_) => ChatNotifier(sendStream: (content, {inputType = 1, context, entry = 'chat'}) {
            sent.add((content, context));
            return (reply = StreamController()).stream;
          })),
    ]);
    addTearDown(container.dispose);
    container.read(pendingTaskOpenProvider.notifier).state = tapped;
    await tester.pumpWidget(UncontrolledProviderScope(container: container, child: MySecretaryApp(initialLocation: location)));
    await settle(tester);
  }

  Finder onPage(Finder what) => find.descendant(of: find.byType(PluginAskPage), matching: what);
  double top(WidgetTester tester, String text) => tester.getTopLeft(onPage(find.text(text))).dy;
  String hint(WidgetTester tester) =>
      tester.widget<TextField>(onPage(find.byKey(const Key('chat-input')))).decoration!.hintText!;

  Future<void> say(WidgetTester tester, String text) async {
    await tester.enterText(onPage(find.byKey(const Key('chat-input'))), text);
    await tester.tap(onPage(find.byKey(const Key('chat-send'))));
    await tester.pump();
  }

  Future<void> goBack(WidgetTester tester) async {
    await tester.tap(onPage(find.byType(BackButton)));
    await settle(tester);
  }

  testWidgets('App 没有运行时点开：顶上是插件名，最下面是问的那句，上面是原来的对话；返回到聊天页', (tester) async {
    await openApp(tester);
    expect(onPage(find.widgetWithText(AppBar, '体重记录')), findsOneWidget);
    expect(top(tester, _question), greaterThan(top(tester, '改好了')));
    expect(hint(tester), '回一句就行');

    await goBack(tester);
    expect(find.byType(PluginAskPage), findsNothing);
    expect(find.text('改好了'), findsOneWidget);
    expect(find.text(_question), findsNothing); // 没回就走，不留在聊天里
    expect(sent, isEmpty);
  });

  testWidgets('回一个数：带上是在回答哪个插件；答完照常聊，不再带', (tester) async {
    await openApp(tester);
    await say(tester, '62.4');
    expect(sent.single, ('62.4', const ChatContext.plugin('u-1', question: _question)));
    expect(top(tester, '62.4'), greaterThan(top(tester, _question)));

    history = [_saved('1', 2, '改好了'), _saved('2', 2, _question), _saved('3', 1, '62.4'), _saved('4', 2, '记好了')];
    reply.add({'type': 'done'});
    await settle(tester);
    expect(top(tester, '记好了'), greaterThan(top(tester, '62.4')));
    expect(onPage(find.text(_question)), findsOneWidget);
    expect(hint(tester), isNot('回一句就行'));

    await say(tester, '明天三点开会');
    expect(sent.last, ('明天三点开会', null));
    reply.add({'type': 'error', 'message': '出错了'});
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget); // 后来说的话出错，不再问一遍
  });

  testWidgets('没得到回复：再问一次，再回还带着', (tester) async {
    await openApp(tester);
    await say(tester, '62.4');
    reply.add({'type': 'error', 'message': 'LLM 服务调用失败'});
    await settle(tester);
    // 列表是倒着排的，第一个就是最下面的。原因在回的那句和再问的那句中间
    final asked = tester.getTopLeft(onPage(find.text(_question)).first).dy;
    expect(top(tester, 'LLM 服务调用失败'), inExclusiveRange(top(tester, '62.4'), asked));
    expect(hint(tester), '回一句就行');

    await say(tester, '62.5');
    expect(sent.last, ('62.5', const ChatContext.plugin('u-1', question: _question)));
  });

  group('这个提醒已经没有了：说一声，照样能聊', () {
    for (final (what, list) in [
      ('插件删了，或者是另一个账户的', <Object>[]),
      ('卸载了', [_plugin('u-1', installed: false)]),
      ('不再提醒了', [_plugin('u-1', reminds: false)]),
    ]) {
      testWidgets(what, (tester) async {
        plugins = list;
        await openApp(tester);
        expect(onPage(find.text('没找到这个提醒，插件可能已经卸载或者改过了')), findsOneWidget);
        expect(onPage(find.widgetWithText(AppBar, '提醒')), findsOneWidget);
        expect(find.text(_question), findsNothing);

        await say(tester, '明天三点开会');
        expect(sent.single, ('明天三点开会', null));
      });
    }

    testWidgets('重新取列表的时候，打了一半的字还在', (tester) async {
      plugins = [];
      await openApp(tester);
      await tester.enterText(onPage(find.byKey(const Key('chat-input'))), '打了一半');
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      expect(onPage(find.text('打了一半')), findsOneWidget);
      await settle(tester);
      expect(onPage(find.text('打了一半')), findsOneWidget);
    });
  });

  testWidgets('没有网络：说明原因；点重试，取回来就问', (tester) async {
    http.beforeFetch = (o) async {
      if (o.path == '/plugins' && pluginsStatus != 200) {
        throw DioException.connectionError(requestOptions: o, reason: '断网了');
      }
    };
    pluginsStatus = 0;
    await openApp(tester);
    expect(onPage(find.text('网络连接失败，请检查网络后重试')), findsOneWidget);
    expect(onPage(find.text(_question)), findsNothing);

    pluginsStatus = 200;
    await tester.tap(onPage(find.text('重试')));
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);
  });

  testWidgets('插件列表还没到：等着，到了再问', (tester) async {
    final arrives = Completer<void>();
    http.beforeFetch = (o) => o.path == '/plugins' ? arrives.future : Future.value();
    await openApp(tester);
    expect(onPage(find.byType(CircularProgressIndicator)), findsOneWidget);

    arrives.complete();
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);
  });

  testWidgets('App 在后台时点开：列表取过的马上就问，不等重新取回来；重新取到的里面没有了，再改口', (tester) async {
    await openApp(tester, tapped: null);
    final arrives = Completer<void>();
    http.beforeFetch = (o) => o.path == '/plugins' ? arrives.future : Future.value();
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    container.read(pendingTaskOpenProvider.notifier).state = 'plugin:u-1';
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);

    plugins = [];
    arrives.complete();
    await settle(tester);
    expect(onPage(find.text(_question)), findsNothing);
    expect(onPage(find.text('没找到这个提醒，插件可能已经卸载或者改过了')), findsOneWidget);
  });

  testWidgets('正在新建插件时点开：返回以后填的字都在', (tester) async {
    await openApp(tester, tapped: null, location: '/plugins/new');
    await tester.tap(find.text('记东西，回头看'));
    await settle(tester);
    await tester.tap(find.text('体重'));
    await settle(tester);
    await type(tester, '名字', '早上称重');

    container.read(pendingTaskOpenProvider.notifier).state = 'plugin:u-1';
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);
    await goBack(tester);
    expect(find.text('早上称重'), findsOneWidget);
  });

  testWidgets('没有登录：先到登录页，只有一层；登录以后接着打开', (tester) async {
    final auth = LoggedInAuth()..state = const AuthState();
    await openApp(tester, auth: () => auth);
    expect(find.byType(LoginPage, skipOffstage: false), findsOneWidget);
    expect(find.byType(PluginAskPage), findsNothing);

    auth.state = const AuthState(user: testUser);
    GoRouter.of(tester.element(find.byType(LoginPage))).go('/chat'); // 登录页登录成功以后做的事
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);
    await goBack(tester);
    expect(find.text('改好了'), findsOneWidget);
  });

  testWidgets('协议刚更新，点了才被拦下：同意以后接着打开', (tester) async {
    await openApp(tester, tapped: null);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('lastAgreedTermsVersion', 'v1');
    await prefs.setString('lastKnownTermsVersion', 'v2'); // App 打开以后才取回来的新版本
    container.read(pendingTaskOpenProvider.notifier).state = 'plugin:u-1';
    await settle(tester);
    expect(find.byType(LegalReconfirmPage), findsOneWidget);
    expect(find.byType(PluginAskPage), findsNothing);

    await prefs.setString('lastAgreedTermsVersion', 'v2');
    GoRouter.of(tester.element(find.byType(LegalReconfirmPage))).go('/chat'); // 同意以后那一页做的事
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);
    await goBack(tester);
    expect(find.text('改好了'), findsOneWidget);
  });

  testWidgets('App 还开着，点了才发现登录已经失效：登录以后接着打开', (tester) async {
    final auth = LoggedInAuth();
    await openApp(tester, tapped: null, auth: () => auth);
    container.read(pendingTaskOpenProvider.notifier).state = 'plugin:u-1';
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);
    auth.sessionExpired(); // 取数据时服务端说登录失效了
    await settle(tester);
    expect(find.byType(LoginPage), findsOneWidget);
    expect(find.byType(PluginAskPage), findsNothing);

    auth.state = const AuthState(user: testUser);
    GoRouter.of(tester.element(find.byType(LoginPage))).go('/chat'); // 登录成功以后那一页做的事
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);
  });

  testWidgets('App 完全退出、又没有网络：停在连不上页，不用重新登录；联网点「重试」以后接着打开', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    var offline = true;
    http.beforeFetch = (o) async {
      if (offline) throw DioException.connectionError(requestOptions: o, reason: '断网了');
    };
    final others = http.bodyOf!;
    http.bodyOf = (o) => o.path == '/users/me' ? {'id': '1', 'timezone': 'Asia/Shanghai'} : others(o);
    final auth = AuthNotifier(onSignedOut: () async {});
    await tester.runAsync(auth.checkAuth); // main() 启动时做的事
    await openApp(tester, auth: () => auth);
    expect(find.byType(OfflinePage), findsOneWidget);
    expect(find.byType(PluginAskPage), findsNothing);

    offline = false;
    await tester.tap(find.text('重试'));
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);
  });

  testWidgets('回的那句断在半路：先重新问；切走再回来，发现其实记好了，就不再问', (tester) async {
    await openApp(tester);
    await say(tester, '62.4');
    expect(onPage(find.text(_question)), findsOneWidget); // 回的时候补进对话里的那句
    reply.addError(DioException.connectionError(requestOptions: RequestOptions(path: '/chat/messages'), reason: '断网了'));
    await settle(tester);
    expect(onPage(find.text('网络连接失败，请检查网络后重试')), findsOneWidget);
    expect(hint(tester), '回一句就行');

    history = [_saved('1', 2, '改好了'), _saved('2', 2, _question), _saved('3', 1, '62.4'), _saved('4', 2, '记好了')];
    for (final s in const [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused,
      AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
      tester.binding.handleAppLifecycleStateChanged(s);
    }
    await settle(tester);
    expect(onPage(find.text('记好了')), findsOneWidget);
    expect(onPage(find.text('网络连接失败，请检查网络后重试')), findsNothing);
    expect(onPage(find.text(_question)), findsOneWidget); // 只有记录里那句，下面没有再问
    expect(hint(tester), isNot('回一句就行'));
  });

  testWidgets('回的那句是切走时断的、其实记好了：不写没网，也没有再问过', (tester) async {
    await openApp(tester);
    await say(tester, '62.4');
    void go(List<AppLifecycleState> states) => states.forEach(tester.binding.handleAppLifecycleStateChanged);
    go(const [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]);
    history = [_saved('1', 2, '改好了'), _saved('2', 2, _question), _saved('3', 1, '62.4'), _saved('4', 2, '记好了')];
    final slow = Completer<void>();
    http.beforeFetch = (o) async => o.path == '/chat/messages' ? slow.future : null;
    go(const [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]);
    reply.addError(DioException.connectionError(requestOptions: RequestOptions(path: '/chat/messages'), reason: '断网了'));
    for (var i = 0; i < 2; i++) {
      await settle(tester);
      expect(onPage(find.text('网络连接失败，请检查网络后重试')), findsNothing);
      expect([onPage(find.text(_question)).evaluate().length, hint(tester) == '回一句就行'], [1, false]);
      if (i == 0) slow.complete();
    }
    expect(onPage(find.text('记好了')), findsOneWidget);
  });

  testWidgets('回的那句是切走时断的、秘书也真的没回好：再问一次，再回还带着', (tester) async {
    await openApp(tester);
    await say(tester, '62.4');
    void go(List<AppLifecycleState> states) => states.forEach(tester.binding.handleAppLifecycleStateChanged);
    go(const [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]);
    // 服务端存了问的和答的，自己出了错，没有回复
    history = [_saved('1', 2, '改好了'), _saved('2', 2, _question), _saved('3', 1, '62.4')];
    reply.addError(DioException.connectionError(requestOptions: RequestOptions(path: '/chat/messages'), reason: '断网了'));
    go(const [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]);
    for (var i = 0; i < 40; i++) {
      await tester.pump(const Duration(seconds: 1));
    }
    await settle(tester);
    expect(onPage(find.text('网络连接失败，请检查网络后重试')), findsOneWidget);
    expect(hint(tester), '回一句就行');
    expect(onPage(find.text(_question)), findsNWidgets(2)); // 记录里那句，和最下面再问的
    await say(tester, '62.4');
    expect(sent.last, ('62.4', const ChatContext.plugin('u-1', question: _question)));
  });

  testWidgets('第一次取列表失败，点重试：转圈等着，不说没找到', (tester) async {
    pluginsStatus = 0;
    http.beforeFetch = (o) async {
      if (o.path == '/plugins' && pluginsStatus != 200) {
        throw DioException.connectionError(requestOptions: o, reason: '断网了');
      }
    };
    await openApp(tester);
    expect(onPage(find.text('网络连接失败，请检查网络后重试')), findsOneWidget);

    final arrives = Completer<void>();
    pluginsStatus = 200;
    http.beforeFetch = (o) => o.path == '/plugins' ? arrives.future : Future.value();
    await tester.tap(onPage(find.text('重试')));
    await tester.pump();
    expect(onPage(find.byType(CircularProgressIndicator)), findsOneWidget);
    expect(onPage(find.text('没找到这个提醒，插件可能已经卸载或者改过了')), findsNothing);

    arrives.complete();
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);
  });

  testWidgets('取过列表以后刷新失败：照样能聊，打了一半的字还在', (tester) async {
    plugins = [];
    await openApp(tester);
    expect(onPage(find.text('没找到这个提醒，插件可能已经卸载或者改过了')), findsOneWidget);
    await tester.enterText(onPage(find.byKey(const Key('chat-input'))), '打了一半');

    http.beforeFetch = (o) async {
      if (o.path == '/plugins') throw DioException.connectionError(requestOptions: o, reason: '断网了');
    };
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await settle(tester);
    expect(onPage(find.text('网络连接失败，请检查网络后重试')), findsNothing);
    expect(onPage(find.byKey(const Key('chat-input'))), findsOneWidget);
    expect(onPage(find.text('打了一半')), findsOneWidget);
  });

  testWidgets('正在回复时提交（键盘的完成键）：问的那句还在；回复完再发，带着插件', (tester) async {
    await openApp(tester);
    unawaited(container.read(chatProvider.notifier).sendMessage('先说一句')); // 不是在提问页上发的，还没回答
    await settle(tester);
    expect(onPage(find.text(_question)), findsOneWidget);

    await tester.enterText(onPage(find.byKey(const Key('chat-input'))), '62.4');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await settle(tester);
    expect(sent.last, ('先说一句', null)); // 没有再发一次
    expect(onPage(find.text(_question)), findsOneWidget);
    expect(hint(tester), '回一句就行');

    reply.add({'type': 'done'});
    await settle(tester);
    await say(tester, '62.4');
    expect(sent.last, ('62.4', const ChatContext.plugin('u-1', question: _question)));
  });

  testWidgets('回答以后又来了一句问候，再出错：问的那句还会再出现', (tester) async {
    await openApp(tester);
    await say(tester, '62.4');
    container.read(chatProvider.notifier).addProactiveGreeting('晚上好');
    await settle(tester);
    reply.add({'type': 'error', 'message': 'LLM 服务调用失败'});
    await settle(tester);
    expect(onPage(find.text(_question)), findsWidgets);
    expect(hint(tester), '回一句就行');
  });

  for (final brightness in Brightness.values) {
    testWidgets('${brightness.name}：320 宽、两倍字号，几行的话也不溢出', (tester) async {
      tester.view
        ..physicalSize = const Size(320, 640)
        ..devicePixelRatio = 1;
      tester.platformDispatcher
        ..textScaleFactorTestValue = 2
        ..platformBrightnessTestValue = brightness;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearAllTestValues);
      plugins = [_plugin('u-1', name: '每天睡前的下班三问', text: '满意的一件事？\n卡住的地方？\n明天先做什么？')];
      await openApp(tester);
      expect(tester.takeException(), isNull);
      expect(onPage(find.text('明天先做什么？')), findsOneWidget);
    });
  }
}
