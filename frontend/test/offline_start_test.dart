import 'dart:async';
import 'dart:collection';
import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/pages/chat/chat_page.dart';
import 'package:mysecretary/pages/login/login_page.dart';
import 'package:mysecretary/pages/login/offline_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/analytics/usage.dart';
import 'package:mysecretary/services/analytics/usage_setup.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');
const _noNetwork = '网络连接失败，请检查网络后重试';
const _title = '暂时连不上';
const _kept = '你的登录还在，连上以后接着用。';

/// 有的安卓手机换机、恢复备份以后，存的东西解不开
class _Unreadable extends MapView<String, String> {
  _Unreadable() : super({});

  @override
  String? operator [](Object? key) => throw PlatformException(code: 'BadPadding');
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const storage = FlutterSecureStorage();
  late FakeHttp http;
  late bool offline; // 没有网：什么都发不出去
  late int tried; // 连了几次
  late Map<String, int> status; // 某个接口出错
  late Map<String, Object> bodies;
  late int signedOut;
  late AuthNotifier auth;

  // 手机的时区和账号上的不一样，登录以后会去改一次
  Map<String, Object?> me(String id) =>
      {'id': id, 'nickname': id == '1' ? '小明' : '测试账户', 'timezone': 'Asia/Shanghai', 'isTestAccount': id != '1'};

