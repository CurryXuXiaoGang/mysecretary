import 'dart:async';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/pages/chat/widgets/chat_composer.dart';
import 'package:mysecretary/pages/chat/widgets/inline_chat.dart';
import 'package:mysecretary/pages/review/review_page.dart';
import 'package:mysecretary/providers/app_return_provider.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/analytics/usage_events.dart';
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
import 'support/usage_probe.dart';

/// 说的话按真的流回，别的照旧
class _ChattyHttp extends FakeHttp {
  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    if (options.method != 'POST' || options.path != '/chat/messages') return super.fetch(options, requestStream, cancelFuture);
    requests.add(options);
    return ResponseBody.fromString(
      'data: {"type":"text","content":"记下了，这个没做到。"}\n\ndata: {"type":"done"}\n\n',
      200,
      headers: {Headers.contentTypeHeader: ['text/event-stream']},
    );
  }
}

/// 建议那个接口照约定来：存着比 seen 更晚写的，说明用户还没看到，直接给那一份；没有才写。写一次就扣一次点
class _AdviceServer {
  _AdviceServer([this.saved]);

  Map<String, dynamic>? saved;
  int written = 0;
  final posts = <Map<String, dynamic>>[]; // 每次要求写时带的正文

  Object answer(RequestOptions o) {
    if (o.method == 'POST') {
      final body = (o.data as Map).cast<String, dynamic>();
      posts.add(body);
      final seen = body['seen'] as String?;
      final unseen = saved != null && (seen == null || (saved!['writtenAt'] as String).compareTo(seen) > 0);
      if (!unseen) saved = adviceJson(text: '新写的第 ${++written} 份', writtenAt: '2026-12-27T04:0$written:00.123Z');
    }
    return {'advice': saved};
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeChatNotifier chat;
  late FakeBillingApi billing;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    billing = FakeBillingApi();
  });

  /// [server] 要按住某个请求、改状态码时，自己带一个进来
  Future<FakeHttp> pumpReview(
    WidgetTester tester,
    Object Function(RequestOptions) serve, {
    FakeHttp? server,
    ChatNotifier? realChat,
    Locale locale = testZh,
    ThemeData? theme,
    double textScale = 1,
    Size size = const Size(400, 2000),
  }) async {
    FlutterSecureStorage.setMockInitialValues({});
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final http = (server ?? FakeHttp())..bodyOf = serve;
    ApiService().init(httpClientAdapter: http);
    chat = FakeChatNotifier();
    final router = GoRouter(
      initialLocation: '/review',
      routes: [
        GoRoute(path: '/review', builder: (_, __) => const ReviewPage()),
        GoRoute(path: '/task/:id', builder: (_, state) => Scaffold(appBar: AppBar(), body: Text('详情 ${state.pathParameters['id']}'))),
        GoRoute(path: '/billing', builder: (_, __) => Scaffold(appBar: AppBar(), body: const Text('充值页'))),
      ],
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        chatProvider.overrideWith((ref) => realChat ?? chat),
        authProvider.overrideWith((ref) => RecordingAuth()),
        billingApiProvider.overrideWithValue(billing),
        speechOutputProvider.overrideWithValue(FakeSpeech()),
      ],
      child: testMaterialAppRouter(
        theme: theme ?? AppTheme.light,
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

  /// 不带月份或 12 月给有数据的那份，11 月给空的那份；建议都还没写过
  Object byMonth(RequestOptions o) => switch ((o.path, o.queryParameters['month'])) {
        ('/review-advice', _) => {'advice': null},
        (_, '2026-11') => emptyReviewJson(),
        _ => reviewJson(),
      };
  Object offline(RequestOptions o) => throw DioException.connectionError(requestOptions: o, reason: 'offline');
  /// 建议那个接口照 [advice] 给，别的照 [review] 给
  Object Function(RequestOptions) withAdvice(Object Function(RequestOptions o) advice, {Object Function(RequestOptions o)? review}) =>
      (o) => o.path == '/review-advice' ? advice(o) : (review ?? byMonth)(o);
  /// 复盘照 [review] 给，建议还没写过
  Object Function(RequestOptions) noAdvice(Map<String, dynamic> Function() review) => withAdvice((_) => {'advice': null}, review: (_) => review());
  /// 有任务、有目标的 11 月
  Map<String, dynamic> november() => reviewJson()..addAll({'month': '2026-11', 'previousMonth': null, 'nextMonth': '2026-12'});

  /// 取复盘、建议各发过哪几次
  List<Object?> reviewCalls(FakeHttp http) => [for (final r in http.requests) if (r.path == '/tasks/review') r.queryParameters['month']];
  List<String> adviceCalls(FakeHttp http) => [
        for (final r in http.requests)
          if (r.path == '/review-advice') '${r.method} ${r.method == 'POST' ? (r.data as Map)['month'] : r.queryParameters['month']}',
      ];

  /// 重取是悄悄的，不转圈：pumpAndSettle 看到没有新的一帧就停，接着发的请求还没回来，所以多推几下
  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
    await tester.pumpAndSettle();
  }

  /// 秘书回复完了一次
  Future<void> replyEnds(WidgetTester tester) async {
    chat.emit(ChatState(completedReplies: chat.state.completedReplies + 1));
    await settle(tester);
  }

  /// 从别的应用切回来
  Future<void> comeBack(WidgetTester tester) async {
    ProviderScope.containerOf(tester.element(find.byType(ReviewPage))).read(appReturnsProvider.notifier).state++;
    await settle(tester);
  }

  const noNetwork = '网络连接失败，请检查网络后重试';
  const costNote = '写一次通常扣 1 点，写好就存下来，再打开不扣点。';
  const goalsHint = '这个月还没有定目标。在下面跟秘书说一个，比如「月底前读完 2 本书」，到期了在这里看达成没有。';
  final input = find.byKey(const Key('chat-input'));
  final send = find.byKey(const Key('chat-send'));
  final previous = find.byTooltip('上个月');
  final next = find.byTooltip('下个月');
  bool enabled(WidgetTester tester, Finder button) =>
      tester.widget<IconButton>(find.ancestor(of: button, matching: find.byType(IconButton))).onPressed != null;
  double fill(WidgetTester tester, String key) =>
      tester.widget<FractionallySizedBox>(find.descendant(of: find.byKey(ValueKey(key)), matching: find.byType(FractionallySizedBox))).widthFactor!;

  testWidgets('打开：显示当月的总数、各时段和延期最多的任务', (tester) async {
    final http = await pumpReview(tester, byMonth);

    expect(http.requests.where((r) => r.path == '/tasks/review').single.queryParameters, isEmpty);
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

  testWidgets('底下是聊天框，避开手势条；滚到底时最后一行在聊天框上面，不多留手势条那一段', (tester) async {
    tester.view.padding = const FakeViewPadding(bottom: 34);
    await pumpReview(tester, byMonth, size: const Size(400, 640));
    expect(tester.getBottomLeft(input).dy, lessThanOrEqualTo(640 - 34));

    await tester.drag(find.byType(Scrollable).first, const Offset(0, -3000));
    await tester.pumpAndSettle();
    final bottom = tester.getBottomLeft(find.text(costNote)).dy;
    expect(tester.getTopLeft(find.byType(InlineChat)).dy - bottom, 16 + 32, reason: '卡片的内边距加列表底下留的 32');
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
    expectNoCjk(tester, allow: {'跑步', '整理报销', '读完 12 本书', '写完季度总结', '整理家里的照片', '加班太多'});
    expect(find.text('December 2026'), findsOneWidget);
    expect(find.text('42 planned, 27 checked off'), findsOneWidget);
    expect(find.text('Set for Dec 25 · postponed 2 times'), findsOneWidget);
    expect(find.text('Set for Dec 25 · postponed 1 time · checked off'), findsOneWidget);
    for (final text in [
      'Goals this month · 1 of 4 achieved',
      'Year goal · due Dec 31',
      'Month goal · due Dec 20 · 加班太多',
      '1 goal needs your answer: tell your secretary below whether you made it.',
      'Advice from your secretary',
      'Write some advice',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(tester.widget<TextField>(input).decoration!.hintText, 'Tell your secretary about this month…');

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

  group('目标', () {
    Finder rowOf(String title) => find.widgetWithText(InkWell, title);
    Finder inRow(String title, String text) => find.descendant(of: rowOf(title), matching: find.text(text));

    testWidgets('Scenario 四种结果：各写各的标签，没做到的写原因，标题写达成几个、共几个', (tester) async {
      await pumpReview(tester, byMonth);

      expect(find.text('这个月的目标 · 达成 1 / 4'), findsOneWidget);
      var above = tester.getBottomLeft(find.text('安排 42 件，打勾 27 件')).dy;
      for (final (title, line, outcome, color) in [
        ('读完 12 本书', '年目标 · 到 12月31日', '进行中', AppColors.light.subtle),
        ('写完季度总结', '月目标 · 到 12月20日', '达成了', AppColors.light.successSoft),
        ('每周跑步 2 次', '月目标 · 到 12月20日 · 加班太多', '没做到', AppColors.light.subtle),
        ('整理家里的照片', '月目标 · 到 12月25日', '还没确认', AppColors.light.warningSoft),
      ]) {
        expect(inRow(title, line), findsOneWidget, reason: title);
        final tag = tester.widget<Container>(find.ancestor(of: inRow(title, outcome), matching: find.byType(Container)).first);
        expect((tag.decoration! as BoxDecoration).color, color, reason: title);
        final top = tester.getTopLeft(rowOf(title)).dy;
        expect(top, greaterThan(above), reason: '在总数下面，照服务端给的顺序');
        above = top;
      }
      expect(find.text('有 1 个还没确认。达成了还是没做到，在下面跟秘书说一声就记下。'), findsOneWidget);
      expect(find.textContaining('没有列出来'), findsNothing);
      expect(tester.getTopLeft(find.text('什么时候最容易做完')).dy, greaterThan(above));
    });

    testWidgets('Scenario 目标超过 20 个：达成几个、共几个照服务端数的写，末尾写还有几个没列出', (tester) async {
      await pumpReview(
        tester,
        noAdvice(() => reviewJson()
          ..['goals'] = [for (var i = 1; i <= 20; i++) reviewGoalJson('$i', '目标 $i', i <= 7 ? 'achieved' : 'unconfirmed')]
          ..['goalCounts'] = {'total': 25, 'achieved': 9, 'unconfirmed': 16}),
        size: const Size(400, 4000),
      );

      expect(find.text('这个月的目标 · 达成 9 / 25'), findsOneWidget);
      expect(find.text('目标 20'), findsOneWidget);
      final more = tester.getTopLeft(find.text('还有 5 个没有列出来'));
      expect(more.dy, greaterThan(tester.getBottomLeft(rowOf('目标 20')).dy - 1));
      expect(tester.getTopLeft(find.textContaining('有 16 个还没确认。')).dy, greaterThan(more.dy));
      expect(more.dx, tester.getTopLeft(find.text('目标 20')).dx, reason: '靠左，和标题对齐');
    });

    testWidgets('都有结果了：不写「还没确认」那一句；周目标写周目标', (tester) async {
      await pumpReview(tester, noAdvice(() => reviewJson()
        ..['goals'] = [reviewGoalJson('1', '背 50 个单词', 'achieved', level: 3, due: '2026-12-20')]
        ..['goalCounts'] = {'total': 1, 'achieved': 1, 'unconfirmed': 0}));

      expect(find.text('周目标 · 到 12月20日'), findsOneWidget);
      expect(find.textContaining('还没确认'), findsNothing);
    });

    testWidgets('Scenario 当月还没有目标：只写一句怎么定，不写「达成 0 个」', (tester) async {
      await pumpReview(tester, noAdvice(() => reviewJson()..remove('goals')..remove('goalCounts')));

      expect(find.text('这个月的目标'), findsOneWidget);
      expect(find.text(goalsHint), findsOneWidget);
      expect(find.textContaining('达成 0'), findsNothing);
      expect(find.text('64%'), findsOneWidget);
      expect(find.text('让秘书写几句'), findsOneWidget);
    });

    testWidgets('以前的月份没有目标：没有这一块，别的照常', (tester) async {
      await pumpReview(tester, noAdvice(() => november()..remove('goals')..remove('goalCounts')));

      expect(find.textContaining('这个月的目标'), findsNothing);
      expect(find.text(goalsHint), findsNothing);
      expect(find.text('64%'), findsOneWidget);
      expect(find.text('让秘书写几句'), findsOneWidget);
    });

    testWidgets('Scenario 只有目标没有任务：有目标和建议，没有总数、各时段和空状态', (tester) async {
      await pumpReview(tester, noAdvice(() => emptyReviewJson()
        ..['goals'] = [reviewGoalJson('1', '写完季度总结', 'achieved', due: '2026-11-20')]
        ..['goalCounts'] = {'total': 1, 'achieved': 1, 'unconfirmed': 0}));

      expect(find.text('这个月的目标 · 达成 1 / 1'), findsOneWidget);
      expect(find.text('让秘书写几句'), findsOneWidget);
      for (final text in ['这个月没有可以复盘的任务', '什么时候最容易做完', '0%', '安排 0 件，打勾 0 件']) {
        expect(find.text(text), findsNothing, reason: text);
      }
    });

    testWidgets('任务和目标都没有：空状态，没有建议，也不去取；看当月时多一句怎么定目标', (tester) async {
      for (final isNow in [true, false]) {
        final http = await pumpReview(tester, (_) => emptyReviewJson()..['nextMonth'] = isNow ? null : '2026-12');

        expect(find.text('这个月没有可以复盘的任务'), findsOneWidget);
        expect(find.text(goalsHint), isNow ? findsOneWidget : findsNothing);
        expect(find.text('秘书的建议'), findsNothing);
        expect(adviceCalls(http), isEmpty);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('点一个目标进详情，返回后重新取这个月，结果跟着变', (tester) async {
      var outcome = 'unconfirmed';
      final http = await pumpReview(tester, noAdvice(() => reviewJson()..['goals'] = [reviewGoalJson('34', '整理家里的照片', outcome)]));
      await tester.tap(find.text('整理家里的照片'));
      await tester.pumpAndSettle();
      expect(find.text('详情 34'), findsOneWidget);

      outcome = 'achieved';
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      expect(reviewCalls(http), [null, '2026-12']);
      expect(inRow('整理家里的照片', '达成了'), findsOneWidget);
    });

    RenderParagraph paragraph(WidgetTester tester, String text) =>
        tester.renderObject(find.descendant(of: find.text(text), matching: find.byType(RichText)));

    testWidgets('原因写满 200 字、标题很长：各最多两行，末尾省略', (tester) async {
      final note = '加班太多' * 50, title = '每周跑步两次' * 20;
      await pumpReview(tester, noAdvice(() => reviewJson()..['goals'] = [reviewGoalJson('1', title, 'missed', note: note)]));

      for (final (text, lineHeight) in [(title, 15 * 1.5), ('月目标 · 到 12月31日 · $note', 13 * 1.5)]) {
        expect(paragraph(tester, text).didExceedMaxLines, isTrue, reason: '写不下的省略');
        expect(paragraph(tester, text).size.height, closeTo(lineHeight * 2, 1));
      }
    });

    testWidgets('标签平时在右边；窄屏加大字号，右边放不下就折到说明下面，标题和原因才写得下', (tester) async {
      const title = '每周跑步 2 次', line = '月目标 · 到 12月20日 · 加班太多';
      Rect tag() => tester.getRect(find.ancestor(of: inRow(title, '没做到'), matching: find.byType(Container)).first);
      await pumpReview(tester, byMonth);
      expect(tag().right, closeTo(tester.getRect(rowOf(title)).right - 16, 1));
      expect(tag().left, greaterThan(tester.getRect(find.text(line)).right));
      await tester.pumpWidget(const SizedBox());

      await pumpReview(tester, byMonth, textScale: 1.6, size: const Size(320, 4000));
      expect(tester.takeException(), isNull);
      expect(tag().top, greaterThanOrEqualTo(tester.getRect(find.text(line)).bottom));
      expect(tag().left, tester.getRect(find.text(line)).left);
      expect(tester.getSize(find.text(title)).width, 320 - 4 * 16, reason: '标题用整行');
      expect(paragraph(tester, line).didExceedMaxLines, isFalse, reason: '原因没有被省略');
    });

    testWidgets('读屏：一行目标念成一项，标题、说明、结果都念到，能点；只有一个目标时也不和下面那句混在一起', (tester) async {
      final handle = tester.ensureSemantics();
      const missed = '每周跑步 2 次\n月目标 · 到 12月20日 · 加班太多\n没做到';
      const only = '整理家里的照片\n月目标 · 到 12月25日\n还没确认';
      await pumpReview(tester, byMonth);
      expect(tester.getSemantics(find.bySemanticsLabel(missed)), isSemantics(label: missed, isButton: true, hasTapAction: true));

      await tester.pumpWidget(const SizedBox());
      await pumpReview(tester, noAdvice(() => reviewJson()
        ..['goals'] = [reviewGoalJson('34', '整理家里的照片', 'unconfirmed', due: '2026-12-25')]
        ..['goalCounts'] = {'total': 1, 'achieved': 0, 'unconfirmed': 1}));
      expect(find.bySemanticsLabel(only), findsOneWidget);
      tester.semantics.tap(find.semantics.byLabel(only));
      await tester.pumpAndSettle();
      expect(find.text('详情 34'), findsOneWidget);
      handle.dispose();
    });
  });

  group('建议', () {
    const first = '早上的安排打勾了八成，晚上只有四成。重要的事尽量放到早上。';
    const second = '跑步延期了 2 次，你说是加班太多。下个月先定每周 1 次，放在周末早上，跑稳了再加。';
    const outdatedHint = '写完以后数字变了，可以重写。';
    final old = adviceJson(text: '旧的建议', writtenAt: '2026-12-20T10:00:00.000Z');
    final fresh = adviceJson(text: '新的建议');
    /// 上面写着 [text] 的按钮能不能点
    bool canTap(WidgetTester tester, String text) =>
        tester.widget<ButtonStyleButton>(find.ancestor(of: find.text(text), matching: find.bySubtype<ButtonStyleButton>())).enabled;
    /// 写建议时先按住，等 [gate] 完成才答复
    Future<void> Function(RequestOptions) holdWriting(Completer<void> gate) =>
        (o) => o.method == 'POST' ? gate.future : Future.value();

    testWidgets('没写过：写明做什么、扣几点，点了才写，不点不发请求', (tester) async {
      final http = await pumpReview(tester, byMonth);

      for (final text in ['秘书的建议', '看着这个月的数字和目标，写几条下个月怎么安排。', '让秘书写几句', costNote]) {
        expect(find.text(text), findsOneWidget, reason: text);
      }
      expect(tester.getTopLeft(find.text('秘书的建议')).dy, greaterThan(tester.getBottomLeft(find.text('整理报销')).dy), reason: '在延期最多的下面');
      expect(adviceCalls(http), ['GET 2026-12']);
      expect(billing.balanceCalls, 0);
    });

    testWidgets('Scenario 第一次写：写的时候按钮不可点，写好一条一段、按钮变「重写」，余额重取', (tester) async {
      final writing = Completer<void>();
      final http = await pumpReview(tester, withAdvice((o) => {'advice': o.method == 'POST' ? adviceJson() : null}));
      http.beforeFetch = holdWriting(writing);
      await tester.tap(find.text('让秘书写几句'));
      await tester.pumpAndSettle();
      expect(canTap(tester, '正在写…'), isFalse);
      expect(find.text('让秘书写几句'), findsNothing);
      expect(billing.balanceCalls, 0);

      writing.complete();
      await tester.pumpAndSettle();
      expect(adviceCalls(http), ['GET 2026-12', 'POST 2026-12']);
      expect(tester.getTopLeft(find.text(second)).dy - tester.getBottomLeft(find.text(first)).dy, 10);
      expect(find.text('看着这个月的数字和目标，写几条下个月怎么安排。'), findsNothing);
      expect(canTap(tester, '重写'), isTrue);
      expect(find.text(costNote), findsOneWidget, reason: '重写一样扣点');
      expect(find.text(outdatedHint), findsNothing);
      expect(billing.balanceCalls, 1);
    });

    testWidgets('连点两下只发一次', (tester) async {
      final http = await pumpReview(tester, withAdvice((o) => {'advice': o.method == 'POST' ? fresh : null}));
      await tester.tap(find.text('让秘书写几句'));
      await tester.tap(find.text('让秘书写几句')); // 同一帧里，按钮还没来得及变灰
      await tester.pumpAndSettle();

      expect(adviceCalls(http), ['GET 2026-12', 'POST 2026-12']);
    });

    testWidgets('Scenario 再次打开：直接显示存着的，不写、不扣点；数字变了才提示可以重写', (tester) async {
      for (final outdated in [false, true]) {
        final http = await pumpReview(tester, withAdvice((_) => {'advice': adviceJson(outdated: outdated)}));

        expect(find.text(first), findsOneWidget);
        expect(find.text('重写'), findsOneWidget);
        expect(find.text(outdatedHint), outdated ? findsOneWidget : findsNothing);
        expect(adviceCalls(http), ['GET 2026-12']);
        expect(billing.balanceCalls, 0);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('Scenario 余额不足时写建议：写明点数不足，能去充值；别的内容照常，余额重取，不用再取建议', (tester) async {
      const reason = '点数不足，充值后再让秘书写';
      final usage = await UsageProbe.install();
      billing.balance = CreditBalance(balance: 0, estimatedReplies: 0);
      final http = await pumpReview(
        tester,
        withAdvice((o) => o.method == 'POST' ? {'message': reason, 'code': 'INSUFFICIENT_CREDITS'} : {'advice': old}),
        server: FakeHttp()..statusOf = (o) => o.method == 'POST' ? 402 : 200,
      );
      await tester.tap(find.text('重写'));
      await tester.pumpAndSettle();

      for (final text in [reason, '旧的建议', '64%', '读完 12 本书', '重写']) {
        expect(find.text(text), findsOneWidget, reason: text);
      }
      expect(adviceCalls(http), ['GET 2026-12', 'POST 2026-12']);
      expect(billing.balanceCalls, 1);
      expect(find.text('点数不足，点击充值继续使用'), findsOneWidget, reason: '聊天框也知道没有点数了');

      await tester.tap(find.text('充值'));
      await tester.pumpAndSettle();
      expect(find.text('充值页'), findsOneWidget);
      expect(usage.of(UsageEvent.billingViewed), [{'from': 'banner'}]);
      usage.dispose();

      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      expect(find.text(reason), findsNothing, reason: '充值回来，不能还写着点数不足');
      expect(find.text('充值'), findsNothing);
      expect(canTap(tester, '重写'), isTrue);
    });

    for (final (name, status, serve, reason) in <(String, int, Object Function(RequestOptions), String)>[
      ('409', 409, (_) => {'message': '上一份还在写，过一会儿再来看'}, '上一份还在写，过一会儿再来看'),
      ('502', 502, (_) => {'message': '这次没写出来，没有扣点。稍后再试'}, '这次没写出来，没有扣点。稍后再试'),
      ('断网', 200, offline, noNetwork),
      ('等到一半断了', 200, (o) => throw DioException(requestOptions: o, error: 'Connection closed before full header was received'), noNetwork),
    ]) {
      testWidgets('Scenario 写的时候失败（$name）：写原因，旧的还在；再取一次还是旧的，原因照旧写着；能再写', (tester) async {
        final http = await pumpReview(
          tester,
          withAdvice((o) => o.method == 'POST' ? serve(o) : {'advice': old}),
          server: FakeHttp()..statusOf = (o) => o.method == 'POST' ? status : 200,
        );
        await tester.tap(find.text('重写'));
        await tester.pumpAndSettle();

        expect(find.text(reason), findsOneWidget);
        expect(find.text('旧的建议'), findsOneWidget);
        expect(find.text('充值'), findsNothing);
        expect(tester.getBottomLeft(find.text(reason)).dy, lessThan(tester.getTopLeft(find.text('重写')).dy), reason: '写在按钮上面，就在刚点过的地方');
        expect(adviceCalls(http), ['GET 2026-12', 'POST 2026-12', 'GET 2026-12']);

        http
          ..statusOf = ((_) => 200)
          ..bodyOf = withAdvice((_) => {'advice': fresh});
        await tester.tap(find.text('重写'));
        await tester.pumpAndSettle();
        expect(find.text('新的建议'), findsOneWidget);
        expect(find.text(reason), findsNothing);
      });
    }

    for (final (name, before, button) in [('第一次写', null, '让秘书写几句'), ('重写', old, '重写')]) {
      testWidgets('Scenario 写的时候断了网，其实写好了（$name）：再取到新的就显示，不写失败原因，余额也重取', (tester) async {
        Map<String, dynamic>? saved = before;
        final http = await pumpReview(tester, withAdvice((o) {
          if (o.method == 'GET') return {'advice': saved};
          saved = fresh;
          return offline(o);
        }));
        await tester.tap(find.text(button));
        await tester.pumpAndSettle();

        expect(find.text('新的建议'), findsOneWidget);
        expect(find.text('旧的建议'), findsNothing);
        expect(find.text(noNetwork), findsNothing);
        expect(canTap(tester, '重写'), isTrue);
        expect(adviceCalls(http), ['GET 2026-12', 'POST 2026-12', 'GET 2026-12']);
        expect(billing.balanceCalls, 1);
      });
    }

    for (final writtenAt in ['2026-12-27T04:00:00.123Z', '2026-12-27T04:00:00.000Z']) {
      testWidgets('重写看过的那份：带上它是什么时候写的（$writtenAt），一字不差，服务端才知道是真的要重写', (tester) async {
        final server = _AdviceServer(adviceJson(text: '旧的建议', writtenAt: writtenAt));
        await pumpReview(tester, withAdvice(server.answer));
        await tester.tap(find.text('重写'));
        await tester.pumpAndSettle();

        expect(server.posts, [{'month': '2026-12', 'seen': writtenAt}]);
        expect(find.text('新写的第 1 份'), findsOneWidget);
        expect(server.written, 1);
      });
    }

    testWidgets('Scenario 没等写完就离开：翻去上个月再回来，又点了一次，给的是写好的那份，只写了一次', (tester) async {
      final writing = Completer<void>(), server = _AdviceServer();
      final http = await pumpReview(tester, withAdvice(server.answer, review: (o) => o.queryParameters['month'] == '2026-11' ? november() : reviewJson()));
      http.beforeFetch = holdWriting(writing);
      await tester.tap(find.text('让秘书写几句'));
      await tester.pumpAndSettle();
      await tester.tap(previous);
      await tester.pumpAndSettle();
      await tester.tap(next);
      await tester.pumpAndSettle();
      writing.complete(); // 回来以后服务端才写好，这一页不知道
      await settle(tester);
      expect(server.written, 1);
      expect(find.text('新写的第 1 份'), findsNothing);

      await tester.tap(find.text('让秘书写几句'));
      await tester.pumpAndSettle();
      expect(server.posts, [{'month': '2026-12'}, {'month': '2026-12'}], reason: '页面上没有显示着的，不带 seen');
      expect(find.text('新写的第 1 份'), findsOneWidget);
      expect(server.written, 1);
    });

    for (final (name, before, button) in [('第一次写', null, '让秘书写几句'), ('重写', old, '重写')]) {
      testWidgets('Scenario 写的时候断了网，再取也没取到（$name）：网好了再点，给的是写好的那份，收起原因，只写了一次', (tester) async {
        final server = _AdviceServer(before);
        final http = await pumpReview(tester, withAdvice(server.answer));
        http.bodyOf = withAdvice((o) {
          if (o.method == 'POST') server.answer(o); // 服务端收到了，写好了，只是没送回来
          return offline(o);
        });
        await tester.tap(find.text(button));
        await tester.pumpAndSettle();
        expect(find.text(noNetwork), findsOneWidget);

        http.bodyOf = withAdvice(server.answer);
        await tester.tap(find.text(button));
        await tester.pumpAndSettle();
        final body = {'month': '2026-12', if (before != null) 'seen': before['writtenAt']};
        expect(server.posts, [body, body], reason: '带的是页面上还显示着的那份');
        expect(find.text('新写的第 1 份'), findsOneWidget);
        expect(find.text(noNetwork), findsNothing);
        expect(server.written, 1);
      });
    }

    testWidgets('写的时候断网，再取也没取到：写原因，旧的还在，不变成「重试」', (tester) async {
      final http = await pumpReview(tester, withAdvice((_) => {'advice': old}));
      http.bodyOf = offline;
      await tester.tap(find.text('重写'));
      await tester.pumpAndSettle();

      expect(find.text(noNetwork), findsOneWidget);
      expect(find.text('旧的建议'), findsOneWidget);
      expect(find.text('重试'), findsNothing);
    });

    for (final (name, before, button) in [('第一次写', null, '让秘书写几句'), ('重写', old, '重写')]) {
      testWidgets('刚写好的，不会被更早去取、更晚才到的盖掉（$name）', (tester) async {
        final slow = Completer<void>();
        final http = await pumpReview(tester, withAdvice((_) => {'advice': before}));
        http
          ..beforeFetch = ((o) => o.path == '/review-advice' && o.method == 'GET' ? slow.future : Future.value())
          ..bodyOf = withAdvice((o) => {'advice': o.method == 'POST' ? fresh : before});
        await replyEnds(tester); // 秘书回复完，复盘和建议都重取，建议这次很慢
        await tester.tap(find.text(button));
        await tester.pumpAndSettle();
        expect(find.text('新的建议'), findsOneWidget);

        slow.complete();
        await settle(tester);
        expect(adviceCalls(http), ['GET 2026-12', 'POST 2026-12', 'GET 2026-12'], reason: '写之前去取的那次最后才回来');
        expect(find.text('新的建议'), findsOneWidget);
        expect(find.text('旧的建议'), findsNothing);
      });
    }

    testWidgets('还在取的时候这一块先不显示，数字照常', (tester) async {
      final slow = Completer<void>();
      await pumpReview(
        tester,
        withAdvice((_) => {'advice': null}),
        server: FakeHttp()..beforeFetch = (o) => o.path == '/review-advice' ? slow.future : Future.value(),
      );
      expect(find.text('64%'), findsOneWidget);
      expect(find.text('秘书的建议'), findsNothing);

      slow.complete();
      await tester.pumpAndSettle();
      expect(find.text('秘书的建议'), findsOneWidget);
    });

    testWidgets('建议没取到：数字和目标照常，这一块写原因和「重试」；重试时不能再点，取到就显示', (tester) async {
      final slow = Completer<void>();
      final http = await pumpReview(tester, withAdvice(offline));
      for (final text in ['64%', '读完 12 本书', '秘书的建议', noNetwork]) {
        expect(find.text(text), findsOneWidget, reason: text);
      }
      expect(find.text('让秘书写几句'), findsNothing, reason: '不知道写没写过，先不让写');

      http
        ..beforeFetch = ((_) => slow.future)
        ..bodyOf = withAdvice((_) => {'advice': adviceJson()});
      await tester.tap(find.text('重试'));
      await tester.pumpAndSettle();
      expect(canTap(tester, '重试'), isFalse);
      slow.complete();
      await tester.pumpAndSettle();
      expect(find.text(first), findsOneWidget);
      expect(find.text('重试'), findsNothing);
      expect(reviewCalls(http), [null], reason: '只重取建议');
    });

    Map<String, dynamic> noRoute(RequestOptions o) =>
        {'statusCode': 404, 'message': 'Cannot ${o.method} /api/review-advice', 'error': 'Not Found'};

    testWidgets('旧服务端没有建议这个接口：取建议 404，整块不画，数字和目标照常', (tester) async {
      final http = await pumpReview(tester, withAdvice(noRoute), server: FakeHttp()..statusOf = (o) => o.path == '/review-advice' ? 404 : 200);

      expect(find.text('64%'), findsOneWidget);
      expect(find.text('读完 12 本书'), findsOneWidget);
      expect(find.text('秘书的建议'), findsNothing);
      expect(find.textContaining('Cannot'), findsNothing);
      expect(find.text('重试'), findsNothing);
      expect(adviceCalls(http), ['GET 2026-12']);
    });

    testWidgets('写的时候服务端已经退回旧版（404）：写通用的失败说法，不显示英文原话', (tester) async {
      await pumpReview(
        tester,
        withAdvice((o) => o.method == 'POST' ? noRoute(o) : {'advice': old}),
        server: FakeHttp()..statusOf = (o) => o.method == 'POST' ? 404 : 200,
      );
      await tester.tap(find.text('重写'));
      await tester.pumpAndSettle();

      expect(find.text('操作失败，请稍后重试'), findsOneWidget);
      expect(find.textContaining('Cannot'), findsNothing);
      expect(find.text('旧的建议'), findsOneWidget);
      expect(canTap(tester, '重写'), isTrue);
    });

    testWidgets('建议没取到，后来复盘重取时悄悄取到了：不点「重试」也显示', (tester) async {
      final http = await pumpReview(tester, withAdvice(offline));
      await replyEnds(tester);
      expect(adviceCalls(http), hasLength(2));
      expect(find.text('重试'), findsOneWidget, reason: '还是没取到，原因留着');

      http.bodyOf = withAdvice((_) => {'advice': adviceJson()});
      await replyEnds(tester);
      expect(find.text(first), findsOneWidget);
      expect(find.text(noNetwork), findsNothing);
    });

    testWidgets('翻月：换成那个月的建议；上个月晚到的不显示在这个月', (tester) async {
      final slow = Completer<void>();
      String text(RequestOptions o) => o.queryParameters['month'] == '2026-11' ? '十一月的建议' : '十二月的建议';
      final http = await pumpReview(
        tester,
        withAdvice((o) => {'advice': adviceJson(text: text(o))}, review: (o) => o.queryParameters['month'] == '2026-11' ? november() : reviewJson()),
        server: FakeHttp()..beforeFetch = (o) => o.path == '/review-advice' && o.queryParameters['month'] == '2026-12' ? slow.future : Future.value(),
      );
      await tester.tap(previous);
      await tester.pumpAndSettle();
      expect(find.text('十一月的建议'), findsOneWidget);

      slow.complete();
      await tester.pumpAndSettle();
      expect(adviceCalls(http), ['GET 2026-11', 'GET 2026-12'], reason: '12 月的那次最后才回来');
      expect(find.text('十一月的建议'), findsOneWidget);
      expect(find.text('十二月的建议'), findsNothing);
    });

    testWidgets('翻月：上个月的「正在写」和报错不带过来；它写好了也不显示在这个月，余额照样重取', (tester) async {
      Object review(RequestOptions o) => o.queryParameters['month'] == '2026-11' ? november() : reviewJson();
      final writing = Completer<void>();
      final http = await pumpReview(tester, withAdvice((o) => {'advice': o.method == 'POST' ? fresh : null}, review: review));
      http.beforeFetch = holdWriting(writing);
      await tester.tap(find.text('让秘书写几句'));
      await tester.pumpAndSettle();
      await tester.tap(previous);
      await tester.pumpAndSettle();
      expect(find.text('2026年11月'), findsOneWidget);
      expect(canTap(tester, '让秘书写几句'), isTrue);

      writing.complete();
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('新的建议'), findsNothing);
      expect(billing.balanceCalls, 1);

      http
        ..statusOf = ((o) => o.method == 'POST' ? 502 : 200)
        ..bodyOf = withAdvice((o) => o.method == 'POST' ? {'message': '这次没写出来'} : {'advice': null}, review: review);
      await tester.tap(find.text('让秘书写几句'));
      await tester.pumpAndSettle();
      expect(find.text('这次没写出来'), findsOneWidget);
      await tester.tap(next);
      await tester.pumpAndSettle();
      expect(find.text('这次没写出来'), findsNothing);
    });

    testWidgets('写的时候离开了这一页：写完、没写成都不报错，余额照样重取', (tester) async {
      for (final status in [200, 502]) {
        final writing = Completer<void>();
        billing.balanceCalls = 0;
        await pumpReview(
          tester,
          withAdvice((o) => o.method == 'POST' ? {'message': '没写出来', 'advice': fresh} : {'advice': null}),
          server: FakeHttp()
            ..statusOf = ((o) => o.method == 'POST' ? status : 200)
            ..beforeFetch = holdWriting(writing),
        );
        await tester.tap(find.text('让秘书写几句'));
        await tester.pump();
        GoRouter.of(tester.element(find.byType(ReviewPage))).go('/billing');
        await tester.pumpAndSettle();
        expect(find.byType(ReviewPage), findsNothing);

        writing.complete();
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(billing.balanceCalls, 1);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('Scenario 写完以后补了打勾：复盘重取后建议也重取，正文不变，多一句可以重写', (tester) async {
      var outdated = false;
      final http = await pumpReview(tester, withAdvice((_) => {'advice': adviceJson(outdated: outdated)}));
      expect(find.text(outdatedHint), findsNothing);

      outdated = true;
      await replyEnds(tester);
      expect(adviceCalls(http), ['GET 2026-12', 'GET 2026-12']);
      expect(find.text(first), findsOneWidget);
      expect(find.text(outdatedHint), findsOneWidget);
    });

    testWidgets('正在写的时候复盘重取了：先不取建议，写完再取，看得出写的时候数字变了', (tester) async {
      final writing = Completer<void>();
      Map<String, dynamic>? saved;
      final http = await pumpReview(tester, withAdvice((o) {
        if (o.method == 'GET') return {'advice': saved};
        saved = adviceJson(outdated: true);
        return {'advice': adviceJson()};
      }));
      http.beforeFetch = holdWriting(writing);
      await tester.tap(find.text('让秘书写几句'));
      await tester.pump();
      await replyEnds(tester);
      expect(reviewCalls(http), [null, '2026-12']);
      expect(adviceCalls(http), ['GET 2026-12'], reason: '正在写，先不取');
      expect(find.text('正在写…'), findsOneWidget);

      writing.complete();
      await tester.pumpAndSettle();
      expect(adviceCalls(http), ['GET 2026-12', 'POST 2026-12', 'GET 2026-12']);
      expect(find.text(outdatedHint), findsOneWidget);
    });

    testWidgets('还没滚到也先取好；写的时候滚到最上面再滚回来，还在写，写好照样显示', (tester) async {
      final writing = Completer<void>();
      final http = await pumpReview(
        tester,
        withAdvice((o) => {'advice': o.method == 'POST' ? fresh : null}),
        size: const Size(400, 640),
      );
      expect(adviceCalls(http), ['GET 2026-12']);
      http.beforeFetch = holdWriting(writing);
      await tester.ensureVisible(find.text('让秘书写几句'));
      await tester.tap(find.text('让秘书写几句'));
      await tester.pumpAndSettle();
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(find.text('2026年12月')).dy, greaterThan(0));
      expect(find.text('正在写…'), findsOneWidget);

      writing.complete();
      await tester.pumpAndSettle();
      expect(find.text('新的建议'), findsOneWidget);
    });

    testWidgets('英文：没取到、点数不足、写好了都没有汉字', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      const reason = 'Not enough points. Top up to get advice';
      final http = await pumpReview(
        tester,
        withAdvice(offline, review: (_) => reviewJson()..addAll({'goals': <Object>[], 'goalCounts': null, 'postponed': <Object>[]})),
        locale: testEn,
      );
      expect(find.text('Goals this month'), findsOneWidget);
      expectNoCjk(tester);

      http
        ..statusOf = ((o) => o.method == 'POST' ? 402 : 200)
        ..bodyOf = withAdvice((o) => o.method == 'POST' ? {'message': reason} : {'advice': adviceJson(text: 'Mornings go best.', outdated: true)});
      await tester.tap(find.text('Retry'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Rewrite'));
      await tester.pumpAndSettle();
      for (final text in [reason, 'Top up', 'Mornings go best.', 'The numbers have changed since this was written. You can rewrite it.']) {
        expect(find.text(text), findsOneWidget, reason: text);
      }
      expectNoCjk(tester);
    });
  });

  group('聊天框', () {
    Future<void> say(WidgetTester tester, String text) async {
      await tester.enterText(input, text);
      await tester.tap(send);
      await tester.pumpAndSettle();
    }

    testWidgets('一直在底部，默认收起，占位文字说的是这个月；打开这一页不多出消息', (tester) async {
      await pumpReview(tester, byMonth);

      expect(tester.widget<TextField>(input).decoration!.hintText, '跟秘书说说这个月…');
      expect(tester.getSize(find.byKey(const Key('inline-chat-panel'))).height, 0);
      expect(tester.getBottomLeft(find.byType(InlineChat)).dy, 2000);
      expect(chat.state.messages, isEmpty);
    });

    testWidgets('Scenario 翻到上个月再说：带的是正在看的月份，入口是 review_inline', (tester) async {
      await pumpReview(tester, byMonth);
      await say(tester, '跑步没做到');
      await tester.tap(previous);
      await tester.pumpAndSettle();
      await say(tester, '读书那个达成了');

      expect(chat.sent.map((m) => m.context), [ChatContext.review(DateTime(2026, 12)), ChatContext.review(DateTime(2026, 11))]);
      expect(chat.sent.map((m) => m.entry), ['review_inline', 'review_inline']);
    });

    testWidgets('Scenario 加载失败时：原因和「重试」在中间，聊天框仍在、能发消息；还不知道是哪个月时不带上下文', (tester) async {
      await pumpReview(tester, offline);
      expect(find.text(noNetwork), findsOneWidget);
      expect(find.text('重试'), findsOneWidget);
      final middle = tester.getCenter(find.text(noNetwork)).dy;
      expect(middle, inInclusiveRange(700, 1300), reason: '在屏幕中间');

      await say(tester, '在吗');
      expect(chat.sent.single.context, isNull);
      expect(chat.sent.single.entry, 'review_inline');
    });

    testWidgets('翻到的那个月没取到：说的话带的也是那个月', (tester) async {
      final http = await pumpReview(tester, byMonth);
      http.bodyOf = offline;
      await tester.tap(previous);
      await tester.pumpAndSettle();
      expect(find.text(noNetwork), findsOneWidget);

      await say(tester, '读书那个达成了');
      expect(chat.sent.single.context, ChatContext.review(DateTime(2026, 11)));
    });

    testWidgets('正在取的时候也在', (tester) async {
      final slow = Completer<void>();
      final http = await pumpReview(tester, byMonth);
      http.beforeFetch = (_) => slow.future;
      await tester.tap(previous);
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
      expect(input, findsOneWidget);

      slow.complete();
      await tester.pumpAndSettle();
      expect(find.text('2026年11月'), findsOneWidget);
    });

    testWidgets('Scenario 在复盘页说目标的结果：真的发出去的带月份和入口，回复完目标变成没做到、写出原因，还停在这个月', (tester) async {
      final server = _ChattyHttp();
      bool said() => server.requests.any((r) => r.method == 'POST' && r.path == '/chat/messages');
      await pumpReview(
        tester,
        withAdvice((_) => {'advice': null}, review: (o) {
          if (o.path == '/chat/messages') return <Object>[];
          final json = reviewJson();
          if (!said()) return json;
          (json['goals'] as List)[3] = reviewGoalJson('34', '整理家里的照片', 'missed', due: '2026-12-25', note: '一直没空');
          return json..['goalCounts'] = {'total': 4, 'achieved': 1, 'unconfirmed': 0};
        }),
        server: server,
        realChat: ChatNotifier(),
      );
      expect(find.text('月目标 · 到 12月25日 · 一直没空'), findsNothing);
      await say(tester, '照片没整理完，一直没空');

      final sent = server.requests.singleWhere((r) => r.method == 'POST' && r.path == '/chat/messages').data as Map;
      expect(sent['context'], {'type': 'review', 'month': '2026-12'});
      expect(sent['entry'], 'review_inline');
      expect(reviewCalls(server), [null, '2026-12']);
      expect(find.text('月目标 · 到 12月25日 · 一直没空'), findsOneWidget);
      expect(find.textContaining('还没确认'), findsNothing);
      expect(find.text('2026年12月'), findsOneWidget);
    });

    testWidgets('回复结束后重取：旧的留着，不闪加载中；没取到也留着原来的', (tester) async {
      final slow = Completer<void>();
      final http = await pumpReview(tester, byMonth);
      http
        ..beforeFetch = ((_) => slow.future)
        ..bodyOf = offline;
      await replyEnds(tester);
      expect(find.text('64%'), findsOneWidget);

      slow.complete();
      await tester.pumpAndSettle();
      expect(reviewCalls(http), hasLength(2));
      expect(find.text('64%'), findsOneWidget);
      expect(find.text('重试'), findsNothing);
    });

    testWidgets('从别的应用切回来：重新取正在看的月份', (tester) async {
      var done = 27;
      final http = await pumpReview(tester, noAdvice(() => reviewJson()..['done'] = done));
      done = 28;
      await comeBack(tester);

      expect(reviewCalls(http), [null, '2026-12']);
      expect(find.text('安排 42 件，打勾 28 件'), findsOneWidget);
    });

    testWidgets('没取到的，后来悄悄取到了：报错收起来，显示数字', (tester) async {
      final http = await pumpReview(tester, offline);
      await replyEnds(tester);
      expect(find.text(noNetwork), findsOneWidget, reason: '还是没取到，原因留着');

      http.bodyOf = byMonth;
      await replyEnds(tester);
      expect(find.text(noNetwork), findsNothing);
      expect(find.text('64%'), findsOneWidget);
    });

    testWidgets('翻月还没取到，秘书先回复完了：后一次没取到，也不会一直转圈', (tester) async {
      final slow = Completer<void>();
      final http = await pumpReview(tester, byMonth);
      var asked = 0;
      http.beforeFetch = (o) async {
        if (o.path != '/tasks/review') return;
        if (++asked == 1) return slow.future; // 翻月的那次，慢
        offline(o); // 回复结束后重取的那次，没取到
      };
      await tester.tap(previous);
      await tester.pump();
      chat.emit(const ChatState(completedReplies: 1));
      await tester.pump(const Duration(milliseconds: 100));
      expect(asked, 2);

      slow.complete();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.byType(CircularProgressIndicator), findsNothing);
      expect(find.text('2026年11月'), findsOneWidget);
    });

    testWidgets('重取的 12 月很慢，翻到 11 月以后才到：不会又变回 12 月', (tester) async {
      final december = Completer<void>(), november = Completer<void>();
      final http = await pumpReview(tester, byMonth);
      http.beforeFetch = (o) => o.path != '/tasks/review'
          ? Future.value()
          : o.queryParameters['month'] == '2026-12'
              ? december.future
              : november.future;
      await replyEnds(tester);
      await tester.tap(previous);
      await tester.pump();
      december.complete();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 100));
      expect(reviewCalls(http), [null, '2026-12'], reason: '12 月的到了，11 月的还没有');
      expect(find.text('2026年12月'), findsNothing);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);

      november.complete();
      await tester.pumpAndSettle();
      expect(find.text('2026年11月'), findsOneWidget);
    });

    testWidgets('使用统计：打开、翻月才记看了复盘，回复结束、切回来重取的不记', (tester) async {
      final usage = await UsageProbe.install();
      final http = await pumpReview(tester, byMonth);
      await replyEnds(tester);
      await comeBack(tester);
      expect(reviewCalls(http), hasLength(3), reason: '真的重取过');
      expect(usage.of(UsageEvent.reviewViewed), [{'month_offset': 0}]);

      await tester.tap(previous);
      await tester.pumpAndSettle();
      expect(usage.of(UsageEvent.reviewViewed), [{'month_offset': 0}, {'month_offset': 1}]);
      usage.dispose();
    });

    for (final (name, serve) in [('有内容', byMonth), ('没取到', offline)]) {
      testWidgets('键盘弹起（$name）：输入框紧贴键盘上沿、看得见，上面的内容变矮；展开对话也不溢出', (tester) async {
        await pumpReview(tester, serve, size: const Size(320, 640), textScale: 1.5);
        final content = find.ancestor(of: find.byType(Scrollable).first, matching: find.byType(Expanded)).first;
        final before = tester.getSize(content).height;

        tester.view.viewInsets = const FakeViewPadding(bottom: 260);
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(tester.getBottomLeft(find.byType(InlineChat)).dy, 640 - 260);
        expect(tester.getRect(input).top, greaterThan(56));
        expect(tester.getSize(content).height, before - 260);

        await tester.tap(find.byKey(const Key('inline-chat-handle')));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(tester.getRect(input).bottom, lessThanOrEqualTo(640 - 260));
      });
    }
  });

  for (final keyboard in [0.0, 200.0]) {
    testWidgets('横屏有手势条、键盘高 ${keyboard.toInt()}：面板让出的高度按内容区实际剩下的算', (tester) async {
      await pumpReview(tester, byMonth, size: const Size(844, 390));
      tester.view.viewPadding = const FakeViewPadding(bottom: 21);
      tester.view.padding = FakeViewPadding(bottom: keyboard == 0 ? 21 : 0);
      tester.view.viewInsets = FakeViewPadding(bottom: keyboard);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('inline-chat-handle')));
      await tester.pumpAndSettle();

      const body = 390 - kToolbarHeight;
      final composer = tester.getSize(find.byType(ChatComposer)).height;
      final panel = tester.getSize(find.byKey(const Key('inline-chat-panel'))).height;
      final room = body - (keyboard == 0 ? 21 : keyboard) - 20 - composer;
      final half = (body - keyboard) / 2;
      expect(panel, closeTo(half < room ? half : room, 1));
      expect(tester.takeException(), isNull);
    });
  }

  for (final locale in [testZh, testEn]) {
    testWidgets('窄屏加大字号，写满的目标、写好的建议、点数不足都不溢出（${locale.languageCode}）', (tester) async {
      final http = await pumpReview(
        tester,
        withAdvice((_) => {'advice': adviceJson(outdated: true)}, review: (_) => reviewJson()
          ..['goals'] = [
            for (final (i, outcome) in ['ongoing', 'achieved', 'missed', 'unconfirmed'].indexed)
              reviewGoalJson('$i', '每周跑步两次' * 10, outcome, level: i % 3 + 1, note: outcome == 'missed' ? '加班太多' * 50 : null),
          ]
          ..['goalCounts'] = {'total': 25, 'achieved': 1, 'unconfirmed': 21}),
        locale: locale,
        textScale: 2,
        size: const Size(320, 640),
      );
      expect(tester.takeException(), isNull);

      http
        ..statusOf = ((o) => o.method == 'POST' ? 402 : 200)
        ..bodyOf = withAdvice((_) => {'message': '点数不足，充值后再让秘书写'});
      final rewrite = find.text(locale == testZh ? '重写' : 'Rewrite');
      await tester.ensureVisible(rewrite);
      await tester.pumpAndSettle();
      await tester.tap(rewrite);
      await tester.pumpAndSettle();
      expect(find.text('点数不足，充值后再让秘书写'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
}
