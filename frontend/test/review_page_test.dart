import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/review/review_page.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/review_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<FakeHttp> pumpReview(
    WidgetTester tester,
    Object Function(RequestOptions) serve, {
    Locale locale = testZh,
    ThemeData? theme,
    double textScale = 1,
    Size size = const Size(400, 1400),
  }) async {
    FlutterSecureStorage.setMockInitialValues({});
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final http = FakeHttp()..bodyOf = serve;
    ApiService().init(httpClientAdapter: http);
    final router = GoRouter(
      initialLocation: '/review',
      routes: [
        GoRoute(path: '/review', builder: (_, __) => const ReviewPage()),
        GoRoute(path: '/task/:id', builder: (_, state) => Scaffold(appBar: AppBar(), body: Text('详情 ${state.pathParameters['id']}'))),
      ],
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(testMaterialAppRouter(
      theme: theme ?? AppTheme.light,
      routerConfig: router,
      locale: locale,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)),
        child: child!,
      ),
    ));
    await tester.pumpAndSettle();
    return http;
  }

  /// 不带月份或 12 月给有数据的那份，11 月给空的那份
  Object byMonth(RequestOptions o) => o.queryParameters['month'] == '2026-11' ? emptyReviewJson() : reviewJson();
  Object offline(RequestOptions o) => throw DioException.connectionError(requestOptions: o, reason: 'offline');
  final previous = find.byTooltip('上个月');
  final next = find.byTooltip('下个月');
  bool enabled(WidgetTester tester, Finder button) =>
      tester.widget<IconButton>(find.ancestor(of: button, matching: find.byType(IconButton))).onPressed != null;
  double fill(WidgetTester tester, String key) =>
      tester.widget<FractionallySizedBox>(find.descendant(of: find.byKey(ValueKey(key)), matching: find.byType(FractionallySizedBox))).widthFactor!;

  testWidgets('打开：显示当月的总数、各时段和延期最多的任务', (tester) async {
    final http = await pumpReview(tester, byMonth);

    expect(http.requests.single.queryParameters, isEmpty);
    for (final text in ['2026年12月', '到今天为止', '64%', '安排 42 件，打勾 27 件', '早上  12 点前', '9 / 11 件', '81%', '没定时间', '3 / 3 件', '100%']) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.text('今天还没打勾的先不算。做了但忘了打勾的，去日历补上，这里会跟着变。'), findsOneWidget);
    expect(find.text('原定 12月25日 · 延期 2 次'), findsOneWidget);
    expect(find.text('原定 12月25日 · 延期 1 次 · 已打勾'), findsOneWidget);
    expect((fill(tester, 'meter-total'), fill(tester, 'meter-morning'), fill(tester, 'meter-evening')), (0.64, 0.81, 0.4));
  });

  testWidgets('翻月：没有可翻的那一边不可点；以前的月份不写「到今天为止」', (tester) async {
    final http = await pumpReview(tester, (o) => o.queryParameters['month'] == '2026-11'
        ? (reviewJson()..addAll({'month': '2026-11', 'previousMonth': null, 'nextMonth': '2026-12'}))
        : reviewJson());
    expect((enabled(tester, previous), enabled(tester, next)), (true, false));

    await tester.tap(previous);
    await tester.pumpAndSettle();

    expect(http.requests.last.queryParameters, {'month': '2026-11'});
    expect(find.text('2026年11月'), findsOneWidget);
    expect((enabled(tester, previous), enabled(tester, next)), (false, true));
    expect(find.text('到今天为止'), findsNothing);
    expect(find.text('做了但忘了打勾的，去日历补上，这里会跟着变。'), findsOneWidget);
  });

  testWidgets('从任务详情返回后马上翻月：晚到的旧月份不会盖掉新翻到的', (tester) async {
    final slow = Completer<void>();
    final http = await pumpReview(tester, byMonth);
    await tester.tap(find.text('跑步'));
    await tester.pumpAndSettle();
    http.beforeFetch = (o) => o.queryParameters['month'] == '2026-12' ? slow.future : Future.value();
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    await tester.tap(previous);
    await tester.pumpAndSettle();
    slow.complete();
    await tester.pumpAndSettle();

    expect(http.requests.last.queryParameters, {'month': '2026-12'}, reason: '12 月的那次最后才回来');
    expect(find.text('2026年11月'), findsOneWidget);
  });

  testWidgets('点开延期的任务再返回：重新取当前这个月', (tester) async {
    var done = 27;
    final http = await pumpReview(tester, (_) => reviewJson()..['done'] = done);

    await tester.tap(find.text('跑步'));
    await tester.pumpAndSettle();
    expect(find.text('详情 7'), findsOneWidget);
    done = 28;
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();

    expect(http.requests.last.queryParameters, {'month': '2026-12'});
    expect(find.text('安排 42 件，打勾 28 件'), findsOneWidget);
  });

  testWidgets('返回后没取到新数据：留着原来的数字，不变成整页失败', (tester) async {
    final http = await pumpReview(tester, byMonth);
    await tester.tap(find.text('跑步'));
    await tester.pumpAndSettle();
    http.bodyOf = offline;
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();

    expect(find.text('安排 42 件，打勾 27 件'), findsOneWidget);
    expect(find.text('重试'), findsNothing);
  });

  testWidgets('没有延期过的任务：整块不显示', (tester) async {
    await pumpReview(tester, (_) => reviewJson()..['postponed'] = <Object>[]);

    expect(find.text('延期最多的'), findsNothing);
    expect(find.text('什么时候最容易做完'), findsOneWidget);
  });

  testWidgets('没有可以复盘的任务：显示空状态，还能翻月', (tester) async {
    await pumpReview(tester, byMonth);
    await tester.tap(previous);
    await tester.pumpAndSettle();

    expect(find.text('这个月没有可以复盘的任务'), findsOneWidget);
    expect(find.text('什么时候最容易做完'), findsNothing);

    await tester.tap(next);
    await tester.pumpAndSettle();
    expect(find.text('64%'), findsOneWidget);
  });

  testWidgets('加载失败：显示原因和「重试」，不说没有任务；重试取的是同一个月', (tester) async {
    final http = await pumpReview(tester, byMonth);
    http.bodyOf = offline;
    await tester.tap(previous);
    await tester.pumpAndSettle();

    expect(find.text('网络连接失败，请检查网络后重试'), findsOneWidget);
    expect(find.text('这个月没有可以复盘的任务'), findsNothing);

    http.bodyOf = byMonth;
    await tester.tap(find.text('重试'));
    await tester.pumpAndSettle();
    expect(http.requests.last.queryParameters, {'month': '2026-11'});
    expect(find.text('2026年11月'), findsOneWidget);
  });

  testWidgets('服务端给的格式不对：按加载失败处理', (tester) async {
    await pumpReview(tester, (_) => {'month': '2026-12'});

    expect(find.text('重试'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('列表铺到屏幕最底下，滚到底时最后一行不被手势条挡住', (tester) async {
    tester.view.padding = const FakeViewPadding(bottom: 34);
    await pumpReview(tester, byMonth, size: const Size(400, 640));
    expect(tester.getBottomLeft(find.byType(ListView)).dy, 640);

    await tester.drag(find.byType(ListView), const Offset(0, -3000));
    await tester.pumpAndSettle();
    expect(tester.getBottomLeft(find.byType(ListTile).last).dy, lessThanOrEqualTo(640 - 34));
  });

  testWidgets('读屏：每个时段整体念出名字、安排数、打勾数和百分比', (tester) async {
    final handle = tester.ensureSemantics();
    await pumpReview(tester, byMonth);

    expect(find.bySemanticsLabel('早上（12 点前），安排 11 件，打勾 9 件，81%'), findsOneWidget);
    expect(find.bySemanticsLabel('没定时间，安排 3 件，打勾 3 件，100%'), findsOneWidget);
    handle.dispose();
  });

  testWidgets('英文界面没有汉字（任务标题除外）', (tester) async {
    await pumpReview(tester, byMonth, locale: testEn);
    expectNoCjk(tester, allow: {'跑步', '整理报销'});
    expect(find.text('December 2026'), findsOneWidget);
    expect(find.text('42 planned, 27 checked off'), findsOneWidget);
    expect(find.text('Set for Dec 25 · postponed 2 times'), findsOneWidget);
    expect(find.text('Set for Dec 25 · postponed 1 time · checked off'), findsOneWidget);

    await tester.tap(find.byTooltip('Previous month'));
    await tester.pumpAndSettle();
    expectNoCjk(tester);
  });

  for (final (name, theme) in [('浅色', AppTheme.light), ('深色', AppTheme.dark)]) {
    for (final locale in [testZh, testEn]) {
      testWidgets('窄屏加大字号不溢出（$name，${locale.languageCode}）', (tester) async {
        await pumpReview(tester, byMonth, theme: theme, locale: locale, textScale: 2, size: const Size(320, 640));
        expect(tester.takeException(), isNull);
        await tester.drag(find.byType(Scrollable).first, const Offset(0, -3000));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      });
    }
  }
}
