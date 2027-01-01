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

Map<String, dynamic> child(String id, String title, int level, String outcome, String period, [String periodEnd = '2027-01-01']) =>
    {'id': id, 'title': title, 'level': level, 'outcome': outcome, 'period': period, 'periodEnd': periodEnd};

Map<String, dynamic> treeGoal(String id, String title, int level,
        {String outcome = 'ongoing', String due = '2027-12-31', Map<String, String>? upper, List<Object> children = const [], List<Object> skipped = const []}) =>
    reviewGoalJson(id, title, outcome, level: level, due: due)..addAll({'upper': upper, 'children': children, 'skipped': skipped});

Map<String, dynamic> pageJson(String period, {List<Object> goals = const [], List<Object> standalone = const [], int? total, int achieved = 0, int? standaloneTotal, bool current = true, bool future = false, String? previous}) =>
    emptyReviewJson()
      ..addAll({
        'period': period,
        'previous': previous,
        'next': null,
        'current': current,
        'future': future,
        'goals': goals,
        'goalCounts': {'total': goals.length + standalone.length, 'achieved': achieved, 'unconfirmed': 0},
        'goalTree': {
          'level': 1,
          'goals': goals,
          'total': total ?? goals.length,
          'achieved': achieved,
          'unconfirmed': 0,
          'standalone': standalone,
          'standaloneTotal': standaloneTotal ?? standalone.length,
        },
      });

Map<String, dynamic> yearJson() => pageJson('2027', goals: [
      treeGoal('1', '身体变好', 1, children: [
        child('11', '减重 4 公斤', 5, 'ongoing', '2027-Q1'),
        child('12', '跑完半马', 5, 'achieved', '2027-Q2'),
      ], skipped: [
        child('21', '早睡一个月', 2, 'missed', '2027-03'),
        child('22', '戒糖', 2, 'unconfirmed', '2027-04'),
        child('31', '游泳 2 次', 3, 'ongoing', '2027W02', '2027-01-14'),
      ]),
    ], standalone: [
      treeGoal('2', '考下驾照', 5, due: '2027-03-31', upper: {'id': '9', 'title': '学会开车'}),
    ]);

