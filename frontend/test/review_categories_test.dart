import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/review/review_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/chat_fakes.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/review_fixtures.dart';

Map<String, dynamic> itemJson(
  String title, {
  int count = 1,
  int minutes = 60,
  String? major = 'health',
  String? sub,
  List<String>? taskIds,
  Map<String, dynamic>? goal,
  int? sameName,
  int? goalCount,
}) =>
    {
      'title': title,
      'count': count,
      'minutes': minutes,
      'major': major,
      'sub': sub,
      'taskIds': taskIds ?? ['t-$title'],
      'goal': goal,
      'goalCount': goalCount ?? (goal == null ? 0 : 1),
      'sameName': sameName ?? count,
    };

Map<String, dynamic> goalGroupJson() => {
      'goalId': '9',
      'title': '跑完 10 公里',
      'level': 2,
      'count': 10,
      'minutes': 240,
      'items': [
        itemJson('晨跑', count: 6, minutes: 180, sub: '跑步类', goal: {'goalId': '9', 'title': '跑完 10 公里', 'guessed': false}),
        itemJson('拉伸', count: 4, taskIds: ['5', '6'], goal: {'goalId': '9', 'title': '跑完 10 公里', 'guessed': true}),
      ],
    };

Map<String, dynamic> majorJson(String? major, int count, int minutes, List<Map<String, dynamic>> items) =>
    {'major': major, 'count': count, 'minutes': minutes, 'items': items};

