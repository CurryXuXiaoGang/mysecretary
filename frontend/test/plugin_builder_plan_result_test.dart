import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/models/recipe_plan_draft.dart';
import 'package:mysecretary/pages/chat/widgets/message_bubble.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/builder_controller.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/builder_flow.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/result_step.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/builder_fixtures.dart';
import 'support/builder_host.dart';
import 'support/chart_fixtures.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

// 有练习计划的插件，最后一步"建好以后是这样"。
// POST /plugins/mine/preview 的返回是假的，照接口写；句子和后端 plan-summary.ts、plan-pages.ts 会给的一样，
// 是 2026-12-30（星期三）白天看的

List<Map<String, dynamic>> _texts(List<String> lines) => [for (final text in lines) {'type': 'text', 'text': text}];

/// 想开始的时候
final _start = {
  'zh': {
    'type': 'plan', 'say': '开始练俯卧撑',
    'reply': '从"打基础"开始：跪姿俯卧撑，周一、周三、周五 19:30，每次 20 分钟。先排 30 天，共 13 次。这样排可以吗？',
    'card': {
      'title': '俯卧撑',
      'blocks': _texts(['周一、周三、周五 19:30，每次 20 分钟', '从第 1 段"打基础"开始', '先排 30 天：13 次，第一次是今天', '一共 12 周，到 2027年3月23日']),
    },
    'agree': '行', 'done': '排好了，第一次是今晚 19:30。', 'task': {'title': '跪姿俯卧撑', 'time': '19:30-19:50'},
  },
  'en': {
    'type': 'plan', 'say': 'Start Push-ups',
    'reply': 'Start with "Basics": Knee push-ups, on Mon, Wed and Fri at 19:30, 20 min each. 13 in the first 30 days. Does this work?',
    'card': {
      'title': 'Push-ups',
      'blocks': _texts(['Practice on Mon, Wed and Fri at 19:30, 20 min each', 'Starts with part 1, "Basics"', 'First 30 days: 13, starting today', 'Weeks in all: 12, until Mar 23, 2027']),
    },
    'agree': 'Yes', 'done': "You're all set. The first one is tonight at 19:30.", 'task': {'title': 'Knee push-ups', 'time': '19:30-19:50'},
  },
};

/// 晚上九点以后才看，第一次练习是后天：时间前面带日期
Map<String, dynamic> _later(String language, String title) => {
      ..._start[language]!,
      'done': language == 'zh' ? '排好了，第一次是1月1日 19:30。' : "You're all set. The first one is Jan 1 at 19:30.",
      'task': {'title': title, 'time': _laterTime[language]},
    };
const _laterTime = {'zh': '2027年1月1日 19:30-19:50', 'en': 'Jan 1, 2027 19:30-19:50'};

/// 点开插件看到的每一段
final _stages = {
  'zh': {
    'type': 'card_list',
    'items': [
      {'title': '第 1–4 周 · 打基础', 'body': '跪姿俯卧撑，每周 3 次，每次 20 分钟\n练到：一次能做 15 个跪姿的'},
      {'title': '第 5–8 周 · 上强度', 'body': '标准俯卧撑，每周 3 次，每次 20 分钟\n平板支撑，每周 1 次，每次 5 分钟\n练到：一次能做 12 个'},
      {'title': '第 9–12 周 · 冲目标', 'body': '递增组，每周 3 次，每次 20 分钟\n练到：一次能做 25 个'},
    ],
  },
  'en': {
    'type': 'card_list',
    'items': [
      {'title': 'Weeks 1–4 · Basics', 'body': 'Knee push-ups, 3× a week, 20 min\nGoal: 15 in a row'},
      {'title': 'Weeks 5–8 · Build up', 'body': 'Standard push-ups, 3× a week, 20 min\nGoal: 12 in a row'},
      {'title': 'Weeks 9–12 · Go for it', 'body': 'Ladder sets, 3× a week, 20 min\nGoal: 25 in a row'},
    ],
  },
};

