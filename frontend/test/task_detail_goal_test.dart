import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/providers/app_return_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<FakeHttp> pumpDetail(
    WidgetTester tester,
    Object Function(RequestOptions) serve, {
    FakeHttp? server,
    Locale locale = testZh,
    double textScale = 1,
    Size size = const Size(400, 1200),
    ThemeData? theme,
  }) async {
    FlutterSecureStorage.setMockInitialValues({});
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = textScale;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    final http = (server ?? FakeHttp())..bodyOf = serve;
    ApiService().init(httpClientAdapter: http);
    final router = GoRouter(initialLocation: '/task/t1', routes: [
      GoRoute(path: '/task/:id', builder: (_, state) {
        final id = state.pathParameters['id']!;
        return id == 't1' ? TaskDetailPage(taskId: id) : Scaffold(appBar: AppBar(), body: Text('详情 $id'));
      }),
    ]);
    addTearDown(router.dispose);
    await tester.pumpWidget(ProviderScope(
      child: testMaterialAppRouter(theme: theme ?? AppTheme.light, routerConfig: router, locale: locale),
    ));
    await tester.pumpAndSettle();
    return http;
  }

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
    await tester.pumpAndSettle();
  }

  List<String> writes(FakeHttp http) => [for (final r in http.requests) if (r.method == 'PATCH') '${r.path} ${r.data}'];
  int reads(FakeHttp http) => http.requests.where((r) => r.method == 'GET' && r.path == '/tasks/t1').length;

  Map<String, dynamic> daily({Map<String, dynamic>? goal, List<Map<String, dynamic>> options = const []}) => {
        ...taskToJson(makeTask(id: 't1', title: '周六爬山')),
        'ancestors': [],
        'goal': goal,
        'goalOptions': options,
      };

  Map<String, dynamic> goalDetail({
    int level = 2,
    bool split = true,
    String outcome = 'ongoing',
    String? note,
    int practices = 0,
    int status = 1,
    Map<String, dynamic>? linked,
  }) =>
      {
        ...taskToJson(makeTask(id: 't1', level: level, title: '减重 2 公斤', startTime: null, endTime: null, status: status, outcomeNote: note)),
        'ancestors': [],
        'split': split,
        'outcome': outcome,
        'practices': practices,
        'linked': linked ?? {'total': 0, 'done': 0, 'tasks': <Object>[]},
      };

  const weight = {'id': '9', 'title': '减重 2 公斤', 'level': 2};
  const run = {'id': '10', 'title': '跑完半马', 'level': 5};
  final goalRow = find.byKey(const Key('task-goal'));

  testWidgets('日级任务：没归的写「不归」，点开底部弹层选一个就存，存完重取', (tester) async {
    Map<String, dynamic>? goal;
    final http = await pumpDetail(tester, (o) {
      if (o.method == 'PATCH') {
        goal = (o.data as Map)['goalId'] == null ? null : {...run, 'from': 'link'};
        return {'success': true};
      }
      return daily(goal: goal, options: [run, weight]);
    });
    expect(find.descendant(of: goalRow, matching: find.text('目标')), findsOneWidget);
    expect(find.descendant(of: goalRow, matching: find.text('不归')), findsOneWidget);

    await tester.tap(goalRow);
    await tester.pumpAndSettle();
    expect(find.text('跑完半马 · 季目标'), findsOneWidget);
    expect(find.text('减重 2 公斤 · 月目标'), findsOneWidget);
    await tester.tap(find.text('跑完半马 · 季目标'));
    await settle(tester);
    expect(writes(http), ['/tasks/t1/goal {goalId: 10}']);
    expect(reads(http), 2);
    expect(find.descendant(of: goalRow, matching: find.text('跑完半马')), findsOneWidget);

    await tester.tap(goalRow);
    await tester.pumpAndSettle();
    await tester.tap(find.text('不归'));
    await settle(tester);
    expect(writes(http).last, '/tasks/t1/goal {goalId: null}');
  });

  testWidgets('选的就是现在这个、关掉弹层：不发请求', (tester) async {
    final http = await pumpDetail(tester, (_) => daily(goal: {...weight, 'from': 'link'}, options: [weight]));
    await tester.tap(goalRow);
    await tester.pumpAndSettle();
    await tester.tap(find.text('减重 2 公斤 · 月目标'));
    await tester.pumpAndSettle();
    await tester.tap(goalRow);
    await tester.pumpAndSettle();
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    expect(writes(http), isEmpty);
  });

  testWidgets('选目标没存上：写原因，还是原来的', (tester) async {
    await pumpDetail(
      tester,
      (o) => o.method == 'PATCH' ? {'message': '这个目标归不了'} : daily(options: [weight]),
      server: FakeHttp()..statusOf = (o) => o.method == 'PATCH' ? 400 : 200,
    );
    await tester.tap(goalRow);
    await tester.pumpAndSettle();
    await tester.tap(find.text('减重 2 公斤 · 月目标'));
    await settle(tester);
    expect(find.text('这个目标归不了'), findsOneWidget);
    expect(find.descendant(of: goalRow, matching: find.text('不归')), findsOneWidget);
  });

  testWidgets('可以选时写只列哪些；标过结果的目标后面写结果，归着的那行也写', (tester) async {
    await pumpDetail(
      tester,
      (_) => daily(goal: {...weight, 'from': 'link', 'outcome': 'achieved'}, options: [
        {...weight, 'outcome': 'achieved'},
        {...run, 'outcome': 'missed'},
      ]),
    );
    expect(find.text('只列包含这一天的目标，别的目标跟秘书说。'), findsOneWidget);
    expect(find.descendant(of: goalRow, matching: find.text('减重 2 公斤 · 达成了')), findsOneWidget);
    await tester.tap(goalRow);
    await tester.pumpAndSettle();
    expect(find.text('减重 2 公斤 · 月目标 · 达成了'), findsOneWidget);
    expect(find.text('跑完半马 · 季目标 · 没做到'), findsOneWidget);
  });

  for (final (name, data, hint) in [
    ('没有对得上的目标', <String, dynamic>{}, '没有包含这一天的目标。要归到别的时间段的目标，直接跟秘书说。'),
    ('挂在别的任务下面', <String, dynamic>{'parentId': '5'}, '它挂在别的任务下面，不能单独归目标。要记到某个目标，跟秘书说另建一条。'),
  ]) {
    testWidgets('$name：写原因，没有箭头、点不开', (tester) async {
      await pumpDetail(tester, (_) => {...daily(), ...data});
      expect(find.text(hint), findsOneWidget);
      expect(find.descendant(of: goalRow, matching: find.byIcon(Icons.chevron_right)), findsNothing);
      await tester.tap(goalRow);
      await tester.pumpAndSettle();
      expect(find.byType(BottomSheet), findsNothing);
    });
  }

  testWidgets('目标页三选一：点当前的不发请求，标过的能改回进行中；过期的写还没确认', (tester) async {
    var status = 2;
    final http = await pumpDetail(tester, (o) {
      if (o.method == 'PATCH') {
        status = (o.data as Map)['status'] as int;
        return {'success': true};
      }
      return {...goalDetail(outcome: status == 2 ? 'achieved' : 'ongoing', status: status), 'periodEnd': '2999-12-31'};
    });
    await tester.tap(find.text('达成了'));
    await settle(tester);
    expect(writes(http), isEmpty);
    await tester.tap(find.widgetWithText(OutlinedButton, '进行中'));
    await settle(tester);
    expect(writes(http), ['/tasks/t1/outcome {status: 1}']);
    await tester.tap(find.widgetWithText(OutlinedButton, '进行中'));
    await settle(tester);
    expect(writes(http), hasLength(1));
    await tester.pumpWidget(const SizedBox());

    await pumpDetail(tester, (_) => {...goalDetail(outcome: 'achieved', status: 2), 'periodEnd': '2020-01-31'});
    expect(find.widgetWithText(OutlinedButton, '还没确认'), findsOneWidget);
    expect(find.widgetWithText(OutlinedButton, '进行中'), findsNothing);
  });

  testWidgets('拆出来的任务写从哪个目标拆的，没有箭头、点不开；旧服务端没有这一项就不显示', (tester) async {
    await pumpDetail(tester, (_) => daily(goal: {...weight, 'from': 'split'}));
    expect(find.text('它是从「减重 2 公斤」拆出来的，已经算在那个目标里。要记到别的目标，跟秘书说另建一条。'), findsOneWidget);
    expect(find.descendant(of: goalRow, matching: find.text('减重 2 公斤')), findsOneWidget);
    expect(find.descendant(of: goalRow, matching: find.byIcon(Icons.chevron_right)), findsNothing);
    await tester.tap(goalRow);
    await tester.pumpAndSettle();
    expect(find.byType(BottomSheet), findsNothing);
    await tester.pumpWidget(const SizedBox());

    await pumpDetail(tester, (_) => {...taskToJson(makeTask(id: 't1')), 'ancestors': []});
    expect(goalRow, findsNothing);
  });

  testWidgets('不拆任务的目标：写级别和「不拆任务」，有结果按钮；归到它的事为 0 不显示', (tester) async {
    await pumpDetail(tester, (_) => goalDetail(split: false));
    expect(find.text('月目标 · 不拆任务'), findsOneWidget);
    expect(find.text('达成了'), findsOneWidget);
    expect(find.text('没做到'), findsOneWidget);
    expect(find.textContaining('归到这个目标的事'), findsNothing);
    expect(goalRow, findsNothing);
  });

  testWidgets('归到目标的事：写件数和打勾数，打了勾的划掉并读得出，点一条进详情', (tester) async {
    final handle = tester.ensureSemantics();
    await pumpDetail(tester, (_) => goalDetail(level: 5, linked: {
          'total': 2,
          'done': 1,
          'tasks': [
            {'id': '7', 'title': '周六爬山', 'periodStart': '2026-12-31', 'status': 1},
            {'id': '8', 'title': '晨跑', 'periodStart': '2026-12-28', 'status': 2},
          ],
        }));
    expect(find.text('季目标'), findsOneWidget);
    expect(find.text('归到这个目标的事 2 件，打勾 1 件'), findsOneWidget);
    expect(find.text('12月28日'), findsOneWidget);
    expect(tester.widget<Text>(find.text('晨跑')).style!.decoration, TextDecoration.lineThrough);
    expect(find.bySemanticsLabel(RegExp('晨跑[\\s\\S]*已完成')), findsOneWidget);
    await tester.tap(find.text('周六爬山'));
    await tester.pumpAndSettle();
    expect(find.text('详情 7'), findsOneWidget);
    handle.dispose();
  });

  testWidgets('目标页记结果：发请求、重取详情；取消了的目标没有按钮', (tester) async {
    var outcome = 'ongoing';
    final http = await pumpDetail(tester, (o) {
      if (o.method == 'PATCH') {
        outcome = 'missed';
        return {'success': true};
      }
      return goalDetail(outcome: outcome, status: outcome == 'missed' ? 4 : 1);
    });
    await tester.tap(find.text('没做到'));
    await settle(tester);
    expect(writes(http), ['/tasks/t1/outcome {status: 4}']);
    expect(reads(http), 2);
    expect(find.byType(TextField), findsNWidgets(2), reason: '原因框和聊天框');
    await tester.pumpWidget(const SizedBox());

    await pumpDetail(tester, (_) => goalDetail(status: 3));
    expect(find.text('达成了'), findsNothing);
  });

  testWidgets('记结果前去取的详情晚到：不盖掉记完以后取到的', (tester) async {
    final slow = Completer<void>();
    var outcome = 'ongoing';
    var held = false;
    final server = FakeHttp();
    await pumpDetail(tester, (o) {
      if (o.method == 'PATCH') outcome = 'achieved';
      return goalDetail(outcome: o.extra['old'] == true ? 'ongoing' : outcome, status: o.extra['old'] != true && outcome == 'achieved' ? 2 : 1);
    }, server: server);
    server.beforeFetch = (o) async {
      if (o.method == 'GET' && !held) {
        held = true;
        o.extra['old'] = true;
        await slow.future;
      }
    };
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    ProviderScope.containerOf(tester.element(find.byType(TaskDetailPage))).read(appReturnsProvider.notifier).state++;
    await tester.pump();
    await tester.tap(find.text('达成了'));
    await settle(tester);
    slow.complete();
    await settle(tester);
    expect(find.textContaining('已完成'), findsOneWidget);
  });

  for (final (name, theme) in [('浅色', AppTheme.light), ('深色', AppTheme.dark)]) {
    for (final locale in [testZh, testEn]) {
      testWidgets('320 宽两倍字号不溢出（$name，${locale.languageCode}）', (tester) async {
        await pumpDetail(
          tester,
          (_) => goalDetail(split: false, outcome: 'missed', status: 4, note: '加班太多' * 50, linked: {
            'total': 30,
            'done': 12,
            'tasks': [{'id': '7', 'title': '很长的任务名' * 10, 'periodStart': '2026-12-31', 'status': 2}],
          }),
          locale: locale, textScale: 2, size: const Size(320, 640), theme: theme,
        );
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());

        await pumpDetail(tester, (_) => daily(goal: {'id': '9', 'title': '很长的目标名' * 10, 'level': 2, 'from': 'link'}, options: [
              for (var i = 0; i < 30; i++) {'id': '$i', 'title': '很长的目标名' * 5, 'level': 2},
            ]), locale: locale, textScale: 2, size: const Size(320, 640), theme: theme);
        expect(tester.takeException(), isNull);
        await tester.ensureVisible(goalRow);
        await tester.pumpAndSettle();
        await tester.tap(goalRow);
        await tester.pumpAndSettle();
        expect(find.byType(BottomSheet), findsOneWidget);
        expect(tester.takeException(), isNull);
      });
    }
  }

  testWidgets('英文：目标页和日级任务都没有汉字（标题除外）', (tester) async {
    await pumpDetail(tester, (_) => goalDetail(level: 5, split: false, linked: {
          'total': 1,
          'done': 0,
          'tasks': [{'id': '7', 'title': '周六爬山', 'periodStart': '2026-12-31', 'status': 1}],
        }), locale: testEn);
    expect(find.text('Quarter goal · Not split into tasks'), findsOneWidget);
    expect(find.text('1 task for this goal, 0 checked off'), findsOneWidget);
    expectNoCjk(tester, allow: {'减重 2 公斤', '周六爬山'});
    await tester.pumpWidget(const SizedBox());

    await pumpDetail(tester, (_) => daily(options: [weight]), locale: testEn);
    await tester.tap(goalRow);
    await tester.pumpAndSettle();
    expectNoCjk(tester, allow: {'周六爬山', '减重 2 公斤'});
  });
}
