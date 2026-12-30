import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/pages/login/login_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:table_calendar/table_calendar.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

const _calendar = MethodChannel('com.example.mysecretary/calendar');
const _permissions = MethodChannel('flutter.baseflow.com/permissions/methods');
const _noNetwork = '网络连接失败，请检查网络后重试';
const _banner = '点数不足，点击充值继续使用';

String _key(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// 手机和电脑共用的服务端；回复一句话时按真的流给
class _Server extends FakeHttp {
  bool offline = false;
  final broken = <String>{}; // 这几个接口正在出错
  int balance = 50;
  bool isTest = false;
  final tasks = <Task>[];
  bool gone = false; // 任务 7 在电脑上删了
  Object? stale; // 不为空时，下一个答复用这份旧的
  final history = <Map<String, dynamic>>[];
  StreamController<Uint8List>? reply;

  void says(int role, String content) => history.add({
        'id': '${history.length + 1}', 'userId': '1', 'role': role, 'content': content, 'inputType': 1,
        'createdAt': DateTime.now().toUtc().toIso8601String(),
      });

  Object _answer(RequestOptions o) => switch (o.path) {
        '/users/me' => {
            'id': isTest ? '99' : '1', 'nickname': '小明', 'timezone': 'Asia/Shanghai', 'isTestAccount': isTest,
            'morningGreetingTime': '00:00:00', 'nightSummaryTime': '00:00:00', // 晚间总结当天到不了，什么时候跑都一样
          },
        '/billing/quota' => {'balance': balance, 'estimatedReplies': balance},
        '/chat/messages' => [...history],
        '/plugins' => [
            {'id': 'u-1', 'name': '每日一句', 'intro': '', 'icon': {'glyph': '句', 'color': '#2563EB'}, 'hasDailyCard': true, 'installed': true, 'mine': true},
          ],
        '/plugins/daily-cards' => [
            {'pluginId': 'u-1', 'pluginName': '每日一句', 'card': {'blocks': [{'type': 'text', 'text': '今天的卡片'}]}},
          ],
        '/tasks' => {'tasks': [for (final t in tasks) if (t.periodStart == o.queryParameters['date']) taskToJson(t)]},
        '/tasks/today' || '/tasks/upcoming' => {'tasks': [for (final t in tasks) taskToJson(t)]},
        '/tasks/7/completion' => () {
            tasks[0] = tasks[0].copyWith(status: (o.data as Map)['completed'] == true ? 2 : 1);
            return taskToJson(tasks[0]);
          }(),
        '/tasks/calendar-marks' => {
            'marks': {for (final t in tasks) t.periodStart: tasks.where((x) => x.periodStart == t.periodStart).length},
          },
        final path when path.startsWith('/tasks/') => gone ? {'error': '任务不存在'} : {
            ...taskToJson(tasks.firstWhere((t) => path == '/tasks/${t.id}')),
            'ancestors': <Object>[],
          },
        _ => {'success': true},
      };

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    if (offline) {
      requests.add(options);
      throw DioException.connectionError(requestOptions: options, reason: '断网了');
    }
    if (options.method == 'POST' && options.path == '/chat/messages') {
      requests.add(options);
      reply = StreamController();
      return ResponseBody(reply!.stream, 200, headers: {Headers.contentTypeHeader: ['text/event-stream']});
    }
    statusOf = (o) => broken.contains(o.path) ? 503 : 200;
    bodyOf = (o) {
      final old = o.path == '/tasks/7' ? stale : null;
      if (old != null) stale = null;
      return old ?? _answer(o);
    };
    return super.fetch(options, requestStream, cancelFuture);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final today = _key(DateTime.now());
  late _Server server;
  late AuthNotifier auth;
  late int calendarPermission; // 0 没给，1 给了
  late List<List<String>> written; // 每次写进系统日历的标题
  late int prompts; // 弹了几次权限请求

  setUp(() {
    // 今天的问候、卡片都出过了：打开时安安静静的
    SharedPreferences.setMockInitialValues({
      'day_greeting_$today': true, 'plugin_daily_cards_$today': true, 'copy_hint_done': true,
      for (var i = 0; i < 12; i++) 'progress_greeting_${today}_$i': true,
    });
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    server = _Server()..says(2, '早先的回复');
    auth = AuthNotifier(onSignedOut: () async {});
    ApiService().init(httpClientAdapter: server, onSessionExpired: () => auth.sessionExpired());
    calendarPermission = 1;
    written = [];
    prompts = 0;
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(_calendar, (call) async {
      // 和原生代码一样：没给权限的，能弹就弹，不让弹就直接说没给
      final args = call.arguments as Map;
      if (calendarPermission == 0) {
        if (args['ask'] != false) prompts++;
        throw PlatformException(code: 'PERMISSION_DENIED');
      }
      written.add([for (final e in args['events'] as List) (e as Map)['title'] as String]);
      return 1;
    });
    messenger.setMockMethodCallHandler(_permissions, (call) async {
      if (call.method == 'requestPermissions') prompts++;
      return call.method == 'checkPermissionStatus' ? 0 : <int, int>{}; // iPhone 用 Xcode 直接装的，一律说没给
    });
  });
  tearDown(() {
    TestMode.active = false;
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(_calendar, null);
    messenger.setMockMethodCallHandler(_permissions, null);
  });

  Future<void> run(WidgetTester tester, [int times = 12]) async {
    for (var i = 0; i < times; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
  }

  Future<void> open(WidgetTester tester, {String? tab}) async {
    tester.view.physicalSize = const Size(402, 1100);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    await tester.runAsync(auth.checkAuth); // main() 启动时做的事
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((_) => auth), testLanguageOverride],
      child: const MySecretaryApp(),
    ));
    final container = ProviderScope.containerOf(tester.element(find.byType(MySecretaryApp)));
    if (container.read(authProvider).isLoggedIn) unawaited(container.read(billingProvider.notifier).load()); // 也是 main() 做的
    await run(tester, 20);
    if (tab != null) {
      await tester.tap(find.text(tab).last);
      await run(tester, 20);
    }
    written.clear();
    server.requests.clear();
  }

  void send(WidgetTester tester, List<AppLifecycleState> states) => states.forEach(tester.binding.handleAppLifecycleStateChanged);
  void leave(WidgetTester tester) =>
      send(tester, const [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]);
  Future<void> comeBack(WidgetTester tester) async {
    send(tester, const [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]);
    await run(tester);
  }

  List<String> asked() => [for (final r in server.requests) '${r.method} ${r.path}'];
  int dots(WidgetTester tester) =>
      tester.widget<TableCalendar<Task>>(find.byType(TableCalendar<Task>)).eventLoader!(DateTime.now()).length;
  Future<void> say(WidgetTester tester, String text) async {
    await tester.enterText(find.byKey(const Key('chat-input')).last, text);
    await tester.tap(find.byKey(const Key('chat-send')).last);
    await run(tester, 4);
  }
  Future<void> newDay() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.clear();
    await prefs.setBool('copy_hint_done', true);
  }

  testWidgets('Scenario 在电脑上加了任务：停在日历页的，列表和圆点都是新的，不闪加载中', (tester) async {
    await open(tester, tab: '日历');
    expect([find.text('暂无安排').evaluate().length, dots(tester)], [1, 0]);
    leave(tester);
    server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
    send(tester, const [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]);
    for (var i = 0; i < 12; i++) {
      await tester.pump(const Duration(milliseconds: 20));
      expect(find.byType(CircularProgressIndicator), findsNothing);
    }
    expect([find.text('开会').evaluate().length, dots(tester)], [1, 1]);
  });

  testWidgets('Scenario 在电脑上加了任务，再打开手机：写进系统日历，不用切标签、不用说话', (tester) async {
    await open(tester, tab: '我的');
    leave(tester);
    server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
    await comeBack(tester);
    expect([written, prompts], [[['开会']], 0]);
  });

  testWidgets('Scenario 没给日历权限的切回来：不写、也不弹；任务照取，好排提醒', (tester) async {
    calendarPermission = 0;
    await open(tester, tab: '我的');
    prompts = 0;
    leave(tester);
    await comeBack(tester);
    expect([written, prompts], [<List<String>>[], 0]);
    expect(asked(), contains('GET /tasks/upcoming'));
  });

  testWidgets('停在任务详情的：详情是新的，不闪加载中', (tester) async {
    server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
    await open(tester);
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/task/7');
    await run(tester, 20);
    leave(tester);
    server.tasks[0] = makeTask(id: '7', title: '开会改到四点', periodStart: today);
    await comeBack(tester);
    expect(find.descendant(of: find.byType(TaskDetailPage), matching: find.text('开会改到四点')), findsOneWidget);
  });

  group('停在任务详情，切回来马上勾选', () {
    late Completer<void> slow; // 切回来重取的详情，等它
    final check = find.byKey(const Key('task-completion-toggle'));
    final undone = find.descendant(of: find.byKey(const Key('task-completion-toggle')), matching: find.text('标记为已完成'));
    Future<void> comeBackSlowly(WidgetTester tester) async {
      server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
      await open(tester);
      GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/task/7');
      await run(tester, 20);
      leave(tester);
      slow = Completer();
      var first = true;
      server.beforeFetch = (o) async {
        if (o.path != '/tasks/7' || !first) return;
        first = false;
        final now = server._answer(o); // 服务端收到请求那一刻的
        await slow.future;
        if (!server.gone) server.stale = now;
      };
      await comeBack(tester);
    }

    testWidgets('勾好了，旧的详情才回来：还勾着，别的内容是新的', (tester) async {
      await comeBackSlowly(tester);
      expect(undone, findsOneWidget);
      await tester.tap(check);
      await run(tester);
      expect(undone, findsNothing);
      server.tasks[0] = Task.fromJson({...taskToJson(server.tasks[0]), 'title': '开会改到四点'}); // 电脑上又改了名字
      slow.complete();
      await run(tester);
      expect(undone, findsNothing);
      expect(find.descendant(of: find.byType(TaskDetailPage), matching: find.text('开会改到四点')), findsOneWidget);
    });

    testWidgets('勾选还没办完就去取的，办完以后才回来：还勾着，也不会一直转', (tester) async {
      server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
      await open(tester);
      GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/task/7');
      await run(tester, 20);
      final checking = Completer<void>();
      slow = Completer();
      var fetched = 0;
      server.beforeFetch = (o) async {
        if (o.path == '/tasks/7/completion') return checking.future;
        if (o.path != '/tasks/7' || ++fetched > 1) return;
        final now = server._answer(o); // 服务端收到请求那一刻的：还没勾
        await slow.future;
        server.stale = now;
      };
      leave(tester);
      await tester.tap(check);
      await comeBack(tester);
      checking.complete();
      await run(tester);
      slow.complete();
      await run(tester);
      expect(undone, findsNothing);
      expect(fetched, 2);
    });

    testWidgets('这条在电脑上删了，勾选也没成：说没有这条了，提示原因，不报错', (tester) async {
      await comeBackSlowly(tester);
      server.broken.add('/tasks/7/completion');
      final checking = Completer<void>();
      final before = server.beforeFetch!;
      server.beforeFetch = (o) => o.path == '/tasks/7/completion' ? checking.future : before(o);
      await tester.tap(check);
      await run(tester);
      server.gone = true; // 服务端答的是「没有这条了」
      slow.complete();
      await run(tester);
      checking.complete();
      await run(tester);
      expect(tester.takeException(), isNull);
      expect(find.byType(SnackBar), findsOneWidget);
      expect(find.text('任务不存在'), findsOneWidget);
    });
  });

  testWidgets('Scenario 放了一夜：停在聊天页的，出早上的问候和今天的卡片；在电脑上说的话排在问候上面', (tester) async {
    await open(tester);
    expect([find.text('智能问候').evaluate().length, find.text('今天的卡片').evaluate().length], [0, 0]);
    leave(tester);
    await newDay();
    server.says(1, '昨晚在电脑上说的');
    await comeBack(tester);
    expect(find.textContaining('早上好'), findsOneWidget);
    expect(find.text('今天的卡片'), findsOneWidget);
    expect(tester.getTopLeft(find.text('昨晚在电脑上说的')).dy, lessThan(tester.getTopLeft(find.textContaining('早上好')).dy));

    for (var i = 0; i < 2; i++) {
      leave(tester);
      await comeBack(tester);
    }
    expect([find.text('智能问候').evaluate().length, find.text('今天的卡片').evaluate().length], [1, 1]); // 出过的不再出
  });

  for (final (what, path) in [('早上的问候', '/tasks/today'), ('每日卡片', '/plugins/daily-cards')]) {
    testWidgets('清空测试数据以前就去取的$what，清空以后才到：不出', (tester) async {
      await open(tester);
      leave(tester);
      await newDay();
      final slow = Completer<void>();
      server.beforeFetch = (o) async => o.path == path ? slow.future : null;
      await comeBack(tester);
      server.history.clear();
      await say(tester, '清理数据');
      server.reply!
        ..add(Uint8List.fromList('data: {"type":"tool_result","tool":"reset_test_account"}\n\ndata: {"type":"done"}\n\n'.codeUnits))
        ..close(); // ignore: discarded_futures
      await run(tester);
      slow.complete();
      await run(tester);
      expect(find.text(path == '/tasks/today' ? '智能问候' : '今天的卡片'), findsNothing);
    });
  }

  testWidgets('早上没取到今天的任务：先不说，不说成「今天没有安排」；下次再打开照样问候', (tester) async {
    await open(tester);
    leave(tester);
    await newDay();
    server.broken.add('/tasks/today');
    await comeBack(tester);
    expect([find.text('智能问候').evaluate().length, find.text('今天的卡片').evaluate().length], [0, 1]);

    leave(tester);
    server
      ..broken.clear()
      ..tasks.add(makeTask(id: '7', title: '开会', periodStart: today, startTime: '09:00:00'));
    await comeBack(tester);
    expect(find.textContaining('• 开会（09:00）'), findsOneWidget);
  });

  testWidgets('回来时聊天页被任务详情盖着：先不出问候，回到聊天页再出', (tester) async {
    server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
    await open(tester);
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/task/7');
    await run(tester, 20);
    leave(tester);
    await newDay();
    await comeBack(tester);
    expect((await SharedPreferences.getInstance()).getBool('day_greeting_$today'), isNull);
    await tester.tap(find.byType(BackButton));
    await run(tester, 30);
    expect(find.textContaining('早上好'), findsOneWidget);
    expect(find.text('今天的卡片'), findsOneWidget);
  });

  testWidgets('Scenario 切回来时没网：原来的都在，什么都不提示；写了一半的字也在', (tester) async {
    await open(tester);
    await tester.enterText(find.byKey(const Key('chat-input')), '后天下午跟');
    leave(tester);
    server.offline = true;
    await comeBack(tester);
    await run(tester, 200);
    expect(find.text('早先的回复'), findsOneWidget);
    expect(find.text('后天下午跟'), findsOneWidget);
    expect([find.text(_noNetwork).evaluate().length, find.byType(SnackBar).evaluate().length], [0, 0]);
  });

  testWidgets('刚唤醒时网络还没通：过几秒再试，通了就是新的，问候也不会丢', (tester) async {
    await open(tester);
    leave(tester);
    await newDay();
    server
      ..offline = true
      ..says(1, '在电脑上说的');
    await comeBack(tester);
    expect(find.text('在电脑上说的'), findsNothing);
    server.offline = false;
    await run(tester, 80); // 4 秒
    expect(find.text('在电脑上说的'), findsOneWidget);
    expect(find.textContaining('早上好'), findsOneWidget);
  });

  testWidgets('刚唤醒时网络还没通：插件列表也等通了再取，新设的提醒才排得上', (tester) async {
    await open(tester, tab: '我的');
    leave(tester);
    server.offline = true;
    await comeBack(tester);
    expect(asked(), isNot(contains('GET /plugins')));
    server.offline = false;
    await run(tester, 80);
    expect(asked(), contains('GET /plugins'));
  });

  testWidgets('还在等网络的时候又切走一次：旧的那次作废，只由后一次取', (tester) async {
    await open(tester, tab: '我的');
    leave(tester);
    server.offline = true;
    await comeBack(tester);
    leave(tester);
    await comeBack(tester);
    server.offline = false;
    await run(tester, 200);
    expect(asked().where((r) => r == 'GET /tasks/upcoming'), hasLength(1));
  });

  testWidgets('确认是谁的时候退出了登录：什么都不再取，也不写系统日历', (tester) async {
    await open(tester, tab: '我的');
    leave(tester);
    final slow = Completer<void>();
    server.beforeFetch = (o) async => o.path == '/users/me' ? slow.future : null;
    await comeBack(tester);
    auth.sessionExpired();
    await run(tester);
    slow.complete();
    await run(tester, 100);
    expect(written, isEmpty);
    expect(asked().toSet().difference({'GET /users/me'}), isEmpty);
  });

  testWidgets('一直没网：试几次就停，不在后面一直连', (tester) async {
    await open(tester, tab: '我的');
    leave(tester);
    server.offline = true;
    await comeBack(tester);
    await run(tester, 400);
    final tries = asked().where((r) => r == 'GET /users/me').length;
    expect(tries, inInclusiveRange(2, 5));
    await tester.pump(const Duration(minutes: 5));
    expect(asked().where((r) => r == 'GET /users/me').length, tries);
  });

  testWidgets('只是拉下通知栏、弹了系统窗口：不算回来，聊天、日历、点数都不重取', (tester) async {
    await open(tester);
    send(tester, const [AppLifecycleState.inactive, AppLifecycleState.resumed]);
    await run(tester);
    expect(asked().toSet(), {'GET /plugins', 'GET /users/me'}); // 这两样原来就是这样
    expect(written, isEmpty);
  });

  testWidgets('没登录的：什么都不取', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    await open(tester);
    expect(find.byType(LoginPage), findsOneWidget);
    leave(tester);
    await comeBack(tester);
    expect(asked(), isEmpty);
  });

  testWidgets('在测试账户里：聊天照样是新的；不写系统日历、不取来排提醒', (tester) async {
    await const FlutterSecureStorage().write(key: 'test_mode', value: '1');
    server.isTest = true;
    await open(tester);
    leave(tester);
    server.says(1, '在电脑上说的');
    await comeBack(tester);
    expect(find.text('在电脑上说的'), findsOneWidget);
    expect(written, isEmpty);
    expect(asked(), isNot(contains('GET /tasks/upcoming')));
  });

  testWidgets('Scenario 别处加了点数：横幅消失，能直接输入', (tester) async {
    server.balance = 0;
    await open(tester);
    expect(find.text(_banner), findsOneWidget);
    leave(tester);
    server.balance = 100;
    await comeBack(tester);
    expect(find.text(_banner), findsNothing);
    expect(tester.widget<TextField>(find.byKey(const Key('chat-input'))).enabled, isTrue);
  });

  group('回复途中切走', () {
    testWidgets('回来时还在回：先不重取，回完了再取', (tester) async {
      await open(tester);
      await say(tester, '明天三点开会');
      server.requests.clear();
      leave(tester);
      await comeBack(tester);
      expect(asked(), isNot(contains('GET /chat/messages')));
      server..says(1, '明天三点开会')..says(2, '加好了');
      server.reply!
        ..add(Uint8List.fromList('data: {"type":"text","content":"OK"}\n\ndata: {"type":"done"}\n\n'.codeUnits))
        ..close(); // ignore: discarded_futures
      await run(tester);
      expect(find.text('加好了'), findsOneWidget);
    });

    testWidgets('连接在切走的时候断了，其实秘书已经回好：看到的是回复，不写没网', (tester) async {
      await open(tester);
      await say(tester, '明天三点开会');
      leave(tester);
      server
        ..says(1, '明天三点开会')
        ..says(2, '加好了')
        ..reply!.addError(const HttpExceptionLike())
        ..reply!.close(); // ignore: discarded_futures
      final chat = ProviderScope.containerOf(tester.element(find.byType(MySecretaryApp)));
      final reasons = <String?>[];
      final watch = chat.listen(chatProvider.select((s) => s.error), (_, error) => reasons.add(error));
      addTearDown(watch.close);
      await run(tester);
      written.clear();
      await comeBack(tester);
      expect(reasons, isEmpty); // 一下都没写过
      expect([find.text('加好了').evaluate().length, find.text('明天三点开会').evaluate().length], [1, 1]);
      expect(written, isNotEmpty); // 和回完了一样，系统日历跟上
    });

    testWidgets('以前拒绝过日历权限，切走时断的、其实回好了：回来也不弹', (tester) async {
      calendarPermission = 0;
      await open(tester);
      await say(tester, '明天三点开会');
      leave(tester);
      server
        ..says(1, '明天三点开会')
        ..says(2, '加好了')
        ..reply!.addError(const HttpExceptionLike())
        ..reply!.close(); // ignore: discarded_futures
      await run(tester);
      prompts = 0;
      await comeBack(tester);
      expect([find.text('加好了').evaluate().length, prompts], [1, 0]);
    });

    testWidgets('切走之前就写了没网，回来时秘书其实回好了：原因收起来', (tester) async {
      await open(tester);
      await say(tester, '明天三点开会');
      server.reply!
        ..addError(const HttpExceptionLike())
        ..close(); // ignore: discarded_futures
      await run(tester);
      expect(find.text(_noNetwork), findsOneWidget);
      leave(tester);
      server..says(1, '明天三点开会')..says(2, '加好了');
      await comeBack(tester);
      expect([find.text('加好了').evaluate().length, find.text(_noNetwork).evaluate().length], [1, 0]);
    });

    testWidgets('真的没有回好：原因还写着', (tester) async {
      await open(tester);
      await say(tester, '明天三点开会');
      leave(tester);
      await comeBack(tester);
      server.reply!
        ..addError(const HttpExceptionLike())
        ..close(); // ignore: discarded_futures
      await run(tester, 160); // 8 秒：先看几次服务端回好没有
      expect(find.text(_noNetwork), findsOneWidget);
    });
  });
}

/// 读到一半断了，系统抛的英文错误
class HttpExceptionLike implements Exception {
  const HttpExceptionLike();
  @override
  String toString() => 'Connection closed while receiving data';
}
