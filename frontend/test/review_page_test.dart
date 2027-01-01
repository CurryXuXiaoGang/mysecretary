import 'dart:async';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/models/monthly_review.dart';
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
  Object byMonth(RequestOptions o) => switch ((o.path, o.queryParameters['period'])) {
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
  Map<String, dynamic> november() => reviewJson()..addAll({'period': '2026-11', 'previous': null, 'next': '2026-12'});

  /// 取复盘、建议各发过哪几次
  List<Object?> reviewCalls(FakeHttp http) => [for (final r in http.requests) if (r.path == '/tasks/review') r.queryParameters['period']];
  List<String> adviceCalls(FakeHttp http) => [
        for (final r in http.requests)
          if (r.path == '/review-advice') '${r.method} ${r.method == 'POST' ? (r.data as Map)['period'] : r.queryParameters['period']}',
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
    final http = await pumpReview(tester, (o) => o.queryParameters['period'] == '2026-11'
        ? (reviewJson()..addAll({'period': '2026-11', 'previous': null, 'next': '2026-12'}))
        : reviewJson());
    expect((enabled(tester, previous), enabled(tester, next)), (true, false));

    await tester.tap(previous);
    await tester.pumpAndSettle();

    expect(http.requests.last.queryParameters, {'period': '2026-11'});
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
    http.beforeFetch = (o) => o.queryParameters['period'] == '2026-12' ? slow.future : Future.value();
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    await tester.tap(previous);
    await tester.pumpAndSettle();
    slow.complete();
    await tester.pumpAndSettle();

    expect(http.requests.last.queryParameters, {'period': '2026-12'}, reason: '12 月的那次最后才回来');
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

    expect(http.requests.last.queryParameters, {'period': '2026-12'});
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
    expect(http.requests.last.queryParameters, {'period': '2026-11'});
    expect(find.text('2026年11月'), findsOneWidget);
  });

  testWidgets('服务端给的格式不对：按加载失败处理', (tester) async {
    await pumpReview(tester, (_) => {'period': '2026-12'});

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
      'In progress',
      'Month goal · due Dec 20 · 加班太多',
      '1 goal needs your answer: mark it Achieved or Missed.',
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
    Finder row(String id) => find.byKey(ValueKey('goal-$id'));
    Finder inRow(String id, String text) => find.descendant(of: row(id), matching: find.text(text));
    Finder button(String id, String text) => find.ancestor(of: inRow(id, text), matching: find.bySubtype<ButtonStyleButton>());
    bool pressed(WidgetTester tester, String id, String text) =>
        tester.widget<Semantics>(find.ancestor(of: button(id, text), matching: find.byWidgetPredicate((w) => w is Semantics && w.properties.inMutuallyExclusiveGroup == true)).first).properties.selected!;
    Finder noteField(String id) => find.descendant(of: row(id), matching: find.byType(TextField));

    /// 记结果的请求：正文按先后
    List<Object?> marks(FakeHttp http) => [for (final r in http.requests) if (r.method == 'PATCH') (r.path, r.data)];

    testWidgets('四种结果：说明行写级别、日期和状态，三选一标出当前的；没做到的有原因框', (tester) async {
      await pumpReview(tester, byMonth);

      expect(find.text('这个月的目标 · 达成 1 / 4'), findsOneWidget);
      expect(find.text('包含这期间到期的更小目标，标一次到处都变'), findsOneWidget);
      var above = tester.getBottomLeft(find.text('安排 42 件，打勾 27 件')).dy;
      for (final (id, title, line, open, achieved, missed) in [
        ('31', '读完 12 本书', '年目标 · 到 12月31日', '进行中', false, false),
        ('32', '写完季度总结', '月目标 · 到 12月20日', '还没确认', true, false),
        ('33', '每周跑步 2 次', '月目标 · 到 12月20日 · 加班太多', '还没确认', false, true),
        ('34', '整理家里的照片', '月目标 · 到 12月25日', '还没确认', false, false),
      ]) {
        expect(inRow(id, title), findsOneWidget);
        expect(inRow(id, line), findsOneWidget, reason: title);
        expect((pressed(tester, id, open), pressed(tester, id, '达成了'), pressed(tester, id, '没做到')), (!achieved && !missed, achieved, missed), reason: title);
        expect(noteField(id), missed ? findsOneWidget : findsNothing, reason: title);
        final top = tester.getTopLeft(row(id)).dy;
        expect(top, greaterThan(above), reason: '在总数下面，照服务端给的顺序');
        above = top;
      }
      expect(find.text('有 1 个还没确认，点「达成了」或「没做到」标一下。'), findsOneWidget);
      expect(find.textContaining('没有列出来'), findsNothing);
      expect(tester.getTopLeft(find.text('什么时候最容易做完')).dy, greaterThan(above));
    });

    testWidgets('不拆任务、季目标、别的年份到期的写清楚', (tester) async {
      await pumpReview(tester, noAdvice(() => reviewJson()
        ..['goals'] = [reviewGoalJson('1', '减重', 'ongoing', level: 5, due: '2027-03-31', split: false)]));

      expect(find.text('季目标 · 到 2027年3月31日 · 不拆任务'), findsOneWidget);
    });

    testWidgets('超过 20 个：达成几个、共几个照服务端数的写，末尾写还有几个没列出', (tester) async {
      await pumpReview(
        tester,
        noAdvice(() => reviewJson()
          ..['goals'] = [for (var i = 1; i <= 20; i++) reviewGoalJson('$i', '目标 $i', i <= 7 ? 'achieved' : 'unconfirmed')]
          ..['goalCounts'] = {'total': 25, 'achieved': 9, 'unconfirmed': 16}),
        size: const Size(400, 6000),
      );

      expect(find.text('这个月的目标 · 达成 9 / 25'), findsOneWidget);
      final more = tester.getTopLeft(find.text('还有 5 个没有列出来'));
      expect(more.dy, greaterThan(tester.getBottomLeft(row('20')).dy - 1));
      expect(tester.getTopLeft(find.textContaining('有 16 个还没确认')).dy, greaterThan(more.dy));
    });

    testWidgets('当前这一期没有目标：只写一句怎么定；以前的那一期不写', (tester) async {
      await pumpReview(tester, noAdvice(() => reviewJson()..remove('goals')..remove('goalCounts')));
      expect(find.text('这个月的目标'), findsOneWidget);
      expect(find.text(goalsHint), findsOneWidget);
      expect(find.textContaining('达成 0'), findsNothing);
      await tester.pumpWidget(const SizedBox());

      await pumpReview(tester, noAdvice(() => november()..remove('goals')..remove('goalCounts')));
      expect(find.textContaining('这个月的目标'), findsNothing);
      expect(find.text(goalsHint), findsNothing);
      expect(find.text('让秘书写几句'), findsOneWidget);
    });

    testWidgets('只有目标没有任务：有目标和建议，没有总数和空状态', (tester) async {
      await pumpReview(tester, noAdvice(() => emptyReviewJson()
        ..['goals'] = [reviewGoalJson('1', '写完季度总结', 'achieved', due: '2026-11-20')]
        ..['goalCounts'] = {'total': 1, 'achieved': 1, 'unconfirmed': 0}));

      expect(find.text('这个月的目标 · 达成 1 / 1'), findsOneWidget);
      expect(find.text('让秘书写几句'), findsOneWidget);
      for (final text in ['这个月没有可以复盘的任务', '什么时候最容易做完', '0%']) {
        expect(find.text(text), findsNothing, reason: text);
      }
    });

    testWidgets('只有之前到期或以后到期的：不写空状态，没有建议', (tester) async {
      for (final key in ['overdue', 'later']) {
        final http = await pumpReview(tester, (_) => emptyReviewJson()
          ..['next'] = null
          ..['${key}Goals'] = [reviewGoalJson('1', '整理照片', 'unconfirmed')]
          ..['${key}Count'] = 1);
        expect(find.text(key == 'overdue' ? '之前到期还没确认' : '以后到期'), findsOneWidget);
        expect(find.text('这个月没有可以复盘的任务'), findsNothing);
        expect(adviceCalls(http), isEmpty);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('任务和目标都没有：空状态，没有建议，也不去取；看当月时多一句怎么定目标', (tester) async {
      for (final isNow in [true, false]) {
        final http = await pumpReview(tester, (_) => emptyReviewJson()..['next'] = isNow ? null : '2026-12');

        expect(find.text('这个月没有可以复盘的任务'), findsOneWidget);
        expect(find.text(goalsHint), isNow ? findsOneWidget : findsNothing);
        expect(find.text('秘书的建议'), findsNothing);
        expect(adviceCalls(http), isEmpty);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('三组按顺序：之前到期、这个月的、以后到期；组里超过列出的写还有几个', (tester) async {
      await pumpReview(tester, noAdvice(() => reviewJson()
        ..['overdueGoals'] = [reviewGoalJson('1', '整理照片', 'unconfirmed', due: '2026-11-30')]
        ..['overdueCount'] = 3
        ..['laterGoals'] = [reviewGoalJson('2', '学游泳', 'ongoing', due: '2027-01-31')]
        ..['laterCount'] = 1));

      final tops = [for (final text in ['之前到期还没确认', '整理照片', '还有 2 个没有列出来', '这个月的目标 · 达成 1 / 4', '以后到期', '学游泳']) tester.getTopLeft(find.text(text)).dy];
      expect(tops, orderedEquals([...tops]..sort()));
      expect(find.text('月目标 · 到 2027年1月31日'), findsOneWidget);
    });

    testWidgets('点一个目标进详情，返回后重新取这个月', (tester) async {
      var outcome = 'unconfirmed';
      final http = await pumpReview(tester, noAdvice(() => reviewJson()..['goals'] = [reviewGoalJson('34', '整理家里的照片', outcome)]));
      await tester.tap(find.text('整理家里的照片'));
      await tester.pumpAndSettle();
      expect(find.text('详情 34'), findsOneWidget);

      outcome = 'achieved';
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      expect(reviewCalls(http), [null, '2026-12']);
      expect(pressed(tester, '34', '达成了'), isTrue);
    });

    /// 复盘里 34 号目标的结果、原因照服务端存着的给
    Object Function(RequestOptions) stored(Map<String, dynamic> goal) => noAdvice(() => reviewJson()..['goals'] = [goal]);

    testWidgets('记结果：点「达成了」发 status 2，回来重取整页；点「还没确认」回到未完成', (tester) async {
      var outcome = 'unconfirmed';
      final http = await pumpReview(tester, (o) {
        if (o.method == 'PATCH') {
          outcome = (o.data as Map)['status'] == 2 ? 'achieved' : 'unconfirmed';
          return {'success': true};
        }
        return stored(reviewGoalJson('34', '整理照片', outcome))(o);
      });
      await tester.tap(button('34', '达成了'));
      await settle(tester);
      expect(pressed(tester, '34', '达成了'), isTrue);
      expect(reviewCalls(http), [null, '2026-12']);

      await tester.tap(button('34', '达成了'));
      await settle(tester);
      expect(marks(http), hasLength(1), reason: '点已经选中的不做任何事');
      await tester.tap(button('34', '还没确认'));
      await settle(tester);
      expect(marks(http).toString(), [('/tasks/34/outcome', {'status': 2}), ('/tasks/34/outcome', {'status': 1})].toString());
      expect(pressed(tester, '34', '达成了'), isFalse);
    });

    testWidgets('失败：写原因，结果不变，也重取一次', (tester) async {
      final http = await pumpReview(
        tester,
        (o) => o.method == 'PATCH' ? {'message': '这个目标记不了'} : stored(reviewGoalJson('34', '整理照片', 'unconfirmed'))(o),
        server: FakeHttp()..statusOf = (o) => o.method == 'PATCH' ? 400 : 200,
      );
      await tester.tap(button('34', '达成了'));
      await settle(tester);

      expect(inRow('34', '这个目标记不了'), findsOneWidget);
      expect(pressed(tester, '34', '达成了'), isFalse);
      expect(reviewCalls(http), [null, '2026-12']);
    });

    testWidgets('存的途中两个按钮都不能点，连点只发一次', (tester) async {
      final slow = Completer<void>();
      final http = await pumpReview(tester, stored(reviewGoalJson('34', '整理照片', 'unconfirmed')));
      http.beforeFetch = (o) => o.method == 'PATCH' ? slow.future : Future.value();
      await tester.tap(button('34', '达成了'));
      await tester.tap(button('34', '达成了'));
      await tester.pump();
      expect(tester.widget<ButtonStyleButton>(button('34', '没做到')).enabled, isFalse);
      slow.complete();
      await settle(tester);
      expect(marks(http), hasLength(1));
    });

    testWidgets('没做到的原因：保存发 status 4 加原因；清空再保存传空字符串', (tester) async {
      String? note = '加班';
      final http = await pumpReview(tester, (o) {
        if (o.method == 'PATCH') {
          final sent = (o.data as Map)['note'] as String;
          note = sent.isEmpty ? null : sent;
          return {'success': true};
        }
        return stored(reviewGoalJson('34', '整理照片', 'missed', note: note))(o);
      });
      expect(tester.widget<TextField>(noteField('34')).controller!.text, '加班');
      expect(tester.widget<TextField>(noteField('34')).maxLength, 200);

      await tester.enterText(noteField('34'), '  一直没空 ');
      await tester.tap(button('34', '保存'));
      await settle(tester);
      expect(inRow('34', '月目标 · 到 12月31日 · 一直没空'), findsOneWidget);
      expect(tester.widget<TextField>(noteField('34')).controller!.text, '一直没空');

      await tester.enterText(noteField('34'), '');
      await tester.tap(button('34', '保存'));
      await settle(tester);
      expect(marks(http).toString(),
          [('/tasks/34/outcome', {'status': 4, 'note': '一直没空'}), ('/tasks/34/outcome', {'status': 4, 'note': ''})].toString());
      expect(inRow('34', '月目标 · 到 12月31日'), findsOneWidget);
    });

    testWidgets('点「没做到」不带原因；点「还没确认」撤回发 status 1', (tester) async {
      var outcome = 'unconfirmed';
      final http = await pumpReview(tester, (o) {
        if (o.method == 'PATCH') {
          outcome = (o.data as Map)['status'] == 4 ? 'missed' : 'unconfirmed';
          return {'success': true};
        }
        return stored(reviewGoalJson('34', '整理照片', outcome))(o);
      });
      await tester.tap(button('34', '没做到'));
      await settle(tester);
      await tester.tap(button('34', '没做到'));
      await tester.pumpAndSettle();
      expect(marks(http), hasLength(1));
      await tester.tap(button('34', '还没确认'));
      await settle(tester);
      expect(marks(http).toString(), [('/tasks/34/outcome', {'status': 4}), ('/tasks/34/outcome', {'status': 1})].toString());
    });

    testWidgets('照计划排的目标记没做到：先确认会删几次练习；取消不发，确定才发', (tester) async {
      final http = await pumpReview(tester, stored(reviewGoalJson('34', '练表达', 'ongoing', practices: 3)));
      await tester.tap(button('34', '没做到'));
      await tester.pumpAndSettle();
      expect(find.text('记成「没做到」会一起删掉还没练的 3 次练习，确定吗？'), findsOneWidget);
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      expect(marks(http), isEmpty);

      await tester.tap(button('34', '没做到'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('确认'));
      await settle(tester);
      expect(marks(http).toString(), [('/tasks/34/outcome', {'status': 4})].toString());
    });

    /// 之前到期的两个目标；记上结果的就不在列表里了，撤回的又回来
    Object Function(RequestOptions) overdueServer(Map<String, int> status) => (o) {
          if (o.method == 'PATCH') {
            final body = o.data as Map;
            status[o.path.split('/')[2]] = body['status'] as int;
            return {'success': true};
          }
          if (o.path == '/review-advice') return {'advice': null};
          final open = [for (final id in ['1', '2']) if ((status[id] ?? 1) == 1) reviewGoalJson(id, '之前 $id', 'unconfirmed', due: '2026-11-30')];
          if (o.queryParameters['period'] == '2026-11') return november();
          return reviewJson()
            ..['overdueGoals'] = open
            ..['overdueCount'] = open.length;
        };

    testWidgets('之前到期的标完：停在这一期时原位留着新结果，能填原因、撤回；翻页后不保留', (tester) async {
      final status = <String, int>{};
      final http = await pumpReview(tester, overdueServer(status));
      await tester.tap(button('1', '没做到'));
      await settle(tester);

      expect(find.text('之前到期还没确认'), findsOneWidget);
      expect(pressed(tester, '1', '没做到'), isTrue);
      expect(tester.getTopLeft(row('1')).dy, lessThan(tester.getTopLeft(row('2')).dy), reason: '原来的位置');
      await tester.enterText(noteField('1'), '太忙');
      await tester.tap(button('1', '保存'));
      await settle(tester);
      expect(inRow('1', '月目标 · 到 11月30日 · 太忙'), findsOneWidget);

      await tester.tap(button('1', '还没确认'));
      await settle(tester);
      expect(marks(http).last.toString(), ('/tasks/1/outcome', {'status': 1}).toString());
      expect(pressed(tester, '1', '没做到'), isFalse);
      expect(row('1'), findsOneWidget);

      await tester.tap(button('1', '达成了'));
      await settle(tester);
      expect(row('1'), findsOneWidget);
      await tester.tap(previous);
      await tester.pumpAndSettle();
      await tester.tap(next);
      await tester.pumpAndSettle();
      expect(row('1'), findsNothing);
      expect(row('2'), findsOneWidget);
    });

    testWidgets('之前到期的标完：切换视图再回来不保留；进详情再返回也不保留', (tester) async {
      for (final leave in [
        () async {
          await tester.tap(find.text('周'));
          await tester.pumpAndSettle();
          await tester.tap(find.text('月'));
          await tester.pumpAndSettle();
        },
        () async {
          await tester.tap(find.text('之前 2'));
          await tester.pumpAndSettle();
          await tester.tap(find.byType(BackButton));
          await tester.pumpAndSettle();
        },
      ]) {
        await pumpReview(tester, overdueServer({}));
        await tester.tap(button('1', '达成了'));
        await settle(tester);
        expect(row('1'), findsOneWidget);
        await leave();
        expect(row('1'), findsNothing);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('存结果途中翻页：存完重取的是正在看的那一期', (tester) async {
      final slow = Completer<void>();
      final http = await pumpReview(tester, overdueServer({}));
      http.beforeFetch = (o) => o.method == 'PATCH' ? slow.future : Future.value();
      await tester.tap(button('1', '达成了'));
      await tester.pump();
      await tester.tap(previous);
      await tester.pumpAndSettle();
      slow.complete();
      await settle(tester);

      expect(tester.takeException(), isNull);
      expect(reviewCalls(http), [null, '2026-11', '2026-11']);
      expect(find.text('2026年11月'), findsOneWidget);
    });

    testWidgets('读屏：目标标题能点进详情；三个按钮念得出是按钮和选的是哪个', (tester) async {
      final handle = tester.ensureSemantics();
      await pumpReview(tester, byMonth);
      expect(tester.getSemantics(button('32', '达成了')), isSemantics(label: '达成了', isButton: true, isInMutuallyExclusiveGroup: true, hasSelectedState: true, isSelected: true, hasTapAction: true));
      tester.semantics.tap(find.semantics.byLabel('写完季度总结\n月目标 · 到 12月20日'));
      await tester.pumpAndSettle();
      expect(find.text('详情 32'), findsOneWidget);
      handle.dispose();
    });
  });

  group('周、月、季、年', () {
    // 不是今年的周，标题两头带年份
    final thisYear = DateTime.now().year == 2026;
    Map<String, dynamic> periodJson(String view, String period, {String? previous, String? next}) => reviewJson()
      ..addAll({'view': view, 'period': period, 'previous': previous, 'next': next});
    Object serve(RequestOptions o) {
      if (o.path == '/review-advice') return {'advice': null};
      return switch ((o.queryParameters['view'], o.queryParameters['period'])) {
        ('week', _) => periodJson('week', '2026W53', previous: '2026W52'),
        (_, '2026W52') => periodJson('week', '2026W52', next: '2026W53'),
        ('quarter', _) => periodJson('quarter', '2026-Q4', previous: '2026-Q3'),
        ('year', _) => periodJson('year', '2026', previous: '2025'),
        (_, '2025') => periodJson('year', '2025', next: '2026'),
        _ => reviewJson(),
      };
    }

    Future<void> pick(WidgetTester tester, String label) async {
      await tester.tap(find.descendant(of: find.byType(SegmentedButton<ReviewView>), matching: find.text(label)));
      await tester.pumpAndSettle();
    }

    testWidgets('切换：取那种视图的当前这一期，标题、各处文字和聊天框提示跟着变', (tester) async {
      final http = await pumpReview(tester, serve);
      for (final (label, view, period, title, goals, intro, hint, prevTip) in [
        ('周', 'week', '2026W53', thisYear ? '12月28日 – 1月3日' : '2026年12月28日 – 2027年1月3日', '这周的目标 · 达成 1 / 4', '看着这周的数字和目标，写几条下周怎么安排。', '跟秘书说说这周…', '上一周'),
        ('季', 'quarter', '2026-Q4', '2026年第4季度', '这一季的目标 · 达成 1 / 4', '看着这一季的数字和目标，写几条下一季怎么安排。', '跟秘书说说这一季…', '上一季'),
        ('年', 'year', '2026', '2026年', '这一年的目标 · 达成 1 / 4', '看着这一年的数字和目标，写几条下一年怎么安排。', '跟秘书说说今年…', '上一年'),
      ]) {
        await pick(tester, label);
        final asked = http.requests.lastWhere((r) => r.path == '/tasks/review');
        expect(asked.queryParameters, {'view': view});
        expect(adviceCalls(http).last, 'GET $period');
        for (final text in [title, goals, intro]) {
          expect(find.text(text), findsOneWidget, reason: text);
        }
        expect(find.byTooltip(prevTip), findsOneWidget);
        expect(tester.widget<TextField>(input).decoration!.hintText, hint);
        expect(find.text('包含这期间到期的更小目标，标一次到处都变'), view == 'week' ? findsNothing : findsOneWidget);
      }
      await pick(tester, '月');
      expect(find.text('2026年12月'), findsOneWidget);
    });

    testWidgets('跨年的周标题带两个年份时缩小着写在一行里，不折行', (tester) async {
      await pumpReview(tester, (o) => o.path == '/review-advice' ? {'advice': null} : periodJson('week', '2025W01'), size: const Size(390, 844));
      final title = find.text('2024年12月30日 – 2025年1月5日');
      expect(title, findsOneWidget);
      expect(tester.widget<Text>(title).maxLines, 1);
      expect(find.ancestor(of: title, matching: find.byType(FittedBox)), findsOneWidget);
    });

    testWidgets('翻页带周期编号；不是今年的周两头带年份', (tester) async {
      final http = await pumpReview(tester, serve);
      await pick(tester, '年');
      await tester.tap(find.byTooltip('上一年'));
      await tester.pumpAndSettle();
      expect(http.requests.lastWhere((r) => r.path == '/tasks/review').queryParameters, {'period': '2025'});
      expect(find.text('2025年'), findsOneWidget);

      await pick(tester, '周');
      await tester.tap(find.byTooltip('上一周'));
      await tester.pumpAndSettle();
      expect(find.text(thisYear ? '12月21日 – 12月27日' : '2026年12月21日 – 2026年12月27日'), findsOneWidget);
    });

    testWidgets('往年的周、季：标题带年份', (tester) async {
      await pumpReview(tester, (o) => o.path == '/review-advice' ? {'advice': null} : periodJson('week', '2025W01', next: '2025W02'));
      expect(find.text('2024年12月30日 – 2025年1月5日'), findsOneWidget);
    });

    testWidgets('点已经选中的那一种：回到当前这一期', (tester) async {
      final http = await pumpReview(tester, byMonth);
      await tester.tap(previous);
      await tester.pumpAndSettle();
      await pick(tester, '月');
      expect(http.requests.lastWhere((r) => r.path == '/tasks/review').queryParameters, {'view': 'month'});
    });

    testWidgets('聊天带正在看的那一期', (tester) async {
      await pumpReview(tester, serve);
      await pick(tester, '季');
      await tester.enterText(input, '驾照考下来了');
      await tester.tap(send);
      await tester.pumpAndSettle();
      expect(chat.sent.single.context, const ChatContext.review('2026-Q4'));
    });

    testWidgets('使用统计：只有按月看时记，周、季、年不记', (tester) async {
      final usage = await UsageProbe.install();
      final http = await pumpReview(tester, serve);
      for (final label in ['周', '季', '年']) {
        await pick(tester, label);
      }
      await tester.tap(find.byTooltip('上一年'));
      await tester.pumpAndSettle();
      await pick(tester, '周');
      await tester.tap(find.byTooltip('上一周'));
      await tester.pumpAndSettle();
      await replyEnds(tester);
      expect(reviewCalls(http).length, greaterThan(6));
      expect(usage.of(UsageEvent.reviewViewed), [{'month_offset': 0}]);

      await pick(tester, '月');
      expect(usage.of(UsageEvent.reviewViewed), [{'month_offset': 0}, {'month_offset': 0}]);
      usage.dispose();
    });

    for (final locale in [testZh, testEn]) {
      testWidgets('320 宽两倍字号，四种视图都不溢出（${locale.languageCode}）', (tester) async {
        await pumpReview(tester, serve, locale: locale, textScale: 2, size: const Size(320, 640));
        for (final view in ReviewView.values) {
          await tester.tap(find.descendant(of: find.byType(SegmentedButton<ReviewView>), matching: find.byType(Text)).at(view.index));
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull, reason: view.name);
        }
      });
    }

    testWidgets('英文：四种视图和三组目标都没有汉字（标题、原因除外）', (tester) async {
      await pumpReview(tester, (o) => o.path == '/review-advice' ? {'advice': null} : (serve(o) as Map<String, dynamic>
        ..['overdueGoals'] = [reviewGoalJson('1', '整理照片', 'unconfirmed', level: 5, split: false)]
        ..['overdueCount'] = 1
        ..['laterGoals'] = [reviewGoalJson('2', '学游泳', 'ongoing')]
        ..['laterCount'] = 1), locale: testEn);
      for (final label in ['Week', 'Quarter', 'Year', 'Month']) {
        await pick(tester, label);
        expectNoCjk(tester, allow: {'跑步', '整理报销', '读完 12 本书', '写完季度总结', '整理家里的照片', '加班太多', '整理照片', '学游泳'});
      }
      expect(find.text('Past due, not confirmed'), findsOneWidget);
      expect(find.text('Due later'), findsOneWidget);
      expect(find.text('Quarter goal · due Dec 31 · Not split into tasks'), findsOneWidget);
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

        expect(server.posts, [{'period': '2026-12', 'seen': writtenAt}]);
        expect(find.text('新写的第 1 份'), findsOneWidget);
        expect(server.written, 1);
      });
    }

    testWidgets('Scenario 没等写完就离开：翻去上个月再回来，又点了一次，给的是写好的那份，只写了一次', (tester) async {
      final writing = Completer<void>(), server = _AdviceServer();
      final http = await pumpReview(tester, withAdvice(server.answer, review: (o) => o.queryParameters['period'] == '2026-11' ? november() : reviewJson()));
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
      expect(server.posts, [{'period': '2026-12'}, {'period': '2026-12'}], reason: '页面上没有显示着的，不带 seen');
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
        final body = {'period': '2026-12', if (before != null) 'seen': before['writtenAt']};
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
      String text(RequestOptions o) => o.queryParameters['period'] == '2026-11' ? '十一月的建议' : '十二月的建议';
      final http = await pumpReview(
        tester,
        withAdvice((o) => {'advice': adviceJson(text: text(o))}, review: (o) => o.queryParameters['period'] == '2026-11' ? november() : reviewJson()),
        server: FakeHttp()..beforeFetch = (o) => o.path == '/review-advice' && o.queryParameters['period'] == '2026-12' ? slow.future : Future.value(),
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
      Object review(RequestOptions o) => o.queryParameters['period'] == '2026-11' ? november() : reviewJson();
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

      expect(chat.sent.map((m) => m.context), [const ChatContext.review('2026-12'), const ChatContext.review('2026-11')]);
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
      expect(chat.sent.single.context, const ChatContext.review('2026-11'));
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
      expect(sent['context'], {'type': 'review', 'period': '2026-12'});
      expect(sent['entry'], 'review_inline');
      expect(reviewCalls(server), [null, '2026-12']);
      expect(find.text('月目标 · 到 12月25日 · 一直没空'), findsOneWidget);
      expect(find.textContaining('个还没确认'), findsNothing);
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
          : o.queryParameters['period'] == '2026-12'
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
              reviewGoalJson('$i', '每周跑步两次' * 10, outcome, level: const [1, 5, 2, 3][i], note: outcome == 'missed' ? '加班太多' * 50 : null, split: false),
          ]
          ..['goalCounts'] = {'total': 25, 'achieved': 1, 'unconfirmed': 21}
          ..['overdueGoals'] = [reviewGoalJson('8', '之前的' * 10, 'unconfirmed')]
          ..['overdueCount'] = 1
          ..['laterGoals'] = [reviewGoalJson('9', '以后的' * 10, 'ongoing')]
          ..['laterCount'] = 30),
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