  setUp(() {
    final now = DateTime.now();
    final today = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    SharedPreferences.setMockInitialValues({'day_greeting_$today': true, 'night_greeting_$today': true, 'copy_hint_done': true});
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    offline = false;
    tried = 0;
    status = {};
    bodies = {'/chat/messages': <Object>[], '/plugins': <Object>[], '/auth/refresh': {'accessToken': 'a2', 'refreshToken': 'r2'}};
    http = FakeHttp()
      ..beforeFetch = ((o) async {
        if (o.path == '/users/me') tried++;
        if (offline) throw DioException.connectionError(requestOptions: o, reason: '断网了');
      })
      ..statusOf = ((o) => status[o.path] ?? 200)
      ..bodyOf = ((o) => o.path == '/users/me' && status[o.path] == null
          ? me(o.headers['X-Test-Account'] == '1' ? '99' : '1')
          : bodies[o.path] ?? {'tasks': <Object>[], 'marks': <String, int>{}, 'success': true});
    signedOut = 0;
    auth = AuthNotifier(onSignedOut: () async => signedOut++);
    ApiService().init(httpClientAdapter: http, onSessionExpired: () => auth.sessionExpired());
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
  });
  tearDown(() {
    TestMode.active = false;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, null);
  });

  // ignore: invalid_use_of_protected_member
  AuthState now() => auth.state;
  Future<Map<String, String>> kept() => storage.readAll();

  group('启动时看登录还在不在', () {
    test('没有网：登录还在，写原因；不清本机的登录，也不清通知', () async {
      offline = true;
      await auth.checkAuth();
      expect([now().isLoggedIn, now().offline, now().isLoading], [false, _noNetwork, false]);
      expect(await kept(), {'access_token': 'a', 'refresh_token': 'r'});
      expect(signedOut, 0);
    });

    test('Scenario 服务端正在出错：登录留着；不把服务端自己的英文写出来', () async {
      for (final body in [<String, Object>{}, {'statusCode': 500, 'message': 'Internal server error'}]) {
        status['/users/me'] = 503;
        bodies['/users/me'] = body;
        await auth.checkAuth();
        expect([now().isLoggedIn, now().offline], [false, '操作失败，请稍后重试']);
      }
      bodies['/users/me'] = {'message': '登录服务暂时不可用'};
      await auth.checkAuth();
      expect(now().offline, '登录服务暂时不可用'); // 服务端给用户看的话照用
      expect((await kept())['refresh_token'], 'r');
    });

    test('登录要续期、续期没能完成：登录留着；登录服务出错的不说成没网', () async {
      status = {'/users/me': 401, '/auth/refresh': 502};
      bodies['/auth/refresh'] = <String, Object>{};
      await auth.checkAuth();
      expect([now().isLoggedIn, now().offline], [false, '操作失败，请稍后重试']);

      http.beforeFetch = (o) async =>
          o.path == '/auth/refresh' ? throw DioException.connectionError(requestOptions: o, reason: '断网了') : null;
      await auth.checkAuth();
      expect([now().isLoggedIn, now().offline], [false, _noNetwork]);
      expect((await kept())['refresh_token'], 'r');
    });

    test('Scenario 登录真的失效了：算退出登录', () async {
      status = {'/users/me': 401, '/auth/refresh': 401};
      await auth.checkAuth();
      expect([now().isLoggedIn, now().offline], [false, null]);
      expect(await kept(), isEmpty);
    });

    test('续上了服务端还是不认，或者根本没法续期：到登录页重新登录，不能困在连不上', () async {
      status = {'/users/me': 401};
      await auth.checkAuth();
      expect([now().isLoggedIn, now().offline], [false, null]);

      FlutterSecureStorage.setMockInitialValues({'access_token': 'a'});
      await auth.checkAuth();
      expect([now().isLoggedIn, now().offline], [false, null]);
    });

    test('手机里存的登录读不出来：到登录页，不能停在启动画面', () async {
      FlutterSecureStorage.setMockInitialValues(_Unreadable());
      await auth.checkAuth();
      expect([now().isLoggedIn, now().offline], [false, null]);
    });

    test('本来就没登录：没有网也是登录页', () async {
      FlutterSecureStorage.setMockInitialValues({});
      offline = true;
      await auth.checkAuth();
      expect([now().isLoggedIn, now().offline], [false, null]);
    });

    test('再连的途中原因还在，连上了才收起来', () async {
      offline = true;
      await auth.checkAuth();
      final seen = <String?>[];
      final stop = auth.addListener((s) => seen.add(s.offline), fireImmediately: false);
      await auth.checkAuth();
      offline = false;
      await auth.checkAuth();
      stop();
      expect(seen, [_noNetwork, _noNetwork, _noNetwork, null]); // 每次先记「正在连」，再是结果
      expect(now().user?.nickname, '小明');
    });

    test('资料取到了，只是改时区没成：照样算登录着', () async {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
          const MethodChannel('com.example.mysecretary/speech'), (_) async => 'Asia/Tokyo');
      addTearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(const MethodChannel('com.example.mysecretary/speech'), null));
      status['/users/me/settings'] = 500;
      await auth.checkAuth();
      expect(http.requests.map((r) => r.path), contains('/users/me/settings'));
      expect(now().isLoggedIn, isTrue);
    });

    test('在测试账户里点切回，正好断了网：测试账户退掉了，停在连不上；连上以后是自己的账户', () async {
      await storage.write(key: 'test_mode', value: '1');
      await auth.checkAuth();
      expect(now().user?.isTestAccount, isTrue);
      offline = true;
      expect(await auth.switchBack(), isTrue);
      expect([now().isLoggedIn, now().offline, TestMode.active], [false, _noNetwork, false]);
      offline = false;
      await auth.checkAuth();
      expect(now().user?.nickname, '小明');
    });
  });

  group('连不上页', () {
    late ProviderContainer container;

    Future<void> run(WidgetTester tester, [int times = 12]) async {
      for (var i = 0; i < times; i++) {
        await tester.pump(const Duration(milliseconds: 50));
      }
    }

    void switchBack(WidgetTester tester) {
      for (final s in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused,
        AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        tester.binding.handleAppLifecycleStateChanged(s);
      }
    }

    // main() 做的事：先看登录还在不在，再画界面。tapped 是点了哪条通知启动的
    // onSplash：还停在启动画面的时候做什么
    Future<void> start(WidgetTester tester, {String? tapped, Override? language, void Function()? onSplash}) async {
      container = ProviderContainer(overrides: [
        authProvider.overrideWith((_) => auth),
        language ?? testLanguageOverride,
        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform())),
      ]);
      addTearDown(container.dispose);
      await tester.runAsync(() async {
        final restoring = restoreSignIn(container);
        await Future<void>.delayed(const Duration(milliseconds: 5));
        onSplash?.call();
        await restoring;
      });
      container.read(pendingTaskOpenProvider.notifier).state = tapped;
      await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const MySecretaryApp()));
      await run(tester);
    }

    List<int> pages() => [for (final t in [OfflinePage, LoginPage, ChatPage]) find.byType(t).evaluate().length];
    final retry = find.byKey(const Key('offline-retry'));

    testWidgets('Scenario 开着飞行模式打开：说明原因和登录还在，不是登录页', (tester) async {
      offline = true;
      await start(tester);
      expect(pages(), [1, 0, 0]);
      for (final text in [_title, _noNetwork, _kept, '重试']) {
        expect(find.text(text), findsOneWidget, reason: text);
      }
    });

    testWidgets('点「重试」：正在连时转圈、不能再点；还是没连上就回到「重试」；连上了进聊天页', (tester) async {
      offline = true;
      await start(tester);
      final gate = Completer<void>();
      http.beforeFetch = (o) async {
        await gate.future;
        throw DioException.connectionError(requestOptions: o, reason: '断网了');
      };
      await tester.tap(retry);
      await run(tester, 2);
      expect(find.descendant(of: retry, matching: find.byType(CircularProgressIndicator)), findsOneWidget);
      expect(tester.widget<ElevatedButton>(retry).onPressed, isNull);
      expect(find.text(_noNetwork), findsOneWidget);
      gate.complete();
      await run(tester);
      expect(find.text('重试'), findsOneWidget);

      http.beforeFetch = null;
      await tester.tap(retry);
      await run(tester);
      expect(pages(), [0, 0, 1]);
    });

    testWidgets('Scenario 连上以后切回 App：自己连上。刚开网络那几秒还不通，会多试几次', (tester) async {
      offline = true;
      await start(tester);
      switchBack(tester);
      await run(tester, 30); // 1.5 秒，第一次没连上
      expect(pages(), [1, 0, 0]);
      offline = false;
      await run(tester, 30);
      expect(pages(), [0, 0, 1]);
    });

    testWidgets('切回来还是没有网：试一阵就停，按钮又能点', (tester) async {
      offline = true;
      await start(tester);
      switchBack(tester);
      await run(tester, 2);
      expect(tester.widget<ElevatedButton>(retry).onPressed, isNull);
      await tester.pump(const Duration(seconds: 15));
      await run(tester);
      expect(tester.widget<ElevatedButton>(retry).onPressed, isNotNull);
      expect(tried, 6); // 启动时一次，切回来五次
      await tester.pump(const Duration(minutes: 5));
      expect(tried, 6); // 不在后面一直连
    });

    testWidgets('正在连的时候又切走再切回来：不同时连两轮，接着往后数', (tester) async {
      offline = true;
      await start(tester);
      switchBack(tester);
      await run(tester, 2);
      switchBack(tester);
      await tester.pump(const Duration(seconds: 15));
      await run(tester);
      expect(tried, 7); // 启动时一次，正在连的那次，切回来五次
    });

    for (final (what, go) in <(String, Future<void> Function(WidgetTester))>[
      ('点了「重试」', (tester) => tester.tap(retry)),
      ('切回来自己连', (tester) async => switchBack(tester)),
    ]) {
      testWidgets('$what，还没有结果就去换网络，再切回来：网通了自己连上', (tester) async {
        offline = true;
        await start(tester);
        final gate = Completer<void>(); // Wi-Fi 连着、但不通外网：要等很久才说没连上
        http.beforeFetch = (o) async {
          await gate.future;
          throw DioException.connectionTimeout(requestOptions: o, timeout: const Duration(seconds: 10));
        };
        await go(tester);
        await run(tester, 2);
        switchBack(tester);
        gate.complete();
        http.beforeFetch = null;
        await tester.pump(const Duration(seconds: 3));
        await run(tester);
        expect(pages(), [0, 0, 1]);
      });
    }

    for (final (what, states) in [
      ('切走去开网络，再切回来', [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused,
        AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]),
      ('拉下控制中心开网络', [AppLifecycleState.inactive, AppLifecycleState.resumed]),
    ]) {
      // 打开时系统先说一次「到前台了」，在开始连以前、以后说到的都有
      for (final early in [true, false]) {
        testWidgets('还停在启动画面就$what，过几秒才通：出来以后自己连，不用点「重试」（${early ? '早' : '晚'}说到前台）', (tester) async {
          offline = true;
          http.beforeFetch = (o) async {
            if (o.path == '/users/me') tried++;
            await Future<void>.delayed(const Duration(milliseconds: 20));
            if (offline) throw DioException.connectionTimeout(requestOptions: o, timeout: const Duration(seconds: 10));
          };
          tester.binding.handleAppLifecycleStateChanged(early ? AppLifecycleState.resumed : AppLifecycleState.inactive);
          await start(tester, onSplash: () => [if (!early) AppLifecycleState.resumed, ...states].forEach(tester.binding.handleAppLifecycleStateChanged));
          expect(pages(), [1, 0, 0]);
          expect(tester.widget<ElevatedButton>(retry).onPressed, isNull); // 正在连
          await tester.pump(const Duration(seconds: 3));
          offline = false;
          await tester.pump(const Duration(seconds: 3));
          await run(tester);
          expect(pages(), [0, 0, 1]);
        });
      }
    }

    testWidgets('启动时哪儿都没去过：没连上就停着，不自己一直连', (tester) async {
      offline = true;
      // 刚打开时系统才说「到前台了」：iPhone 模拟器上量过，三次里有两次是在开始连以后才说
      final fails = http.beforeFetch!;
      http.beforeFetch = (o) async {
        await Future<void>.delayed(const Duration(milliseconds: 20)); // 连不通总要等一会儿
        return fails(o);
      };
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await start(tester, onSplash: () => tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed));
      await tester.pump(const Duration(seconds: 3));
      expect(tester.widget<ElevatedButton>(retry).onPressed, isNotNull);
      await tester.pump(const Duration(minutes: 1));
      expect(tried, 1);
      expect(tester.widget<ElevatedButton>(retry).onPressed, isNotNull);
    });

    testWidgets('正在连：按钮还是蓝的，看得见在转', (tester) async {
      offline = true;
      await start(tester);
      switchBack(tester);
      await run(tester, 2);
      final face = tester.widget<Material>(find.descendant(of: retry, matching: find.byType(Material)).first);
      expect(face.color, AppColors.light.primary);
      await tester.pump(const Duration(seconds: 15));
    });

    testWidgets('Scenario 点通知打开时没网：连上以后接着打开那条任务，返回是聊天页', (tester) async {
      offline = true;
      bodies['/tasks/7'] = {...taskToJson(makeTask(id: '7', title: '开会')), 'ancestors': <Object>[]};
      await start(tester, tapped: '7');
      expect(pages(), [1, 0, 0]);
      expect(find.byType(TaskDetailPage), findsNothing);

      offline = false;
      await tester.tap(retry);
      await run(tester, 20);
      expect(find.byType(TaskDetailPage), findsOneWidget);
      expect(find.text('开会'), findsWidgets);
      await tester.tap(find.byType(BackButton));
      await run(tester, 20);
      expect(pages(), [0, 0, 1]);
    });

    testWidgets('停在这一页时登录失效了：重试以后到登录页', (tester) async {
      offline = true;
      await start(tester);
      offline = false;
      status = {'/users/me': 401, '/auth/refresh': 401};
      await tester.tap(retry);
      await run(tester);
      expect(pages(), [0, 1, 0]);
    });

    testWidgets('使用统计：停在这一页时不记，连上以后第一页写明从这里来', (tester) async {
      await startUsage('android');
      addTearDown(() => Usage.tracker = null);
      final prefs = await SharedPreferences.getInstance();
      offline = true;
      await start(tester);
      followUsageAccount(container);
      await tester.pump(const Duration(minutes: 1));
      expect(pages(), [1, 0, 0]);
      expect(prefs.getKeys().where((k) => k.startsWith('usage_')), isEmpty);

      offline = false;
      await tester.tap(retry);
      await run(tester);
      final recorded = [for (final e in prefs.getStringList('usage_queue_1')!) jsonDecode(e) as Map];
      expect([for (final e in recorded) if (e['name'] == 'screen_view') e['props']], [
        {'screen': '/chat', 'from': '/offline'},
      ]);
      Usage.tracker!.dispose();
    });

    testWidgets('用着用着断了网：不会被带到这一页，也不会退出', (tester) async {
      await start(tester);
      expect(pages(), [0, 0, 1]);
      offline = true;
      switchBack(tester);
      await tester.pump(const Duration(seconds: 10)); // 等它试完几次
      await run(tester, 20);
      expect(pages(), [0, 0, 1]);
    });

    testWidgets('英文界面没有汉字', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      offline = true;
      await start(tester, language: languageProvider.overrideWith((ref) => LanguageNotifier(system: 'en')));
      expect(find.text("Can't connect right now"), findsOneWidget);
      expect(find.text('Network connection failed. Check your connection and try again.'), findsOneWidget);
      expectNoCjk(tester);
    });

    testWidgets('屏幕矮、字号大时放得下，「重试」滚得到', (tester) async {
      tester.view.physicalSize = const Size(320, 480);
      tester.view.devicePixelRatio = 1.0;
      tester.platformDispatcher.textScaleFactorTestValue = 1.6;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      offline = true;
      await start(tester);
      expect(tester.takeException(), isNull);
      await tester.ensureVisible(retry);
      expect(retry.hitTestable(), findsOneWidget);
    });
  });
}