Map<String, dynamic> quarterJson() => pageJson('2027-Q2', current: false, future: true, previous: '2027-Q1', goals: [
      for (var i = 0; i < 6; i++) treeGoal('4$i', '前面的目标 $i', 5, due: '2027-06-30'),
      treeGoal('12', '跑完半马', 5, due: '2027-06-30', upper: {'id': '1', 'title': '身体变好'}),
    ]);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => SharedPreferences.setMockInitialValues({}));

  Future<FakeHttp> pump(WidgetTester tester, Object Function(RequestOptions) serve,
      {Locale locale = testZh, double textScale = 1, Size size = const Size(400, 2400)}) async {
    FlutterSecureStorage.setMockInitialValues({});
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final http = FakeHttp()..bodyOf = (o) => o.path == '/review-advice' ? {'advice': null} : serve(o);
    ApiService().init(httpClientAdapter: http);
    final router = GoRouter(initialLocation: '/review', routes: [
      GoRoute(path: '/review', builder: (_, state) => ReviewPage.fromQuery(state.uri.queryParameters)),
      GoRoute(path: '/task/:id', builder: (_, state) => Scaffold(appBar: AppBar(), body: Text('详情 ${state.pathParameters['id']}'))),
    ]);
    addTearDown(router.dispose);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        chatProvider.overrideWith((ref) => FakeChatNotifier()),
        authProvider.overrideWith((ref) => RecordingAuth()),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
        speechOutputProvider.overrideWithValue(FakeSpeech()),
      ],
      child: testMaterialAppRouter(
        theme: AppTheme.light,
        routerConfig: router,
        locale: locale,
        builder: (context, c) => MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)), child: c!),
      ),
    ));
    await tester.pumpAndSettle();
    return http;
  }

  Object year(RequestOptions o) => o.queryParameters['period'] == '2027-Q2' ? quarterJson() : yearJson();
  Finder card(String id) => find.byKey(ValueKey('card-$id'));
  Finder inCard(String id, String text) => find.descendant(of: card(id), matching: find.text(text, findRichText: true));
  bool focused(WidgetTester tester, String id) {
    final shape = tester.widget<Card>(card(id)).shape;
    return shape is RoundedRectangleBorder && shape.side.color == AppColors.light.primary;
  }

  testWidgets('本级卡片带方框，单独的下一级另起一块；个数和列出来的对得上', (tester) async {
    await pump(tester, year);

    expect(find.text('这一年的目标 · 达成 0 / 1'), findsOneWidget);
    expect(find.text('包含这期间到期的更小目标，标一次到处都变'), findsNothing);
    for (final text in ['身体变好', '年目标 · 到 12月31日', '里面的季目标 · 达成 1 / 2', '第一季 减重 4 公斤', '第二季 跑完半马', '还有 2 个月目标', '还有 1 个周目标']) {
      expect(inCard('1', text), findsOneWidget, reason: text);
    }
    expect(inCard('1', '进行中 ›'), findsOneWidget);
    expect(inCard('1', '达成了 ›'), findsOneWidget);
    expect(find.text('3月 早睡一个月', findRichText: true), findsNothing);
    expect(find.text('单独的季目标'), findsOneWidget);
    expect(inCard('2', '算在「学会开车」里 ›'), findsOneWidget);
    expect(find.descendant(of: card('2'), matching: find.textContaining('里面的')), findsNothing);
  });

  testWidgets('展开跳级的目标：按级别分开，列法同方框里；周目标写到哪天', (tester) async {
    await pump(tester, year);

    await tester.tap(inCard('1', '还有 2 个月目标'));
    await tester.pumpAndSettle();
    expect(inCard('1', '3月 早睡一个月'), findsOneWidget);
    expect(inCard('1', '4月 戒糖'), findsOneWidget);
    expect(inCard('1', '没做到 ›'), findsOneWidget);
    expect(inCard('1', '还没确认 ›'), findsOneWidget);
    expect(inCard('1', '到1月14日 游泳 2 次'), findsNothing);

    await tester.tap(inCard('1', '还有 1 个周目标'));
    await tester.pumpAndSettle();
    expect(inCard('1', '到1月14日 游泳 2 次'), findsOneWidget);
  });

  testWidgets('只有跳级的：画方框但不写达成头', (tester) async {
    await pump(tester, (_) => pageJson('2027', goals: [
          treeGoal('1', '身体变好', 1, skipped: [child('21', '戒糖', 2, 'ongoing', '2027-04')]),
        ]));
    expect(inCard('1', '还有 1 个月目标'), findsOneWidget);
    expect(find.textContaining('里面的'), findsNothing);
  });

  testWidgets('超过 20 个：本级和单独各写还有几个', (tester) async {
    await pump(tester, (_) => pageJson('2027', goals: [treeGoal('1', '甲', 1)], total: 4, standalone: [treeGoal('2', '乙', 5)], standaloneTotal: 3));
    expect(find.text('还有 3 个没有列出来'), findsOneWidget);
    expect(find.text('还有 2 个没有列出来'), findsOneWidget);
  });

  testWidgets('点方框里的一行：跳到那一期并标出它；返回回到原来那一期', (tester) async {
    final http = await pump(tester, year, size: const Size(400, 640));
    await tester.ensureVisible(inCard('1', '第二季 跑完半马'));
    await tester.tap(inCard('1', '第二季 跑完半马'));
    await tester.pumpAndSettle();

    final asked = http.requests.lastWhere((r) => r.path == '/tasks/review');
    expect(asked.queryParameters, {'period': '2027-Q2', 'focus': '12'});
    expect(find.text('2027年第2季度'), findsOneWidget);
    expect((focused(tester, '12'), focused(tester, '40')), (true, false));
    expect(tester.getBottomLeft(card('12')).dy, lessThanOrEqualTo(640));
    expect(find.text('到今天为止'), findsNothing);
    expect(find.text('秘书的建议'), findsNothing);
    expect(find.byTooltip('上一季'), findsOneWidget);

    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    expect(find.text('2027年'), findsOneWidget);
    expect(card('1'), findsOneWidget);
    expect(http.requests.lastWhere((r) => r.path == '/tasks/review').queryParameters, {'period': '2027'});
  });

  testWidgets('跳过去以后翻回上一期：不再带 focus', (tester) async {
    final http = await pump(tester, year);
    await tester.tap(inCard('1', '第二季 跑完半马'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('上一季'));
    await tester.pumpAndSettle();
    expect(http.requests.lastWhere((r) => r.path == '/tasks/review').queryParameters, {'period': '2027-Q1'});
  });

  testWidgets('「算在…里」点进上级详情', (tester) async {
    await pump(tester, year);
    await tester.tap(find.text('算在「学会开车」里 ›'));
    await tester.pumpAndSettle();
    expect(find.text('详情 9'), findsOneWidget);
  });

  testWidgets('还没到的一期什么都没有：不写空状态和怎么定目标', (tester) async {
    await pump(tester, (_) => pageJson('2028', current: false, future: true, previous: '2027'));
    expect(find.textContaining('没有可以复盘的任务'), findsNothing);
    for (final text in ['还没有定目标', '年目标', '单独的', '到今天为止']) {
      expect(find.textContaining(text), findsNothing, reason: text);
    }
    expect(find.byTooltip('上一年'), findsOneWidget);
  });

  testWidgets('怎么定目标：本级和单独都没有、又是当前这一期才写', (tester) async {
    await pump(tester, (_) => pageJson('2027'));
    expect(find.textContaining('今年还没有定目标'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());

    await pump(tester, (_) => pageJson('2027', standalone: [treeGoal('2', '考下驾照', 5)]));
    expect(find.textContaining('今年还没有定目标'), findsNothing);
    expect(find.textContaining('这一年的目标'), findsNothing);
    expect(find.text('单独的季目标'), findsOneWidget);
  });

  testWidgets('英文', (tester) async {
    await pump(tester, year, locale: testEn);
    await tester.tap(find.text('2 more monthly goals'));
    await tester.pumpAndSettle();
    for (final text in ['Quarterly goals inside · 1 / 2 achieved', 'Q1 减重 4 公斤', 'Mar 早睡一个月', '1 more weekly goal', 'Part of “学会开车” ›']) {
      expect(find.text(text, findRichText: true), findsOneWidget, reason: text);
    }
    expect(find.text('Standalone quarterly goals'), findsOneWidget);
    expectNoCjk(tester, allow: {'身体变好', '减重', '半马', '早睡', '戒糖', '游泳', '驾照', '学会开车'});
  });

  for (final locale in [testZh, testEn]) {
    testWidgets('320 宽两倍字号，20 个长标题下级不溢出（${locale.languageCode}）', (tester) async {
      const long = '一个特别特别长的目标名字用来看看换行以后会不会超出屏幕边界而且还要再长一些再长一些';
      final many = [for (var i = 0; i < 20; i++) child('$i', '$long$i', 5, 'unconfirmed', '2028-Q1')];
      await pump(tester, (_) => pageJson('2027', goals: [
            treeGoal('1', long, 1, upper: {'id': '9', 'title': long}, children: many, skipped: [
              for (var i = 0; i < 20; i++) child('s$i', '$long$i', 3, 'unconfirmed', '2027W52'),
            ]),
          ]), locale: locale, textScale: 2, size: const Size(320, 640));
      expect(tester.takeException(), isNull);
      final expand = find.text(locale == testZh ? '展开' : 'Show');
      await tester.ensureVisible(expand);
      await tester.tap(expand);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  }
}