/// 照原型举的例子
Map<String, dynamic> categoryJson({int pending = 1, int count = 18, int untimed = 0, int points = 1}) => {
      'period': '2026-12',
      'total': {'count': count, 'minutes': 1260, 'untimed': untimed},
      'pending': pending,
      'estimatedPoints': points,
      'goals': [goalGroupJson()],
      'others': [
        majorJson('growth', 5, 720, [itemJson('读设计模式', count: 5, minutes: 720, major: 'growth', sub: '技术类', taskIds: ['11', '12'])]),
        majorJson(null, 1, 45, [itemJson('买东西', minutes: 45, major: null)]),
      ],
      'categories': [
        majorJson('health', 10, 240, (goalGroupJson()['items'] as List).cast<Map<String, dynamic>>()),
        majorJson('growth', 5, 720, [itemJson('读设计模式', count: 5, minutes: 720, major: 'growth', sub: '技术类', taskIds: ['11', '12'])]),
        majorJson(null, 1, 45, [itemJson('买东西', minutes: 45, major: null)]),
      ],
      'majors': <String>[],
      'subs': {
        'growth': ['技术类'],
      },
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeChatNotifier chat;
  late FakeBillingApi billing;

  /// 归类那几个接口现在给什么
  late Map<String, dynamic> view;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    billing = FakeBillingApi();
    view = categoryJson();
  });

  Object serve(RequestOptions o) {
    if (o.path == '/review-advice') return {'advice': null};
    if (o.path.startsWith('/review-categories')) {
      return o.method == 'GET' || o.path.endsWith('/classify') ? view : {'success': true};
    }
    return reviewJson();
  }

  Future<FakeHttp> pump(
    WidgetTester tester, {
    FakeHttp? server,
    Object Function(RequestOptions)? answer,
    Locale locale = testZh,
    double textScale = 1,
    Size size = const Size(400, 3000),
  }) async {
    FlutterSecureStorage.setMockInitialValues({});
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final http = (server ?? FakeHttp())..bodyOf = answer ?? serve;
    ApiService().init(httpClientAdapter: http);
    chat = FakeChatNotifier();
    final router = GoRouter(
      initialLocation: '/review',
      routes: [
        GoRoute(path: '/review', builder: (_, __) => const ReviewPage()),
        GoRoute(path: '/billing', builder: (_, __) => Scaffold(appBar: AppBar(), body: const Text('充值页'))),
      ],
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        chatProvider.overrideWith((ref) => chat),
        authProvider.overrideWith((ref) => RecordingAuth()),
        billingApiProvider.overrideWithValue(billing),
        speechOutputProvider.overrideWithValue(FakeSpeech()),
      ],
      child: testMaterialAppRouter(
        theme: AppTheme.light,
        routerConfig: router,
        locale: locale,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)),
          child: child!,
        ),
      ),
    ));
    await tester.pumpAndSettle();
    return http;
  }

  /// 悄悄重取、接着发的请求，pumpAndSettle 等不到，多推几下
  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
    await tester.pumpAndSettle();
  }

  Future<void> tap(WidgetTester tester, Finder finder) async {
    await tester.ensureVisible(finder);
    await tester.pumpAndSettle();
    await tester.tap(finder);
    await settle(tester);
  }

  /// 归类那几个接口发过哪几次
  List<String> calls(FakeHttp http) => [
        for (final r in http.requests)
          if (r.path.startsWith('/review-categories')) '${r.method} ${r.path}',
      ];
  const get = 'GET /review-categories';
  const classify = 'POST /review-categories/classify';

  double fill(WidgetTester tester, String key) =>
      tester.widget<FractionallySizedBox>(find.descendant(of: find.byKey(ValueKey(key)), matching: find.byType(FractionallySizedBox))).widthFactor!;
  double top(WidgetTester tester, String text) => tester.getTopLeft(find.textContaining(text).first).dy;

  testWidgets('按目标看：合计、先目标后大类、默认收起，横条按最长的一组', (tester) async {
    view = categoryJson(untimed: 2, points: 3);
    final http = await pump(tester);

    expect(http.requests.singleWhere((r) => r.path == '/review-categories').queryParameters, {'period': '2026-12'});
    expect(find.text('时间花在哪'), findsOneWidget);
    expect(find.text('打勾 18 件 · 21 小时，按计划时长算'), findsOneWidget);
    expect(find.text('2 件没写时长，只计件数'), findsOneWidget);
    for (final text in ['10 件 · 4 小时', '5 件 · 12 小时', '1 件 · 45 分钟', '还没归类']) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.textContaining('跑完 10 公里  月目标'), findsOneWidget);
    expect(top(tester, '时间花在哪'), lessThan(top(tester, '什么时候最容易做完')));
    expect(top(tester, '时间花在哪'), greaterThan(top(tester, '这个月的目标')));
    expect(top(tester, '跑完 10 公里'), lessThan(top(tester, '学习成长')));
    expect(top(tester, '学习成长'), lessThan(top(tester, '还没归类')));
    expect((fill(tester, 'category-meter-goal-9'), fill(tester, 'category-meter-major-growth')), (240 / 720, 1.0));
    expect(find.text('晨跑'), findsNothing);
    expect(find.text('AI 归类（还有 1 件）'), findsOneWidget);
    expect(find.text('会把这些事和目标的标题发给 AI。这次大约扣 3 点；归过的不再扣，新定了目标才会重对一遍。'), findsOneWidget);

    await tap(tester, find.textContaining('跑完 10 公里  月目标'));
    expect(find.text('晨跑'), findsOneWidget);
    expect(find.text('6 件 · 3 小时 · 健康 · 跑步类'), findsOneWidget);
    expect((find.text('AI 猜的'), find.text('对'), find.text('不对')).$1, findsOneWidget);
    expect(find.text('对'), findsOneWidget);
    expect(find.text('不对'), findsOneWidget);
    expect(find.text('改分类'), findsNWidgets(2));

    await tap(tester, find.textContaining('跑完 10 公里  月目标'));
    expect(find.text('晨跑'), findsNothing);
  });

  testWidgets('按分类看：大类一行、事下面写小类；没归类的没有「改分类」', (tester) async {
    await pump(tester);
    await tap(tester, find.text('按分类'));

    expect(find.textContaining('跑完 10 公里  月目标'), findsNothing);
    expect(top(tester, '健康'), lessThan(top(tester, '学习成长')));
    expect(top(tester, '学习成长'), lessThan(top(tester, '还没归类')));
    await tap(tester, find.text('学习成长'));
    expect(find.text('5 件 · 12 小时 · 技术类'), findsOneWidget);
    await tap(tester, find.text('还没归类'));
    expect(find.text('买东西'), findsOneWidget);
    expect(find.text('改分类'), findsOneWidget);
    // 按分类看时，猜的目标得写出是哪一个，不然不知道在认可什么
    await tap(tester, find.text('健康'));
    expect(find.text('4 件 · 1 小时 · 跑完 10 公里'), findsOneWidget);
    expect(find.text('AI 猜的'), findsOneWidget);
  });

  testWidgets('有事算在几个目标里：按目标看多一句，按分类看写第一个加个数', (tester) async {
    view = categoryJson()
      ..['shared'] = 1
      ..['categories'] = [
        majorJson('health', 1, 60, [
          itemJson('晨跑', goal: {'goalId': '9', 'title': '跑完 10 公里', 'guessed': false}, goalCount: 2),
        ]),
      ];
    await pump(tester);
    const note = '有 1 件事同时算在几个目标里，所以各目标加起来会比总时间多';
    expect(find.text(note), findsOneWidget);

    await tap(tester, find.text('按分类'));
    expect(find.text(note), findsNothing);
    await tap(tester, find.text('健康'));
    expect(find.text('1 件 · 1 小时 · 跑完 10 公里 等 2 个'), findsOneWidget);
  });

  testWidgets('没有事算在几个目标里（旧服务端没有这两项）：不写那句', (tester) async {
    view = categoryJson();
    for (final item in (view['goals'] as List).first['items'] as List) {
      (item as Map).remove('goalCount');
    }
    await pump(tester);
    expect(find.textContaining('同时算在几个目标里'), findsNothing);
    expect(find.textContaining('跑完 10 公里  月目标'), findsOneWidget);
  });

  testWidgets('英文：一件和几件的说明句', (tester) async {
    view = categoryJson()..['shared'] = 1;
    await pump(tester, locale: testEn);
    expect(find.text('1 task counts toward more than one goal, so the goals add up to more than the total time'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());

    view = categoryJson()..['shared'] = 3;
    await pump(tester, locale: testEn);
    expect(find.text('3 tasks count toward more than one goal, so the goals add up to more than the total time'), findsOneWidget);
  });

  testWidgets('时长全是 0：横条按件数', (tester) async {
    view = categoryJson()
      ..['goals'] = <Object>[]
      ..['others'] = [
        majorJson('health', 4, 0, []),
        majorJson('work', 1, 0, []),
      ];
    await pump(tester);

    expect((fill(tester, 'category-meter-major-health'), fill(tester, 'category-meter-major-work')), (1.0, 0.25));
  });

  for (final (locale, total, row) in [(testZh, '打勾 2 件', '2 件'), (testEn, '2 checked off', '2 done')]) {
    testWidgets('时长是 0 的合计和组只写件数（${locale.languageCode}）', (tester) async {
      view = categoryJson(count: 2)
        ..['total'] = {'count': 2, 'minutes': 0, 'untimed': 0}
        ..['goals'] = <Object>[]
        ..['others'] = [majorJson('work', 2, 0, [])];
      await pump(tester, locale: locale);

      expect(find.text(total), findsOneWidget);
      expect(find.text(row), findsOneWidget);
    });
  }

  testWidgets('没有打勾的事、旧服务端没有接口、内容看不懂：整块不显示', (tester) async {
    view = categoryJson(count: 0);
    await pump(tester);
    expect(find.text('时间花在哪'), findsNothing);
    expect(find.text('64%'), findsOneWidget);
  });

  for (final (name, status, body) in <(String, int, Object)>[
    ('404', 404, {'message': 'Cannot GET /review-categories'}),
    ('内容看不懂', 200, {'success': true}),
  ]) {
    testWidgets('取归类$name：整块不显示', (tester) async {
      await pump(
        tester,
        server: FakeHttp()..statusOf = (o) => o.path == '/review-categories' ? status : 200,
        answer: (o) => o.path == '/review-categories' ? body : serve(o),
      );
      expect(find.text('时间花在哪'), findsNothing);
      expect(find.textContaining('Cannot'), findsNothing);
      expect(find.text('重试'), findsNothing);
      expect(find.text('什么时候最容易做完'), findsOneWidget);
    });
  }

  testWidgets('没取到：写服务端的原因，能重试', (tester) async {
    final server = FakeHttp()..statusOf = (o) => o.path == '/review-categories' ? 500 : 200;
    await pump(tester, server: server, answer: (o) => o.path == '/review-categories' ? {'message': '出了点问题'} : serve(o));
    expect(find.text('出了点问题'), findsOneWidget);

    server
      ..statusOf = ((_) => 200)
      ..bodyOf = serve;
    await tap(tester, find.text('重试'));
    expect(find.text('打勾 18 件 · 21 小时，按计划时长算'), findsOneWidget);
  });

  testWidgets('AI 归类：没归完接着请求，每批刷新这一块，归类中按钮灰掉；完了刷新余额', (tester) async {
    view = categoryJson(pending: 90);
    final gates = <Completer<void>>[];
    final server = FakeHttp()
      ..beforeFetch = (o) async {
        if (!o.path.endsWith('/classify')) return;
        final gate = Completer<void>();
        gates.add(gate);
        await gate.future;
      };
    final http = await pump(tester, server: server);
    Future<void> answer(int pending) async {
      view = categoryJson(pending: pending, count: 100 - pending);
      gates.last.complete();
      await settle(tester);
    }

    await tap(tester, find.text('AI 归类（还有 90 件）'));
    final button = find.widgetWithText(OutlinedButton, '归类中，还剩 90 件');
    expect(tester.widget<OutlinedButton>(button).onPressed, isNull);
    // 组多了按钮会被顶出屏幕：标题下面也写一遍进度，读屏只念按钮那一处
    final semantics = tester.ensureSemantics();
    final progress = find.text('归类中，还剩 90 件');
    expect(progress, findsNWidgets(2));
    expect(tester.getTopLeft(progress.first).dy, greaterThan(top(tester, '时间花在哪')));
    expect(tester.getTopLeft(progress.first).dy, lessThan(top(tester, '打勾 18 件')));
    expect(find.bySemanticsLabel(RegExp('归类中')), findsOneWidget);
    semantics.dispose();

    await answer(50);
    expect(find.text('归类中，还剩 50 件'), findsNWidgets(2));
    expect(find.textContaining('打勾 50 件'), findsOneWidget);
    await answer(10);
    await answer(0);

    expect(calls(http), [get, classify, classify, classify]);
    expect(http.requests.lastWhere((r) => r.path.endsWith('/classify')).data, {'period': '2026-12'});
    expect(find.textContaining('AI 归类'), findsNothing);
    expect(find.textContaining('归类中'), findsNothing);
    expect(billing.balanceCalls, 1);
  });

  testWidgets('剩下的件数没有变少：停下，按钮能再点', (tester) async {
    view = categoryJson(pending: 3);
    final http = await pump(tester);
    await tap(tester, find.text('AI 归类（还有 3 件）'));

    expect(calls(http), [get, classify]);
    expect(tester.widget<OutlinedButton>(find.widgetWithText(OutlinedButton, 'AI 归类（还有 3 件）')).onPressed, isNotNull);
  });

  testWidgets('归类途中换了周期：不再接着请求', (tester) async {
    view = categoryJson(pending: 90);
    final gate = Completer<void>();
    final server = FakeHttp()..beforeFetch = (o) => o.path.endsWith('/classify') ? gate.future : Future.value();
    final http = await pump(
      tester,
      server: server,
      answer: (o) => o.path == '/tasks/review' && o.queryParameters['period'] == '2026-11'
          ? (reviewJson()..addAll({'period': '2026-11', 'previous': null, 'next': '2026-12'}))
          : serve(o),
    );
    await tap(tester, find.text('AI 归类（还有 90 件）'));

    await tap(tester, find.byTooltip('上个月'));
    view = categoryJson(pending: 50);
    gate.complete();
    await settle(tester);

    expect(calls(http).where((c) => c == classify), hasLength(1));
    expect(billing.balanceCalls, 1, reason: '这一批可能扣过点了');
  });

  testWidgets('归类途中点已经选中的当前周期：不重画，接着归', (tester) async {
    view = categoryJson(pending: 90);
    final gates = <Completer<void>>[];
    final server = FakeHttp()
      ..beforeFetch = (o) async {
        if (!o.path.endsWith('/classify')) return;
        final gate = Completer<void>();
        gates.add(gate);
        await gate.future;
      };
    final http = await pump(tester, server: server);
    await tap(tester, find.text('AI 归类（还有 90 件）'));

    await tap(tester, find.text('月'));
    view = categoryJson(pending: 50);
    gates.last.complete();
    await settle(tester);
    view = categoryJson(pending: 0);
    gates.last.complete();
    await settle(tester);

    expect(http.requests.where((r) => r.path == '/tasks/review'), hasLength(1));
    expect(calls(http), [get, classify, classify]);
  });

  testWidgets('内容重取以后，上次没归成的原因收起', (tester) async {
    final server = FakeHttp()..statusOf = (o) => o.path.endsWith('/classify') ? 409 : 200;
    await pump(tester, server: server, answer: (o) => o.path.endsWith('/classify') ? {'message': '另一处正在归类'} : serve(o));
    await tap(tester, find.text('AI 归类（还有 1 件）'));
    expect(find.text('另一处正在归类'), findsOneWidget);

    chat.emit(const ChatState(completedReplies: 1));
    await settle(tester);
    expect(find.text('另一处正在归类'), findsNothing);
  });

  /// 归类按住不回，放行一次回一批
  (FakeHttp, List<Completer<void>>) gatedClassify() {
    final gates = <Completer<void>>[];
    final server = FakeHttp()
      ..beforeFetch = (o) async {
        if (!o.path.endsWith('/classify')) return;
        final gate = Completer<void>();
        gates.add(gate);
        await gate.future;
      };
    return (server, gates);
  }

  testWidgets('归类途中上面盖了别的页面：不再接着请求，回来能接着点', (tester) async {
    view = categoryJson(pending: 90);
    final (server, gates) = gatedClassify();
    final http = await pump(tester, server: server);
    await tap(tester, find.text('AI 归类（还有 90 件）'));

    unawaited(tester.element(find.byType(ReviewPage)).push('/billing'));
    await settle(tester);
    view = categoryJson(pending: 50);
    gates.last.complete();
    await settle(tester);

    expect(calls(http), [get, classify]);
    expect(billing.balanceCalls, 1);
    await tap(tester, find.byType(BackButton));
    expect(find.text('AI 归类（还有 50 件）'), findsOneWidget);
  });

  testWidgets('归类途中开着自己的改分类弹层：接着归', (tester) async {
    view = categoryJson(pending: 90);
    final (server, gates) = gatedClassify();
    final http = await pump(tester, server: server);
    await tap(tester, find.text('AI 归类（还有 90 件）'));
    await tap(tester, find.text('学习成长'));
    await tap(tester, find.text('改分类'));

    view = categoryJson(pending: 50);
    gates.last.complete();
    await settle(tester);
    view = categoryJson(pending: 0);
    gates.last.complete();
    await settle(tester);

    expect(calls(http), [get, classify, classify]);
    expect(find.byType(BottomSheet), findsOneWidget);
  });

  for (final (name, key, newMajor) in [('小类', 'category-sub', false), ('新大类的名字', 'category-major', true)]) {
    testWidgets('改分类弹层里填$name：键盘弹起时输入框在键盘上面', (tester) async {
      view = categoryJson()..['majors'] = ['带娃', '副业', '装修', '备考'];
      await pump(tester, size: const Size(360, 640));
      await tap(tester, find.text('学习成长'));
      await tap(tester, find.text('改分类'));
      if (newMajor) await tap(tester, find.widgetWithText(ChoiceChip, '新大类'));
      final field = find.byKey(Key(key));
      await tap(tester, field);
      tester.view.viewInsets = const FakeViewPadding(bottom: 300);
      await settle(tester);

      expect(tester.getRect(field).bottom, lessThanOrEqualTo(640 - 300));
      expect(tester.getRect(field).top, greaterThanOrEqualTo(0));
    });
  }

  testWidgets('改分类弹层：自定义大类多、键盘弹起时，取消和保存一直在键盘上面', (tester) async {
    view = categoryJson()..['majors'] = ['带娃', '副业', '装修', '备考', '养宠物', '考驾照', '学做饭', '搬家'];
    final http = await pump(tester, size: const Size(360, 640));
    await tap(tester, find.text('学习成长'));
    await tap(tester, find.text('改分类'));
    tester.view.viewInsets = const FakeViewPadding(bottom: 300);
    await settle(tester);

    for (final label in ['取消', '保存']) {
      final button = find.widgetWithText(TextButton, label).last;
      expect(tester.getRect(button).bottom, lessThanOrEqualTo(640 - 300), reason: label);
      expect(button.hitTestable(), findsOneWidget, reason: label);
    }
    await tester.tap(find.widgetWithText(TextButton, '保存').last);
    await settle(tester);
    expect(calls(http), [get, 'PUT /review-categories/label', get]);
  });

  testWidgets('点数不够：写服务端的原因，能去充值', (tester) async {
    final server = FakeHttp()..statusOf = (o) => o.path.endsWith('/classify') ? 402 : 200;
    final http = await pump(
      tester,
      server: server,
      answer: (o) => o.path.endsWith('/classify') ? {'code': 'INSUFFICIENT_CREDITS', 'message': '点数不足，充值后再归类'} : serve(o),
    );
    await tap(tester, find.text('AI 归类（还有 1 件）'));

    expect(find.text('点数不足，充值后再归类'), findsOneWidget);
    expect(calls(http), [get, classify]);
    await tap(tester, find.text('充值'));
    expect(find.text('充值页'), findsOneWidget);
    await tap(tester, find.byType(BackButton));
    expect(find.text('点数不足，充值后再归类'), findsNothing);
  });

  for (final (status, reason) in [(409, '另一处正在归类'), (502, '没归成，没扣点')]) {
    testWidgets('归类 $status：写服务端的原因，没有充值入口', (tester) async {
      final server = FakeHttp()..statusOf = (o) => o.path.endsWith('/classify') ? status : 200;
      await pump(tester, server: server, answer: (o) => o.path.endsWith('/classify') ? {'message': reason} : serve(o));
      await tap(tester, find.text('AI 归类（还有 1 件）'));

      expect(find.text(reason), findsOneWidget);
      expect(find.text('充值'), findsNothing);
      expect(find.text('打勾 18 件 · 21 小时，按计划时长算'), findsOneWidget);
    });
  }

  for (final (label, accept) in [('对', true), ('不对', false)]) {
    testWidgets('AI 猜的目标点「$label」：发给服务端，再重取', (tester) async {
      final http = await pump(tester);
      await tap(tester, find.textContaining('跑完 10 公里  月目标'));
      view = categoryJson(pending: 7);
      await tap(tester, find.text(label));

      final post = http.requests.singleWhere((r) => r.path == '/review-categories/goal');
      expect(post.method, 'POST');
      expect(post.data, {'taskIds': ['5', '6'], 'goalId': '9', 'accept': accept});
      expect(calls(http), [get, 'POST /review-categories/goal', get]);
      expect(find.text('AI 归类（还有 7 件）'), findsOneWidget);
    });
  }

  testWidgets('认可没成：说原因', (tester) async {
    final server = FakeHttp()..statusOf = (o) => o.path.endsWith('/goal') ? 400 : 200;
    await pump(tester, server: server, answer: (o) => o.path.endsWith('/goal') ? {'message': '目标不对'} : serve(o));
    await tap(tester, find.textContaining('跑完 10 公里  月目标'));
    await tap(tester, find.text('对'));

    expect(find.text('目标不对'), findsOneWidget);
  });

  testWidgets('改分类：底部弹层选大类、填小类，保存后重取', (tester) async {
    final http = await pump(tester);
    await tap(tester, find.text('学习成长'));
    await tap(tester, find.text('改分类'));

    for (final text in ['大类', '小类（可不填）', '同名的 5 件会一起改。', '工作', '学习成长', '健康', '心理', '家庭', '社交', '理财', '生活事务', '兴趣休闲', '其他', '新大类', '取消', '保存']) {
      expect(find.text(text), findsWidgets, reason: text);
    }
    final field = tester.widget<TextField>(find.byKey(const Key('category-sub')));
    expect((field.controller!.text, field.maxLength), ('技术类', 20));
    await tap(tester, find.widgetWithText(ChoiceChip, '工作'));
    await tester.enterText(find.byKey(const Key('category-sub')), '  ');
    await tap(tester, find.text('保存').last);

    final put = http.requests.singleWhere((r) => r.path == '/review-categories/label');
    expect(put.method, 'PUT');
    expect(put.data, {'taskId': '11', 'major': 'work', 'sub': null});
    expect(calls(http), [get, 'PUT /review-categories/label', get]);
    expect(find.byKey(const Key('category-sub')), findsNothing);
  });

  testWidgets('改分类：换了大类就清空小类，换回原来的再填回', (tester) async {
    final http = await pump(tester);
    await tap(tester, find.text('学习成长'));
    await tap(tester, find.text('改分类'));
    String sub() => tester.widget<TextField>(find.byKey(const Key('category-sub'))).controller!.text;

    for (final other in ['工作', '新大类']) {
      await tap(tester, find.widgetWithText(ChoiceChip, other));
      expect(sub(), '');
      await tap(tester, find.widgetWithText(ChoiceChip, '学习成长'));
      expect(sub(), '技术类');
    }
    await tap(tester, find.widgetWithText(ChoiceChip, '工作'));
    await tap(tester, find.text('保存').last);

    expect(http.requests.singleWhere((r) => r.path == '/review-categories/label').data, {'taskId': '11', 'major': 'work', 'sub': null});
  });

  testWidgets('只有这一件叫这个名字：说以后同名的也照这个归', (tester) async {
    view = categoryJson()
      ..['goals'] = <Object>[]
      ..['others'] = [majorJson('chores', 1, 30, [itemJson('买菜', minutes: 30, major: 'chores')])];
    await pump(tester);
    await tap(tester, find.text('生活事务'));
    await tap(tester, find.text('改分类'));

    expect(find.text('以后同名的事也照这个归。'), findsOneWidget);
    expect(find.textContaining('会一起改'), findsNothing);
  });

  testWidgets('改分类：写着是哪件事，小类能从所选大类已有的里点一个', (tester) async {
    final http = await pump(tester);
    await tap(tester, find.text('学习成长'));
    await tap(tester, find.text('改分类'));
    final sheet = find.byType(BottomSheet);
    expect(find.descendant(of: sheet, matching: find.text('读设计模式')), findsOneWidget);

    await tap(tester, find.widgetWithText(ChoiceChip, '工作'));
    expect(find.byType(ActionChip), findsNothing, reason: '工作下面还没有小类');
    await tap(tester, find.widgetWithText(ChoiceChip, '学习成长'));
    await tester.enterText(find.byKey(const Key('category-sub')), '');
    await tap(tester, find.widgetWithText(ActionChip, '技术类'));
    await tap(tester, find.text('保存').last);

    expect(http.requests.singleWhere((r) => r.path == '/review-categories/label').data, {'taskId': '11', 'major': 'growth', 'sub': '技术类'});
  });

  testWidgets('自定义大类：名字原样显示', (tester) async {
    view = categoryJson()
      ..['goals'] = <Object>[]
      ..['others'] = [majorJson('带娃', 2, 60, [itemJson('讲故事', count: 2, major: '带娃')])]
      ..['majors'] = ['带娃'];
    await pump(tester, locale: testEn);
    await tap(tester, find.text('带娃'));
    expect(find.text('2 · 1 h · 带娃'), findsOneWidget);
    await tap(tester, find.text('Change category'));

    expect(tester.widget<ChoiceChip>(find.widgetWithText(ChoiceChip, '带娃')).selected, isTrue);
  });

  testWidgets('改分类的大类：内置的按固定顺序，再是自定义的，最后「新大类」', (tester) async {
    view = categoryJson()..['majors'] = ['带娃', '副业'];
    await pump(tester);
    await tap(tester, find.text('学习成长'));
    await tap(tester, find.text('改分类'));

    expect(
      [for (final chip in tester.widgetList<ChoiceChip>(find.byType(ChoiceChip))) (chip.label as Text).data],
      ['工作', '学习成长', '健康', '心理', '家庭', '社交', '理财', '生活事务', '兴趣休闲', '其他', '带娃', '副业', '新大类'],
    );
    expect(find.byKey(const Key('category-major')), findsNothing);
  });

  testWidgets('新大类：起了名字才能保存，名字当大类发出去', (tester) async {
    final http = await pump(tester);
    await tap(tester, find.text('学习成长'));
    await tap(tester, find.text('改分类'));
    await tap(tester, find.widgetWithText(ChoiceChip, '新大类'));

    final field = tester.widget<TextField>(find.byKey(const Key('category-major')));
    expect((field.maxLength, field.decoration!.hintText), (20, '起个名字'));
    TextButton save() => tester.widget<TextButton>(find.widgetWithText(TextButton, '保存').last);
    expect(save().onPressed, isNull);
    await tester.enterText(find.byKey(const Key('category-major')), '  ');
    await tester.pump();
    expect(save().onPressed, isNull);

    await tester.enterText(find.byKey(const Key('category-major')), ' 带娃 ');
    await tester.pump();
    await tap(tester, find.widgetWithText(TextButton, '保存').last);
    expect(http.requests.singleWhere((r) => r.path == '/review-categories/label').data, {'taskId': '11', 'major': '带娃', 'sub': null});
  });

  testWidgets('改分类点取消：什么都不发', (tester) async {
    final http = await pump(tester);
    await tap(tester, find.text('学习成长'));
    await tap(tester, find.text('改分类'));
    await tap(tester, find.text('取消'));

    expect(calls(http), [get]);
  });

  testWidgets('复盘数据重取时，这一块也安静地重取', (tester) async {
    final http = await pump(tester);
    view = categoryJson(count: 19);
    chat.emit(const ChatState(completedReplies: 1));
    await settle(tester);

    expect(calls(http), [get, get]);
    expect(find.textContaining('打勾 19 件'), findsOneWidget);
  });

  testWidgets('归类请求超时 60 秒', (tester) async {
    final http = await pump(tester);
    await tap(tester, find.text('AI 归类（还有 1 件）'));

    expect(http.requests.singleWhere((r) => r.path.endsWith('/classify')).receiveTimeout, const Duration(seconds: 60));
  });

  testWidgets('英文界面没有汉字（标题、小类除外）', (tester) async {
    view = categoryJson(untimed: 1);
    await pump(tester, locale: testEn);
    expect(find.text('Where the time went'), findsOneWidget);
    expect(find.text('18 checked off · 21 h, by planned length'), findsOneWidget);
    expect(find.text('1 without a length, counted only'), findsOneWidget);
    expect(find.text('1 · 45 min'), findsOneWidget);
    expect(find.text('By goal'), findsOneWidget);
    expect(find.text('Sort with AI (1 left)'), findsOneWidget);
    expect(find.text('Sends these task and goal titles to the AI. This will cost about 1 point(s). Sorted ones aren\'t charged again, unless you\'ve set a new goal.'), findsOneWidget);
    await tap(tester, find.textContaining('跑完 10 公里  Month goal'));
    for (final text in ['AI guess', 'Yes', 'No', '6 · 3 h · Health · 跑步类']) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    await tap(tester, find.text('Change category').first);
    for (final text in ['Category', 'Subcategory (optional)', 'All 6 with this name will change.', 'Family', 'Wellbeing', 'Social', 'Money', 'Chores', 'Leisure', 'Other', 'Work', 'Learning', 'Health', 'New category', 'Save', 'Cancel']) {
      expect(find.text(text), findsWidgets, reason: text);
    }
    expectNoCjk(tester, allow: {'跑完 10 公里', '晨跑', '拉伸', '跑步', '读设计模式', '技术类', '买东西', '整理报销', '读完 12 本书', '写完季度总结', '整理家里的照片', '加班太多'});
  });

  for (final locale in [testZh, testEn]) {
    testWidgets('320 宽两倍字号，展开、弹层都不溢出（${locale.languageCode}）', (tester) async {
      final long = '很长的事情标题' * 10;
      final guessed = itemJson(long, count: 100, minutes: 6039, sub: '很长的小类名字' * 2, goal: {'goalId': '9', 'title': long, 'guessed': true});
      view = categoryJson(pending: 1234, untimed: 100)
        ..['goals'] = [goalGroupJson()..addAll({'title': long, 'count': 1000, 'minutes': 60039, 'items': [guessed]})]
        ..['majors'] = ['很长的大类名字啊' * 2, 'W' * 20];
      await pump(tester, locale: locale, textScale: 2, size: const Size(320, 640));
      expect(tester.takeException(), isNull);

      await tap(tester, find.textContaining(long).first);
      expect(tester.takeException(), isNull);
      await tap(tester, find.text(locale == testZh ? '改分类' : 'Change category'));
      expect(tester.takeException(), isNull);
      await tap(tester, find.widgetWithText(ChoiceChip, locale == testZh ? '新大类' : 'New category'));
      expect(tester.takeException(), isNull);
      // 键盘弹起时弹层也放得下
      tester.view.viewInsets = const FakeViewPadding(bottom: 300);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  }
}
