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

  Map<String, dynamic> daily({List<Map<String, dynamic>> goals = const [], List<Map<String, dynamic>> options = const []}) => {
        ...taskToJson(makeTask(id: 't1', title: '周六爬山')),
        'ancestors': [],
        'goals': goals,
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
  const weekly = {'id': '11', 'title': '每周运动 3 次', 'level': 3};
  final goalRow = find.byKey(const Key('task-goal'));
  Finder inRow(String text) => find.descendant(of: goalRow, matching: find.text(text));
  final sheet = find.byType(BottomSheet);
  Finder box(String title) => find.widgetWithText(CheckboxListTile, title);
  bool? ticked(WidgetTester tester, String title) => tester.widget<CheckboxListTile>(box(title)).value;
  final saveButton = find.widgetWithText(FilledButton, '保存');

  Future<void> openSheet(WidgetTester tester) async {
    await tester.tap(goalRow);
    await tester.pumpAndSettle();
  }

  Future<void> tick(WidgetTester tester, String title) async {
    await tester.tap(box(title));
    await tester.pump();
  }

  Future<void> save(WidgetTester tester) async {
    await tester.tap(saveButton);
    await settle(tester);
  }

  testWidgets('日级任务：算在的目标逐行列出，拆出来的写明，标过结果的写结果', (tester) async {
    await pumpDetail(
      tester,
      (_) => daily(goals: [
        {...weekly, 'from': 'split'},
        {...weight, 'outcome': 'achieved', 'from': 'link'},
      ], options: [weekly, weight]),
    );
    expect(inRow('目标'), findsOneWidget);
    expect(inRow('改'), findsOneWidget);
    expect(inRow('每周运动 3 次 · 周目标 · 从它拆出来的'), findsOneWidget);
    expect(inRow('减重 2 公斤 · 月目标 · 达成了'), findsOneWidget);
  });

  testWidgets('点开单子勾几个，整行可点，保存只发 add 和 remove，存完重取', (tester) async {
    var goals = <Map<String, dynamic>>[{...weekly, 'from': 'split'}];
    final http = await pumpDetail(tester, (o) {
      if (o.method == 'PATCH') {
        goals = [{...run, 'from': 'link'}, {...weight, 'from': 'link'}];
        return {'success': true};
      }
      return daily(goals: goals, options: [run, weight, weekly]);
    });
    await openSheet(tester);
    expect(find.text('选目标（最多 10 个）'), findsOneWidget);
    expect(find.text('只列包含这一天的目标，别的目标跟秘书说。'), findsOneWidget);
    expect(ticked(tester, '每周运动 3 次'), isTrue);
    expect(ticked(tester, '跑完半马'), isFalse);
    expect(find.descendant(of: box('每周运动 3 次'), matching: find.text('周目标 · 从它拆出来的')), findsOneWidget);
    expect(find.descendant(of: box('跑完半马'), matching: find.text('季目标')), findsOneWidget);

    await tester.tapAt(tester.getRect(box('跑完半马')).centerRight - const Offset(8, 0));
    await tester.pump();
    await tick(tester, '减重 2 公斤');
    await tick(tester, '每周运动 3 次');
    await save(tester);
    expect(writes(http), ['/tasks/t1/goals {add: [10, 9], remove: [11]}']);
    expect(reads(http), 2);
    expect(sheet, findsNothing);
    expect(inRow('跑完半马 · 季目标'), findsOneWidget);
    expect(inRow('减重 2 公斤 · 月目标'), findsOneWidget);
    expect(inRow('每周运动 3 次 · 周目标 · 从它拆出来的'), findsNothing);
  });

  testWidgets('没改就保存、取消、点外面关掉：不发请求；再打开是现在的样子', (tester) async {
    final http = await pumpDetail(tester, (_) => daily(goals: [{...weight, 'from': 'link'}], options: [run, weight]));
    await openSheet(tester);
    await tick(tester, '跑完半马');
    await tick(tester, '跑完半马');
    await save(tester);
    expect(sheet, findsNothing);
    await openSheet(tester);
    await tick(tester, '跑完半马');
    await tester.tap(find.widgetWithText(OutlinedButton, '取消'));
    await tester.pumpAndSettle();
    await openSheet(tester);
    expect(ticked(tester, '跑完半马'), isFalse);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    expect(sheet, findsNothing);
    expect(writes(http), isEmpty);
  });

  testWidgets('照计划排的练习：排它的目标勾着、去不掉、写原因，别的能勾', (tester) async {
    final http = await pumpDetail(
      tester,
      (o) => o.method == 'PATCH'
          ? {'success': true}
          : daily(goals: [{...weekly, 'from': 'split', 'locked': true}], options: [weekly, weight]),
    );
    await openSheet(tester);
    expect(ticked(tester, '每周运动 3 次'), isTrue);
    expect(tester.widget<CheckboxListTile>(box('每周运动 3 次')).onChanged, isNull);
    expect(find.text('这是照计划排的练习，排它的目标不能去掉。'), findsOneWidget);
    await tick(tester, '每周运动 3 次');
    await tick(tester, '减重 2 公斤');
    await save(tester);
    expect(writes(http), ['/tasks/t1/goals {add: [9], remove: []}']);
  });

  testWidgets('超过 10 个且有新加的：写原因、存不了；去掉到 10 个就能存', (tester) async {
    final all = [for (var i = 1; i <= 12; i++) {'id': '$i', 'title': '目标$i号', 'level': 2}];
    await pumpDetail(tester, (_) => daily(goals: [for (final g in all.take(10)) {...g, 'from': 'link'}], options: all));
    await openSheet(tester);
    await tester.scrollUntilVisible(box('目标11号'), 100, scrollable: find.descendant(of: sheet, matching: find.byType(Scrollable)));
    await tick(tester, '目标11号');
    expect(find.text('最多 10 个，现在勾了 11 个。去掉几个再保存。'), findsOneWidget);
    expect(tester.widget<FilledButton>(saveButton).onPressed, isNull);
    await tick(tester, '目标11号');
    expect(find.textContaining('最多 10 个，现在'), findsNothing);
    expect(tester.widget<FilledButton>(saveButton).onPressed, isNotNull);
  });

  testWidgets('目标多时单子自己滚，取消和保存一直在底部', (tester) async {
    await pumpDetail(tester, (_) => daily(options: [for (var i = 0; i < 30; i++) {'id': '$i', 'title': '目标$i号', 'level': 2}]),
        size: const Size(360, 640));
    await openSheet(tester);
    final before = tester.getRect(saveButton);
    expect(before.bottom, inInclusiveRange(640 - 40, 640));
    expect(find.widgetWithText(OutlinedButton, '取消'), findsOneWidget);
    await tester.scrollUntilVisible(box('目标29号'), 200, scrollable: find.descendant(of: sheet, matching: find.byType(Scrollable)));
    expect(tester.getRect(saveButton), before);
  });

  testWidgets('没存上：单子不关、写原因，页面上还是原来的', (tester) async {
    final http = await pumpDetail(
      tester,
      (o) => o.method == 'PATCH' ? {'message': '最多 10 个目标'} : daily(options: [weight]),
      server: FakeHttp()..statusOf = (o) => o.method == 'PATCH' ? 400 : 200,
    );
    await openSheet(tester);
    await tick(tester, '减重 2 公斤');
    await save(tester);
    expect(find.descendant(of: sheet, matching: find.text('最多 10 个目标')), findsOneWidget);
    expect(ticked(tester, '减重 2 公斤'), isTrue);
    expect(reads(http), 2);
    await tester.tap(find.widgetWithText(OutlinedButton, '取消'));
    await tester.pumpAndSettle();
    expect(inRow('还没算在任何目标里'), findsOneWidget);
  });

  testWidgets('连点保存只发一次；还没回来时单子被关掉，失败原因写在页面上', (tester) async {
    final slow = Completer<void>();
    final server = FakeHttp()
      ..statusOf = ((o) => o.method == 'PATCH' ? 400 : 200)
      ..beforeFetch = (o) async {
        if (o.method == 'PATCH') await slow.future;
      };
    final http = await pumpDetail(tester, (o) => o.method == 'PATCH' ? {'message': '没存上'} : daily(options: [weight]), server: server);
    await openSheet(tester);
    await tick(tester, '减重 2 公斤');
    await tester.tap(saveButton);
    await tester.tap(saveButton);
    await tester.pump();
    await tester.tap(saveButton);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    expect(sheet, findsNothing);
    await openSheet(tester);
    expect(sheet, findsNothing, reason: '上一次还没回来，不能再开');
    slow.complete();
    await settle(tester);
    expect(writes(http), hasLength(1));
    expect(find.text('没存上'), findsOneWidget);
  });

  testWidgets('没有可选项写明，点不开；旧服务端没有这一项就不显示', (tester) async {
    await pumpDetail(tester, (_) => daily());
    expect(inRow('没有包含这一天的目标。要归到别的时间段的目标，直接跟秘书说。'), findsOneWidget);
    expect(inRow('改'), findsNothing);
    await openSheet(tester);
    expect(sheet, findsNothing);
    await tester.pumpWidget(const SizedBox());

    await pumpDetail(tester, (_) => {...taskToJson(makeTask(id: 't1')), 'ancestors': []});
    expect(goalRow, findsNothing);
  });

  group('目标算在哪个更大的目标里', () {
    const half = {'id': '20', 'title': '今年瘦下来', 'level': 1, 'outcome': 'achieved'};
    const quarter = {'id': '21', 'title': '这一季减 5 公斤', 'level': 5};
    final upperRow = find.byKey(const Key('task-upper'));
    Finder inUpper(String text) => find.descendant(of: upperRow, matching: find.text(text));
    Finder radio(String title) => find.widgetWithText(RadioListTile<String>, title);

    Map<String, dynamic> withUpper(Map<String, dynamic>? upper, [List<Map<String, dynamic>> options = const []]) =>
        {...goalDetail(), 'upperGoal': upper, 'upperOptions': options};

    Future<void> openUpper(WidgetTester tester) async {
      await tester.tap(inUpper('改'));
      await tester.pumpAndSettle();
    }

    testWidgets('写现在的上级、级别和结果，点标题进它的详情，回来重取', (tester) async {
      final http = await pumpDetail(tester, (_) => withUpper(half, [half]));
      expect(inUpper('算在哪个更大的目标里'), findsOneWidget);
      expect(inUpper('年目标 · 达成了'), findsOneWidget);
      await tester.tap(inUpper('今年瘦下来'));
      await tester.pumpAndSettle();
      expect(find.text('详情 20'), findsOneWidget);
      expect(sheet, findsNothing);
      await tester.tap(find.byType(BackButton));
      await settle(tester);
      expect(reads(http), 2);
    });

    testWidgets('单选换一个：只加新的，存完重取', (tester) async {
      Map<String, dynamic> upper = half;
      final http = await pumpDetail(tester, (o) {
        if (o.method == 'PATCH') {
          upper = quarter;
          return {'success': true};
        }
        return withUpper(upper, [half, quarter]);
      });
      await openUpper(tester);
      expect(find.text('选一个更大的目标'), findsOneWidget);
      expect(find.text('只列级别更大、日期包含它到期那天的目标'), findsOneWidget);
      expect(tester.getTopLeft(radio('不算在任何目标里')).dy, lessThan(tester.getTopLeft(radio('今年瘦下来')).dy));
      expect(find.descendant(of: radio('今年瘦下来'), matching: find.text('年目标 · 达成了')), findsOneWidget);
      expect(find.descendant(of: radio('这一季减 5 公斤'), matching: find.text('季目标')), findsOneWidget);
      await tester.tap(radio('这一季减 5 公斤'));
      await tester.pump();
      await save(tester);
      expect(writes(http), ['/tasks/t1/goals {add: [21], remove: []}']);
      expect(reads(http), 2);
      expect(sheet, findsNothing);
      expect(inUpper('这一季减 5 公斤'), findsOneWidget);
    });

    testWidgets('选「不算在任何目标里」：去掉原来的', (tester) async {
      Map<String, dynamic>? upper = half;
      final http = await pumpDetail(tester, (o) {
        if (o.method == 'PATCH') {
          upper = null;
          return {'success': true};
        }
        return withUpper(upper, [half]);
      });
      await openUpper(tester);
      await tester.tap(radio('不算在任何目标里'));
      await tester.pump();
      await save(tester);
      expect(writes(http), ['/tasks/t1/goals {add: [], remove: [20]}']);
      expect(inUpper('没有'), findsOneWidget);
    });

    testWidgets('没改就保存、取消：不发请求', (tester) async {
      final http = await pumpDetail(tester, (_) => withUpper(null, [quarter]));
      expect(inUpper('没有'), findsOneWidget);
      await openUpper(tester);
      await save(tester);
      expect(sheet, findsNothing);
      await openUpper(tester);
      await tester.tap(radio('这一季减 5 公斤'));
      await tester.tap(find.widgetWithText(OutlinedButton, '取消'));
      await tester.pumpAndSettle();
      expect(sheet, findsNothing);
      expect(writes(http), isEmpty);
    });

    testWidgets('没存上：单子不关、写原因，页面上还是原来的', (tester) async {
      await pumpDetail(
        tester,
        (o) => o.method == 'PATCH' ? {'message': '这个目标挂不上去'} : withUpper(null, [quarter]),
        server: FakeHttp()..statusOf = (o) => o.method == 'PATCH' ? 400 : 200,
      );
      await openUpper(tester);
      await tester.tap(radio('这一季减 5 公斤'));
      await tester.pump();
      await save(tester);
      expect(find.descendant(of: sheet, matching: find.text('这个目标挂不上去')), findsOneWidget);
      await tester.tap(find.widgetWithText(OutlinedButton, '取消'));
      await tester.pumpAndSettle();
      expect(inUpper('没有'), findsOneWidget);
    });

    testWidgets('没有可选项也没有上级写明、点不开；旧服务端没有这一项就不显示；日级任务没有这一行', (tester) async {
      await pumpDetail(tester, (_) => withUpper(null));
      expect(inUpper('没有可以选的更大目标'), findsOneWidget);
      expect(inUpper('改'), findsNothing);
      await tester.tap(upperRow);
      await tester.pumpAndSettle();
      expect(sheet, findsNothing);
      await tester.pumpWidget(const SizedBox());

      await pumpDetail(tester, (_) => goalDetail());
      expect(upperRow, findsNothing);
      await tester.pumpWidget(const SizedBox());

      await pumpDetail(tester, (_) => daily());
      expect(upperRow, findsNothing);
    });

    for (final locale in [testZh, testEn]) {
      testWidgets('320 宽两倍字号、可选项很多很长：不溢出，按钮一直在底部（${locale.languageCode}）', (tester) async {
        final options = [for (var i = 0; i < 30; i++) {'id': '$i', 'title': '$i 号${'很长的目标名' * 5}', 'level': 1, 'outcome': 'missed'}];
        await pumpDetail(tester, (_) => withUpper(options.first, options),
            locale: locale, textScale: 2, size: const Size(320, 640));
        expect(tester.takeException(), isNull);
        final edit = find.descendant(of: upperRow, matching: find.byIcon(Icons.chevron_right));
        await tester.ensureVisible(edit);
        await tester.pumpAndSettle();
        await tester.tap(edit);
        await tester.pumpAndSettle();
        expect(sheet, findsOneWidget);
        expect(tester.takeException(), isNull);
        final button = find.descendant(of: sheet, matching: find.byType(FilledButton));
        final before = tester.getRect(button);
        expect(before.bottom, lessThanOrEqualTo(640));
        await tester.drag(find.descendant(of: sheet, matching: find.byType(ListView)), const Offset(0, -600));
        await tester.pumpAndSettle();
        expect(tester.getRect(button), before);
        expect(tester.takeException(), isNull);
        if (locale == testEn) expectNoCjk(tester, allow: {'减重 2 公斤', for (final g in options) g['title'] as String});
      });
    }
  });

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

        await pumpDetail(tester, (_) => daily(goals: [{'id': '0', 'title': '很长的目标名' * 10, 'level': 2, 'from': 'split', 'locked': true}], options: [
              for (var i = 0; i < 30; i++) {'id': '$i', 'title': '很长的目标名' * 5, 'level': 2},
            ]), locale: locale, textScale: 2, size: const Size(320, 640), theme: theme);
        expect(tester.takeException(), isNull);
        // 两倍字号下这一块比一屏高，点右上角的「改」
        final edit = find.descendant(of: goalRow, matching: find.byIcon(Icons.chevron_right));
        await tester.ensureVisible(edit);
        await tester.pumpAndSettle();
        await tester.tap(edit);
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

    await pumpDetail(tester, (_) => daily(goals: [{...weight, 'from': 'split', 'locked': true}], options: [weight, run]), locale: testEn);
    expect(find.text('减重 2 公斤 · Month goal · Broken out of it'), findsOneWidget);
    await openSheet(tester);
    expectNoCjk(tester, allow: {'周六爬山', '减重 2 公斤', '跑完半马'});
  });
}