void main() {
  RecipeDraft pushups(String language) => language == 'zh'
      ? RecipeDraft(name: '俯卧撑', glyph: '俯', color: '#DB2777', intro: '一共 12 周，每周 3 次', plan: PlanDraft.fromJson(planJson()))
      : RecipeDraft(
          name: 'Push-ups', glyph: 'P', color: '#DB2777', intro: '4 weeks, 3× a week',
          plan: PlanDraft(start: 'Start Push-ups', stages: [
            PlanStageDraft(name: 'Basics', outcome: '15 in a row', practices: [PracticeDraft(title: 'Knee push-ups')]),
          ]),
        );

  /// 编辑已经建好的插件，走到最后一步。缺省是只有计划的俯卧撑；start 是想开始的时候，page 是点开插件那一块
  Future<FakeHttp> open(
    WidgetTester tester, {
    String language = 'zh',
    RecipeDraft? draft,
    Map<String, dynamic>? start,
    List<Object>? page,
    ThemeData? theme,
  }) async {
    SharedPreferences.setMockInitialValues({}); // "更多设置"里的到点提醒要读
    final http = await pumpBuilder(
      tester,
      pluginId: 'u-abc12345',
      language: language,
      theme: theme,
      answer: (method, path) => switch ((method, path)) {
        ('GET', '/plugins/mine/u-abc12345') => {
            'id': 'u-abc12345', 'needsFix': false, 'hasRecords': false,
            'package': {'language': language, ...(draft ?? pushups(language)).toJson()},
          },
        (_, '/plugins/mine/preview') => {
            'scenes': [start ?? _start[language], {'type': 'page', 'blocks': page ?? [_stages[language]!]}],
          },
        _ => null,
      },
    );
    // 混着搭过的直接打开"更多设置"
    final next = language == 'en' ? 'Next' : draft == null ? '下一步' : '改好了';
    await tapText(tester, next);
    return http;
  }

  void expectInOrder(WidgetTester tester, List<String> texts) {
    expect([for (final text in texts) if (find.text(text).evaluate().isEmpty) text], isEmpty, reason: '这几句没看到');
    final tops = [for (final text in texts) tester.getTopLeft(find.text(text).first).dy];
    expect(tops, [...tops]..sort(), reason: texts.join(' → '));
  }

  testWidgets('Scenario 最后一步看得到怎么开始：说一句、给看怎么排、说行、排好了和第一次练习；不建任何任务', (tester) async {
    final http = await open(tester);
    expect(find.text('4/4'), findsOneWidget);
    const reply = '从"打基础"开始：跪姿俯卧撑，周一、周三、周五 19:30，每次 20 分钟。先排 30 天，共 13 次。这样排可以吗？';
    const done = '排好了，第一次是今晚 19:30。';
    expectInOrder(tester, [
      '想开始的时候', '开始练俯卧撑', reply,
      '周一、周三、周五 19:30，每次 20 分钟', '从第 1 段"打基础"开始', '先排 30 天：13 次，第一次是今天', '一共 12 周，到 2027年3月23日',
      '行', done, '跪姿俯卧撑', '说行之前不会建任务，后面几周夜里接着排', '点开插件时',
    ]);
    expect(find.text('19:30-19:50'), findsOneWidget);
    final middle = tester.getSize(find.byType(Scaffold).last).width / 2;
    for (final said in ['开始练俯卧撑', '行']) {
      expect(tester.getTopLeft(find.text(said)).dx, greaterThan(middle), reason: '用户说的在右边：$said');
    }
    for (final answer in [reply, done]) {
      expect(tester.getTopLeft(find.text(answer)).dx, lessThan(middle), reason: '秘书说的在左边：$answer');
    }
    expect([for (final r in http.requests) if (r.method != 'GET') '${r.method} ${r.path}'], ['POST /plugins/mine/preview']);
  });

  testWidgets('第一次练习写在"排好了"那个气泡里，样子和聊天里的任务那一行一样', (tester) async {
    Finder boxOf(String text) => find.ancestor(of: find.text(text), matching: find.byType(Container)).first;
    /// 那一行的底色和竖线，任务名和时间的字
    List<Object?> lookOf(String title, String time) => [
          tester.widget<Container>(boxOf(title)).decoration,
          tester.widget<Text>(find.text(title)).style,
          tester.widget<Text>(find.text(time)).style,
        ];
    await open(tester);
    expect(find.text('跪姿俯卧撑'), findsOneWidget);
    expect(find.descendant(of: boxOf('排好了，第一次是今晚 19:30。'), matching: find.text('跪姿俯卧撑')), findsOneWidget);
    final here = lookOf('跪姿俯卧撑', '19:30-19:50');

    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(ProviderScope(
      overrides: [pluginsProvider.overrideWith((ref) => FakePlugins())],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: MessageBubble(
            message: ChatMessage(
              id: '1', userId: 'u', role: 2, content: '排好了，第一次是今晚 19:30。\n· 跪姿俯卧撑 · 19:30-19:50', inputType: 1,
              isProactiveGreeting: false, countedInQuota: false, createdAt: DateTime(2026, 12, 30),
            ),
          ),
        ),
      ),
    ));
    expect(here, lookOf('跪姿俯卧撑', '19:30-19:50'));
  });

  group('第一次练习不是今天，时间带日期', () {
    /// 时间旁边只剩 [room] 宽时，任务名和时间画在哪。测试字体每个字符都是正方形，再加 0.25 的字距，屏幕要多宽按字数算
    Future<(Rect, Rect)> place(WidgetTester tester, String language, String title, {required double room}) async {
      final time = _laterTime[language]!;
      // 页面左右各 20，气泡占 0.88，气泡和任务那一行自己的边一共 53，任务名和时间隔 8
      tester.view
        ..physicalSize = Size((13.25 * time.length + 8 + room + 53) / 0.88 + 40, 1600)
        ..devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await open(tester, language: language, start: _later(language, title));
      expect(tester.takeException(), isNull);
      return (tester.getRect(find.text(title)), tester.getRect(find.text(time)));
    }

    testWidgets('英文：时间旁边放不下最长的那个词，时间就写到下面，单词不从中间断开', (tester) async {
      const title = 'Handstand push-ups';
      for (final (room, beside) in [(120.0, false), (140.0, true)]) {
        final (name, time) = await place(tester, 'en', title, room: room); // Handstand 宽 137.25
        final text = tester.renderObject<RenderParagraph>(find.text(title));
        final broken = [
          for (final word in RegExp('[A-Za-z]+').allMatches(title))
            if (text.getBoxesForSelection(TextSelection(baseOffset: word.start, extentOffset: word.end)).length > 1) word[0],
        ];
        expect(broken, isEmpty, reason: '旁边剩 $room');
        expect(time.left > name.right, beside, reason: '旁边剩 $room');
        expect(time.top >= name.bottom, !beside, reason: '旁边剩 $room');
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('中文：旁边放得下两个字就还在旁边、任务名自己折行，放不下才写到下面', (tester) async {
      for (final (room, beside) in [(25.0, false), (35.0, true)]) {
        final (name, time) = await place(tester, 'zh', '跪姿俯卧撑', room: room);
        expect(time.left > name.right, beside, reason: '旁边剩 $room');
        expect(time.top >= name.bottom, !beside, reason: '旁边剩 $room');
        await tester.pumpWidget(const SizedBox());
      }
    });
  });

  testWidgets('点开插件时：一段一项，标题下面写着练什么、练到什么程度', (tester) async {
    await open(tester);
    expectInOrder(tester, [
      '点开插件时',
      '第 1–4 周 · 打基础', '跪姿俯卧撑，每周 3 次，每次 20 分钟', '练到：一次能做 15 个跪姿的',
      '第 5–8 周 · 上强度', '标准俯卧撑，每周 3 次，每次 20 分钟', '平板支撑，每周 1 次，每次 5 分钟', '练到：一次能做 12 个',
      '第 9–12 周 · 冲目标', '递增组，每周 3 次，每次 20 分钟', '练到：一次能做 25 个',
      '点聊天页左上角的按钮，再点"俯卧撑"',
    ]);
  });

  testWidgets('给记录插件加了计划：点开插件那块先是每一段，再是图和记录，和真的插件页顺序一样', (tester) async {
    final weight = exampleOf(PurposeKind.log, 'weight').start()..plan = PlanDraft.fromJson(planJson());
    await open(tester, draft: weight, page: [
      _stages['zh']!,
      {'type': 'chart', ...weightJson},
      {'type': 'card_list', 'items': [{'title': '体重 62.5公斤', 'meta': '2026-12-30'}, {'title': '体重 62.8公斤', 'meta': '2026-12-29'}]},
    ]);
    final chart = tester.getRect(find.byType(PluginChartView));
    expect(find.text('练到：一次能做 25 个'), findsOneWidget);
    expect(tester.getRect(find.text('练到：一次能做 25 个')).bottom, lessThan(chart.top));
    expect(tester.getRect(find.text('体重 62.5公斤')).top, greaterThan(chart.bottom));
    expect(tester.getCenter(find.text('12-30')).dy, tester.getCenter(find.text('体重 62.5公斤')).dy, reason: '记录的日期还在同一行右边');
    // 线只画在两条之间：图和它下面的第一条是一起的，中间没有
    final card = find.ancestor(of: find.byType(PluginChartView), matching: find.byType(Card));
    final lines = find.descendant(of: card, matching: find.byType(Divider)).evaluate();
    expect(lines, hasLength(4), reason: '三段之间两条，图上面一条，两条记录之间一条');
  });

  testWidgets('起草好以后又加了一项"让 AI 写"：用户说的那句后面不接"想练什么"那段话', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()
      ..bodyOf = (options) => switch (options.path) {
            '/plugins/mine/plan-draft' => {'name': '俯卧撑', ...planJson()},
            _ => {
                'scenes': [
                  _start['zh'],
                  {
                    'type': 'chat', 'say': '给我写句打气的话', 'reply': '写好了', 'ai': true,
                    'card': {'title': '俯卧撑', 'blocks': [{'type': 'text', 'text': '（AI 会按你的要求写在这里）', 'copyable': true}]},
                  },
                ],
              },
          });
    final info = builderInfo();
    final c = BuilderController(info, 'zh')..choose(info.purposes.firstWhere((p) => p.kind == PurposeKind.practice));
    addTearDown(c.dispose);
    await tester.pumpWidget(ProviderScope(
      child: testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: SingleChildScrollView(
            child: ListenableBuilder(
              listenable: c,
              builder: (_, __) => c.step == BuilderStep.result ? ResultStep(c) : const SizedBox.shrink(),
            ),
          ),
        ),
      ),
    ));
    expect(c.wish, startsWith('12 周练好俯卧撑'));
    unawaited(c.draftPlan());
    await tester.pumpAndSettle();
    c
      ..next()
      ..openMore()
      ..edit((d) => d.abilities.add(RecipeAbilityDraft(action: RecipeAction.askModel, example: '给我写句打气的话', prompt: '一句话，别太长')))
      ..next();
    await tester.pumpAndSettle();
    expect(find.text('写好了'), findsOneWidget);
    expect(find.text('给我写句打气的话'), findsOneWidget);
    expect(find.textContaining('现在一次只能做 5 个'), findsNothing);
  });

  for (final (language, scale) in [('zh', 2.0), ('en', 1.3)]) {
    for (final theme in [AppTheme.light, AppTheme.dark]) {
      testWidgets('小屏加大字号也放得下（$language，$scale 倍，${theme.brightness.name}）', (tester) async {
        tester.view
          ..physicalSize = const Size(320, 568)
          ..devicePixelRatio = 1;
        tester.platformDispatcher.textScaleFactorTestValue = scale;
        addTearDown(tester.view.reset);
        addTearDown(tester.platformDispatcher.clearAllTestValues);
        await open(tester, language: language, theme: theme, start: _later(language, language == 'zh' ? '跪姿俯卧撑' : 'Knee push-ups'));
        expect(find.text(_laterTime[language]!), findsOneWidget);
        expect(tester.takeException(), isNull);
        if (language == 'en') expectNoCjk(tester);
      });
    }
  }
}
