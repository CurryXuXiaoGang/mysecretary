import 'dart:async';
import 'package:dio/dio.dart' show RequestOptions;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/builder_fixtures.dart';
import 'support/builder_host.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';

// 按周练习的界面：写一句让 AI 起草、一段一段地改、"更多设置"里的计划。
// 请求发什么、草稿怎么变、每条检查在 plugin_builder_provider_test.dart 和 plugin_builder_flow_test.dart

const _draft = '让 AI 起草计划（约 1 点）';
const _redraft = '重新起草（约 1 点），会换掉现在这份';
const _drafting = '正在起草，要等一会儿…';
const _own = '也可以自己一项一项写';
const _failed = '这次没起草出来，没有扣点。可以再试一次，或者自己写';
const _addStage = '＋ 再加一段（最多 6 段）';
const _addPractice = '＋ 再加一项练习（最多 3 项）';
const _addPlan = '＋ 加一份练习计划';
const _removePlan = '不要这份计划';
const _byAi = '这是 AI 写的草稿，改成适合你的。量力而行，有伤病先问医生';
const _byMe = '量力而行，有伤病先问医生';
const _edited = '已经排好的练习不变，以后新排的用新的计划。练完的段也留着，删了后面的会提前。想马上都换成新的，对秘书说"重新排一下俯卧撑"';

/// AI 起草回来的一份英文计划
Map<String, dynamic> get _guitar => {
      'name': 'Guitar', 'start': 'Start guitar',
      'stages': [
        {'name': 'First chords', 'weeks': 1, 'outcome': 'Switch between G and C', 'practices': [{'title': 'Chord changes', 'timesPerWeek': 3, 'minutes': 30}]},
        {'name': 'First song', 'weeks': 3, 'outcome': 'Play one song', 'practices': [{'title': 'Song practice', 'timesPerWeek': 3, 'minutes': 30, 'howTo': 'Slowly at first'}]},
      ],
    };

Finder _at(String key) => find.byKey(ValueKey(key));

String _textAt(WidgetTester tester, String key) => tester.widget<TextField>(_at(key)).controller!.text;

Future<void> _write(WidgetTester tester, String key, String text) async {
  await tester.ensureVisible(_at(key));
  await tester.enterText(_at(key), text);
  await tester.pumpAndSettle();
}

/// 双击只算一次：加、删、展开、收起以后，过了这么久再点才算
const _halfSecond = Duration(milliseconds: 500);

/// 等半秒再点，和人点得一样慢
Future<void> _tap(WidgetTester tester, String text) async {
  await tester.pump(_halfSecond);
  await tapText(tester, text);
}

Future<void> _tapAt(WidgetTester tester, String key) async {
  await tester.pump(_halfSecond);
  await tester.ensureVisible(_at(key));
  await tester.pumpAndSettle();
  await tester.tap(_at(key));
  await tester.pumpAndSettle();
}

DropdownButton<int> _menuAt(WidgetTester tester, String key) => tester.widget<DropdownButton<int>>(_at(key));

/// 收起的每一段写着什么
List<String> _titles(WidgetTester tester) => [
      for (final text in tester.widgetList<Text>(find.textContaining(RegExp(r'^第 [\d–]+ 周 · ')))) text.data!,
    ];

List<RequestOptions> _asked(FakeHttp http) => [for (final r in http.requests) if (r.path == '/plugins/mine/plan-draft') r];

/// 之后的起草都没成，后端说了原因
void _refuse(FakeHttp http, int status, String message) {
  final good = http.bodyOf!;
  http
    ..statusOf = ((r) => r.path == '/plugins/mine/plan-draft' ? status : 200)
    ..bodyOf = (r) => r.path == '/plugins/mine/plan-draft' ? {'message': message} : good(r);
}

/// 新建，选了按周练习，在"想练什么"那一步。written 是起草写好的那份
Future<FakeHttp> _open(WidgetTester tester, {Map<String, dynamic>? written, String language = 'zh', ThemeData? theme}) async {
  final http = await pumpBuilder(tester, language: language, theme: theme, answer: (_, path) => switch (path) {
        '/plugins/mine/plan-draft' => written ?? {'name': '俯卧撑', ...planJson()},
        '/plugins/mine' => {'id': 'u-abc12345'},
        _ => null,
      });
  await _tap(tester, language == 'zh' ? '按周练习' : 'Weekly practice');
  return http;
}

/// 起草好，在"看看这份计划"那一步
Future<FakeHttp> _openDrafted(WidgetTester tester, {Map<String, dynamic>? written}) async {
  final http = await _open(tester, written: written);
  await _tap(tester, _draft);
  return http;
}

/// 俯卧撑计划，change 是和只有计划时不一样的几处
Map<String, dynamic> _package([Map<String, dynamic> change = const {}]) => {
      'version': 1, 'language': 'zh', 'name': '俯卧撑', 'icon': {'glyph': '俯', 'color': '#DB2777'}, 'intro': '一共 12 周，每周 3 次',
      'abilities': <Object>[], 'plan': planJson(), ...change,
    };

/// 又有计划、又记个数的：编辑时直接打开"更多设置"
Map<String, dynamic> get _mixed => _package({
      'intro': '练俯卧撑，顺手记个数',
      'record': {'fields': [{'key': 'f1', 'label': '个数', 'type': 'number', 'unit': '个'}]},
      'abilities': [{'action': 'add_record', 'example': '今天做了 12 个'}],
    });

/// 打开编辑页
Future<FakeHttp> _edit(WidgetTester tester, Map<String, dynamic> package) => pumpBuilder(
      tester,
      pluginId: 'u-abc12345',
      answer: (method, path) => method == 'GET' && path == '/plugins/mine/u-abc12345'
          ? {'id': 'u-abc12345', 'package': package, 'needsFix': false, 'hasRecords': false}
          : null,
    );

Map<String, dynamic> _saved(FakeHttp http) =>
    http.requests.lastWhere((r) => r.path.startsWith('/plugins/mine') && r.method != 'GET' && !r.path.endsWith('/preview')).data as Map<String, dynamic>;

void _screen(WidgetTester tester, Size size, double scale) {
  tester.view
    ..physicalSize = size
    ..devicePixelRatio = 1;
  tester.platformDispatcher.textScaleFactorTestValue = scale;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearAllTestValues);
}

void main() {
  group('想练什么', () {
    testWidgets('点一个例子就填好那段话，各自改过的都留着；"自己写"空着，写了才能起草', (tester) async {
      await _open(tester);
      expect(find.text('按周练习'), findsOneWidget);
      expect(find.text('2/4'), findsOneWidget);
      expect(find.text('你想练什么？'), findsOneWidget);
      expect(find.text('点一个现成的，改改就行'), findsOneWidget);
      expect(find.text('想练什么、现在什么水平、一周能练几次'), findsOneWidget);
      expect(_textAt(tester, 'input-wish'), '12 周练好俯卧撑。现在一次只能做 5 个，每周能练 3 次，每次 20 分钟');
      expect([enabled(tester, _draft), enabled(tester, '下一步')], [true, false]);
      expect(find.text('还差：让 AI 起草，或者自己写'), findsOneWidget);

      await _write(tester, 'input-wish', '4 周练好俯卧撑');
      await _tap(tester, '跑步');
      expect(_textAt(tester, 'input-wish'), startsWith('8 周能连续跑 5 公里'));
      await _tap(tester, '背单词');
      expect(_textAt(tester, 'input-wish'), startsWith('10 周背完四级词汇'));
      await _tap(tester, '自己写');
      expect(_textAt(tester, 'input-wish'), '');
      expect([enabled(tester, _draft), enabled(tester, _own)], [false, true]);
      await _write(tester, 'input-wish', '学会吉他');
      expect(enabled(tester, _draft), isTrue);
      await _tap(tester, '俯卧撑');
      expect(_textAt(tester, 'input-wish'), '4 周练好俯卧撑');
    });

    testWidgets('Scenario 一句话起草：写好就进第 3 步，名字和三段都填好，都收着；没有存任何东西', (tester) async {
      final http = await _openDrafted(tester);
      expect(find.text('看看这份计划'), findsOneWidget);
      expect(find.text('3/4'), findsOneWidget);
      expect(textOf(tester, '名字'), '俯卧撑');
      expect(_titles(tester), ['第 1–4 周 · 打基础', '第 5–8 周 · 上强度', '第 9–12 周 · 冲目标']);
      expect(textOf(tester, '想开始时，说'), '开始练俯卧撑');
      expect(enabled(tester, '下一步'), isTrue);
      expect(http.requests.where((r) => r.method != 'GET').map((r) => r.path), ['/plugins/mine/plan-draft']);
    });

    testWidgets('Scenario 按周练习一共四步：起草好什么都不改，一路点到保存，去这个插件的详情页', (tester) async {
      final http = await _openDrafted(tester);
      await _tap(tester, '下一步');
      expect(find.text('4/4'), findsOneWidget);
      await _tap(tester, '保存');
      expect(find.text('DETAIL u-abc12345'), findsOneWidget);
      expect(_saved(http), {'language': 'zh', ..._package()..remove('version')});
    });

    testWidgets('正在起草：起草和"自己写"都点不了，也不催还差什么；那段话还能改，连着点两下只起草一次', (tester) async {
      final http = await _open(tester);
      final written = Completer<void>();
      http.beforeFetch = (_) => written.future;
      await tester.tap(find.text(_draft));
      await tester.tap(find.text(_draft));
      await tester.pump();
      expect([for (final button in [_drafting, _own, '下一步', '上一步']) enabled(tester, button)], [false, false, false, true]);
      expect(find.textContaining('还差'), findsNothing);
      await tester.enterText(_at('input-wish'), '4 周练好俯卧撑');
      await tester.pump();
      expect(_textAt(tester, 'input-wish'), '4 周练好俯卧撑');

      written.complete();
      await tester.pumpAndSettle();
      expect(_asked(http), hasLength(1));
      expect(find.text('3/4'), findsOneWidget);
    });

    testWidgets('正在起草时去看别的例子：那边照样能用；写好的放回原来那个例子，不把人带走', (tester) async {
      final http = await _open(tester);
      final written = Completer<void>();
      http.beforeFetch = (_) => written.future;
      await tester.tap(find.text(_draft));
      await tester.pump();
      await _tap(tester, '跑步');
      expect(_textAt(tester, 'input-wish'), startsWith('8 周能连续跑 5 公里'));
      expect([enabled(tester, _draft), enabled(tester, _own)], [true, true]);
      expect(find.text('还差：让 AI 起草，或者自己写'), findsOneWidget);
      await _tap(tester, '俯卧撑');
      expect(enabled(tester, _drafting), isFalse, reason: '点回来还在写');
      await _tap(tester, '跑步');

      written.complete();
      await tester.pumpAndSettle();
      expect(find.text('2/4'), findsOneWidget);
      expect(_textAt(tester, 'input-wish'), startsWith('8 周能连续跑 5 公里'));
      expect(enabled(tester, _draft), isTrue, reason: '跑步还没有计划');
      await _tap(tester, '俯卧撑');
      expect(enabled(tester, _redraft), isTrue);
      await _tap(tester, '下一步');
      expect(_titles(tester), ['第 1–4 周 · 打基础', '第 5–8 周 · 上强度', '第 9–12 周 · 冲目标']);
    });

    for (final (name, status, reason) in [
      ('点数不够', 402, '点数不够，充值后才能让 AI 写'),
      ('没起草出来', 502, _failed),
    ]) {
      testWidgets('Scenario $name：写明原因，那段话还在，改了就不再显示；能再试，也能自己写', (tester) async {
        final http = await _open(tester);
        _refuse(http, status, reason);
        await _write(tester, 'input-wish', '跑 5 公里');
        await _tap(tester, _draft);
        expect(find.text(reason), findsOneWidget);
        expect(tester.getTopLeft(find.text(reason)).dy, inExclusiveRange(tester.getBottomLeft(_at('input-wish')).dy, tester.getTopLeft(find.text(_draft)).dy),
            reason: '写在那段话和按钮中间');
        expect(_textAt(tester, 'input-wish'), '跑 5 公里');
        expect([enabled(tester, _draft), enabled(tester, '下一步')], [true, false]);
        await _write(tester, 'input-wish', '跑 10 公里');
        expect(find.text(reason), findsNothing);
        await _tap(tester, _draft);
        expect(find.text(reason), findsOneWidget);
        await _tap(tester, _own);
        expect(find.text('3/4'), findsOneWidget);
        expect(_asked(http), hasLength(2));
      });
    }

    testWidgets('起草好以后去看别的例子：那边还没有计划，点回来刚才那份还在', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, '上一步');
      await _tap(tester, '跑步');
      expect([enabled(tester, _draft), enabled(tester, _own), enabled(tester, '下一步')], [true, true, false]);
      await _tap(tester, '俯卧撑');
      expect([enabled(tester, _redraft), enabled(tester, '下一步')], [true, true]);
    });

    testWidgets('拼音还没选好字就点了别的例子：换成那个例子的话，没选好的字不会跟过去', (tester) async {
      await _open(tester);
      await tester.tap(_at('input-wish'));
      await tester.pump();
      tester.testTextInput.updateEditingValue(const TextEditingValue(
        text: 'fu', selection: TextSelection.collapsed(offset: 2), composing: TextRange(start: 0, end: 2),
      ));
      await tester.pumpAndSettle();
      await _tap(tester, '跑步');
      expect(_textAt(tester, 'input-wish'), startsWith('8 周能连续跑 5 公里'));
    });

    testWidgets('那段话超过 300 个字：当场在下面标红，不能起草；刚好 300 个可以', (tester) async {
      await _open(tester);
      await _write(tester, 'input-wish', '字' * 301);
      expect(find.text('最多 300 个字'), findsOneWidget);
      expect([enabled(tester, _draft), enabled(tester, _own)], [false, true]);
      await _write(tester, 'input-wish', ' ${'字' * 300}\n');
      expect(find.text('最多 300 个字'), findsNothing);
      expect(enabled(tester, _draft), isTrue);
    });

    for (final (how, leave) in <(String, Future<void> Function(WidgetTester))>[
      ('点上一步', (tester) => _tap(tester, '上一步')),
      ('手机的返回', (tester) async {
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
      }),
      ('离开这一页', (tester) => tester.pumpWidget(const SizedBox())),
    ]) {
      testWidgets('Scenario 起草到一半走开（$how）：请求断开，晚到的不用', (tester) async {
        final http = await _open(tester);
        late RequestOptions asked;
        final written = Completer<void>();
        http.beforeFetch = (options) {
          asked = options;
          return written.future;
        };
        await tester.tap(find.text(_draft));
        await tester.pump(const Duration(milliseconds: 100));
        expect(asked.cancelToken!.isCancelled, isFalse);
        await leave(tester);
        expect(asked.cancelToken!.isCancelled, isTrue);
        written.complete();
        await tester.pump(const Duration(milliseconds: 100));
        expect(tester.takeException(), isNull);
        expect(find.text('3/4'), findsNothing);
      });
    }

    testWidgets('起草到一半退回第一步、再进来：那段话还在，不说没起草出来，能再起草', (tester) async {
      final http = await _open(tester);
      final written = Completer<void>();
      http.beforeFetch = (_) => written.future;
      await _write(tester, 'input-wish', '跑 5 公里');
      await tester.tap(find.text(_draft));
      await tester.pump();
      await _tap(tester, '上一步');
      written.complete();
      await _tap(tester, '按周练习');
      expect(_textAt(tester, 'input-wish'), '跑 5 公里');
      expect(find.text(_failed), findsNothing);
      await _tap(tester, _draft);
      expect(find.text('3/4'), findsOneWidget);
    });

    testWidgets('Scenario 已经有一份再起草：按钮写明会换掉，不再有"自己写"，不起草也能往下走；没起草出来时原来那份还在', (tester) async {
      final http = await _openDrafted(tester);
      await _tap(tester, '上一步');
      expect(find.text('2/4'), findsOneWidget);
      expect(find.text(_draft), findsNothing);
      expect(find.text(_own), findsNothing);
      expect([enabled(tester, _redraft), enabled(tester, '下一步')], [true, true]);

      await _write(tester, 'input-wish', '学会吉他');
      final good = http.bodyOf!;
      _refuse(http, 502, _failed);
      await _tap(tester, _redraft);
      expect(find.text(_failed), findsOneWidget);
      await _tap(tester, '下一步');
      expect(_titles(tester), ['第 1–4 周 · 打基础', '第 5–8 周 · 上强度', '第 9–12 周 · 冲目标']);

      await _tap(tester, '上一步');
      http
        ..statusOf = ((_) => 200)
        ..bodyOf = (r) => r.path == '/plugins/mine/plan-draft'
            ? {'name': '吉他', 'start': '开始练吉他', 'stages': [
                {'name': '和弦', 'weeks': 1, 'outcome': '换得过来', 'practices': [{'title': '换和弦', 'timesPerWeek': 2, 'minutes': 30}]},
              ]}
            : good(r);
      await _tap(tester, _redraft);
      expect([textOf(tester, '名字'), textOf(tester, '想开始时，说')], ['吉他', '开始练吉他']);
      expect(_titles(tester), ['第 1 周 · 和弦'], reason: '只有一周的不写成"第 1–1 周"');
      expect(find.text('一共 1 周，每周 2 次'), findsOneWidget);
    });
  });

  group('一段一段地改', () {
    /// 收起那张卡，再看它写着什么
    Future<void> collapse(WidgetTester tester) => _tap(tester, '收起');

    testWidgets('依次是名字、图标和简介、每一段、说明、想开始时怎么说；收起的写着每项练习和练到什么程度', (tester) async {
      await _openDrafted(tester);
      final lines = [
        '名字', '一共 12 周，每周 3 次',
        '第 1–4 周 · 打基础', '跪姿俯卧撑，每周 3 次，每次 20 分钟', '练到：一次能做 15 个跪姿的',
        '第 5–8 周 · 上强度', '标准俯卧撑，每周 3 次，每次 20 分钟', '练到：一次能做 12 个',
        '第 9–12 周 · 冲目标', '递增组，每周 3 次，每次 20 分钟', '练到：一次能做 25 个',
        _addStage, _byAi, '想开始时，说',
      ];
      final tops = [for (final line in lines) tester.getTopLeft(find.text(line)).dy];
      expect(tops, [...tops]..sort());
      expect(_at('stage-0-name'), findsNothing);
    });

    testWidgets('Scenario 点哪段改哪段：在原处展开，每一项都能改；只有这一段变，别的不变', (tester) async {
      final http = await _openDrafted(tester);
      await _tap(tester, '第 5–8 周 · 上强度');
      expect(find.text('第 5–8 周'), findsOneWidget);
      expect(_titles(tester), ['第 1–4 周 · 打基础', '第 9–12 周 · 冲目标']);
      expect([for (final key in ['name', 'practice-0-title', 'practice-0-how', 'outcome']) _textAt(tester, 'stage-1-$key')],
          ['上强度', '标准俯卧撑', '', '一次能做 12 个']);
      expect([for (final key in ['weeks', 'practice-0-times', 'practice-0-minutes']) _menuAt(tester, 'stage-1-$key').value], [4, 3, 20]);

      await choose(tester, 'stage-1-practice-0-times', '每周 4 次');
      await collapse(tester);
      expect(find.text('标准俯卧撑，每周 4 次，每次 20 分钟'), findsOneWidget);
      expect(find.text('跪姿俯卧撑，每周 3 次，每次 20 分钟'), findsOneWidget);
      expect(find.text('递增组，每周 3 次，每次 20 分钟'), findsOneWidget);
      expect(find.text('一共 12 周，每周 3–4 次'), findsOneWidget);

      await _tap(tester, '第 5–8 周 · 上强度');
      await _write(tester, 'stage-1-name', '加量');
      await _write(tester, 'stage-1-practice-0-title', '宽距俯卧撑');
      await _write(tester, 'stage-1-practice-0-how', '手比肩宽');
      await choose(tester, 'stage-1-practice-0-minutes', '每次 25 分钟');
      await _write(tester, 'stage-1-outcome', '一次能做 10 个');
      await _tap(tester, '下一步');
      await _tap(tester, '保存');
      final stages = [...planJson()['stages'] as List];
      stages[1] = {
        'name': '加量', 'weeks': 4, 'outcome': '一次能做 10 个',
        'practices': [{'title': '宽距俯卧撑', 'timesPerWeek': 4, 'minutes': 25, 'howTo': '手比肩宽'}],
      };
      expect(_saved(http)['plan'], {'start': '开始练俯卧撑', 'stages': stages});
    });

    testWidgets('Scenario 改短一段：后面每一段的第几周和简介都跟着变', (tester) async {
      await _openDrafted(tester);
      expect(find.text('一共 12 周，每周 3 次'), findsOneWidget);
      await _tap(tester, '第 1–4 周 · 打基础');
      await choose(tester, 'stage-0-weeks', '2 周');
      expect(find.text('第 1–2 周'), findsOneWidget);
      await collapse(tester);
      expect(_titles(tester), ['第 1–2 周 · 打基础', '第 3–6 周 · 上强度', '第 7–10 周 · 冲目标']);
      expect(find.text('一共 10 周，每周 3 次'), findsOneWidget);
    });

    testWidgets('Scenario 一周排不下：两项加起来 8 次，这张卡上说明，下一步点不了；改少了就好', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, '第 5–8 周 · 上强度');
      await _tap(tester, _addPractice);
      await _write(tester, 'stage-1-practice-1-title', '平板支撑');
      expect(enabled(tester, '下一步'), isTrue);
      await choose(tester, 'stage-1-practice-0-times', '每周 5 次');
      const tooOften = '一周最多练 7 次';
      expect(find.descendant(of: find.ancestor(of: _at('stage-1-name'), matching: find.byType(Card)), matching: find.text(tooOften)), findsOneWidget);
      expect(find.text(tooOften), findsOneWidget, reason: '只写在这张卡上');
      expect(enabled(tester, '下一步'), isFalse);
      await choose(tester, 'stage-1-practice-1-times', '每周 2 次');
      await choose(tester, 'stage-1-practice-1-minutes', '每次 10 分钟');
      expect(find.text(tooOften), findsNothing);
      expect(enabled(tester, '下一步'), isTrue);
      await collapse(tester);
      expect(find.text('标准俯卧撑，每周 5 次，每次 20 分钟'), findsOneWidget);
      expect(find.text('平板支撑，每周 2 次，每次 10 分钟'), findsOneWidget);
    });

    testWidgets('Scenario 自己写：只有空的一段，已经展开；写好名字，说法就好了；一路点到保存，没有起草过', (tester) async {
      final http = await _open(tester);
      await _tap(tester, _own);
      expect(find.text('3/4'), findsOneWidget);
      expect(find.text('第 1–4 周'), findsOneWidget);
      expect(find.text('还差：写一下名字、写一下这一段叫什么、写一下练什么、写一下练到什么程度、写一句你会怎么说'), findsOneWidget);
      expect(find.text(_byMe), findsOneWidget);
      expect(find.text(_byAi), findsNothing);
      await type(tester, '名字', '练字');
      expect(textOf(tester, '想开始时，说'), '开始练字');
      await _write(tester, 'stage-0-name', '基本笔画');
      await _write(tester, 'stage-0-practice-0-title', '临帖一页');
      await _write(tester, 'stage-0-outcome', '横平竖直');
      await _tap(tester, '下一步');
      expect(find.text('4/4'), findsOneWidget);
      await _tap(tester, '保存');
      expect(_saved(http)['plan'], {
        'start': '开始练字',
        'stages': [{'name': '基本笔画', 'weeks': 4, 'outcome': '横平竖直', 'practices': [{'title': '临帖一页', 'timesPerWeek': 3, 'minutes': 20}]}],
      });
      expect(_asked(http), isEmpty);
    });

    testWidgets('加一段、删一段：最多 6 段，只剩一段时不能删；加进来的是空的，已经展开', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, _addStage);
      expect(find.text('第 13–16 周'), findsOneWidget);
      expect(_textAt(tester, 'stage-3-name'), '');
      expect(find.text('一共 16 周，每周 3 次'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      await _tap(tester, _addStage);
      await _tap(tester, _addStage);
      expect(find.text(_addStage), findsNothing);
      for (var i = 0; i < 3; i++) {
        await _tap(tester, '删掉这一段');
      }
      expect(_titles(tester), ['第 1–4 周 · 打基础', '第 5–8 周 · 上强度', '第 9–12 周 · 冲目标']);
      expect(find.text(_addStage), findsOneWidget);
      for (final title in ['第 1–4 周 · 打基础', '第 1–4 周 · 上强度']) {
        await _tap(tester, title);
        await _tap(tester, '删掉这一段');
      }
      await _tap(tester, '第 1–4 周 · 冲目标');
      expect(find.text('删掉这一段'), findsNothing);
    });

    testWidgets('删掉中间一段：后面那段展开着的、写着的字都跟着它走', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, '第 5–8 周 · 上强度');
      await _tap(tester, '第 9–12 周 · 冲目标');
      await _write(tester, 'stage-2-name', '一二三四五六七八九');
      expect(find.text('最多 8 个字'), findsOneWidget);
      await _tap(tester, '第 1–4 周 · 打基础');
      await tester.pump(_halfSecond);
      await tester.ensureVisible(find.text('删掉这一段').at(1));
      await tester.tap(find.text('删掉这一段').at(1));
      await tester.pumpAndSettle();
      expect(_at('stage-2-name'), findsNothing);
      expect([_textAt(tester, 'stage-0-name'), _textAt(tester, 'stage-1-name')], ['打基础', '一二三四五六七八九']);
      expect(find.text('最多 8 个字'), findsOneWidget);
    });

    testWidgets('加一项练习、删一项：最多 3 项，只剩一项时不能删；删的是点的那一项', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, '第 1–4 周 · 打基础');
      expect(find.byTooltip('删除'), findsNothing);
      await _tap(tester, _addPractice);
      await _write(tester, 'stage-0-practice-1-title', '平板支撑');
      await _tap(tester, _addPractice);
      await _write(tester, 'stage-0-practice-2-title', '臀桥');
      expect(find.text(_addPractice), findsNothing);
      expect(find.byTooltip('删除'), findsNWidgets(3));
      await _tapAt(tester, 'stage-0-practice-0-remove');
      expect([for (final j in [0, 1]) _textAt(tester, 'stage-0-practice-$j-title')], ['平板支撑', '臀桥']);
      expect(_textAt(tester, 'stage-0-practice-0-how'), '', reason: '怎么练也跟着走');
      await _tapAt(tester, 'stage-0-practice-1-remove');
      expect(find.byTooltip('删除'), findsNothing);
      expect(find.text(_addPractice), findsOneWidget);

      await _tap(tester, _addPractice);
      await _write(tester, 'stage-0-practice-0-title', '');
      expect(find.text('写一下练什么'), findsOneWidget);
      await _tapAt(tester, 'stage-0-practice-0-remove');
      expect(find.text('写一下练什么'), findsNothing, reason: '标红的那项删掉了，剩下这项还没写过，不标红');
    });

    testWidgets('加起来超过 52 周：按钮上方说明，下一步点不了', (tester) async {
      await _openDrafted(tester, written: {
        'name': '俯卧撑', 'start': '开始练俯卧撑',
        'stages': [for (var i = 1; i <= 5; i++) {'name': '第$i段', 'weeks': i == 5 ? 4 : 12, 'outcome': '好', 'practices': [{'title': '俯卧撑', 'timesPerWeek': 3, 'minutes': 20}]}],
      });
      expect(enabled(tester, '下一步'), isTrue);
      await _tap(tester, '第 49–52 周 · 第5段');
      await choose(tester, 'stage-4-weeks', '5 周');
      expect(find.text('一共最多 52 周'), findsOneWidget);
      expect(tester.getTopLeft(find.text('一共最多 52 周')).dy, greaterThan(tester.getBottomLeft(find.byType(SingleChildScrollView)).dy - 1));
      expect(enabled(tester, '下一步'), isFalse);
      await collapse(tester); // 不是这一段自己的错，收得起来
      expect(find.text('第 49–53 周 · 第5段'), findsOneWidget);
    });

    testWidgets('有错、没填完的自己展开，收不起来；改好了也不自己收起，正打着字输入框不会没了', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, '第 1–4 周 · 打基础');
      await _write(tester, 'stage-0-practice-0-title', '');
      expect(find.text('写一下练什么'), findsOneWidget, reason: '填过又清空，当场标红');
      expect(find.text('还差：写一下练什么'), findsOneWidget);
      expect(enabled(tester, '收起'), isFalse);
      await _tap(tester, '上一步');
      await _tap(tester, '下一步');
      expect(_at('stage-0-practice-0-title'), findsOneWidget, reason: '换回来时没填完，自己展开');
      await _write(tester, 'stage-0-practice-0-title', '跪');
      expect(_at('stage-0-practice-0-title'), findsOneWidget);
      await collapse(tester);
      expect(find.text('跪，每周 3 次，每次 20 分钟'), findsOneWidget);
    });

    testWidgets('太长的当场标红：段名 8 个字，练什么 20 个，怎么练 150 个，练到什么程度 60 个，说的话 30 个', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, '第 1–4 周 · 打基础');
      for (final (key, max) in [
        ('stage-0-name', 8), ('stage-0-practice-0-title', 20), ('stage-0-practice-0-how', 150), ('stage-0-outcome', 60), ('input-想开始时，说', 30),
      ]) {
        final before = _textAt(tester, key);
        await _write(tester, key, '字' * (max + 1));
        expect(find.text('最多 $max 个字'), findsOneWidget, reason: key);
        expect(enabled(tester, '下一步'), isFalse);
        await _write(tester, key, before);
        expect(enabled(tester, '下一步'), isTrue);
      }
      expect(find.text('5/20'), findsOneWidget);
      expect(find.text('12/60'), findsOneWidget);
    });

    testWidgets('Scenario 后端发现的问题能直接去改：保存时说哪一段不对，"去改"回到这一步，内容都还在', (tester) async {
      final http = await _openDrafted(tester);
      await _tap(tester, '下一步');
      final good = http.bodyOf!;
      http
        ..statusOf = ((r) => r.path == '/plugins/mine' ? 400 : 200)
        ..bodyOf = (r) => r.path == '/plugins/mine'
            ? {'message': '一段最多 12 周', 'issues': [{'path': 'plan.stages.1.weeks', 'reason': '一段最多 12 周'}]}
            : good(r);
      await _tap(tester, '保存');
      expect(find.text('一段最多 12 周'), findsOneWidget);
      await _tap(tester, '去改');
      expect(find.text('3/4'), findsOneWidget);
      expect(_titles(tester), ['第 1–4 周 · 打基础', '第 5–8 周 · 上强度', '第 9–12 周 · 冲目标']);
    });

    testWidgets('Scenario 写回来的数超出范围：整理成 12 周、120 分钟的，照样能接着改', (tester) async {
      await _openDrafted(tester, written: {
        'name': '跑步', 'start': '开始跑步',
        'stages': [{'name': '热身', 'weeks': 12, 'outcome': '不喘', 'practices': [{'title': '慢跑', 'timesPerWeek': 7, 'minutes': 120}]}],
      });
      expect(find.text('慢跑，每周 7 次，每次 120 分钟'), findsOneWidget);
      await _tap(tester, '第 1–12 周 · 热身');
      List<int?> values(String key) => [for (final item in _menuAt(tester, 'stage-0-$key').items!) item.value];
      expect(values('weeks'), [for (var n = 1; n <= 12; n++) n]);
      expect(values('practice-0-times'), [1, 2, 3, 4, 5, 6, 7]);
      expect(values('practice-0-minutes'), [for (var n = 5; n <= 120; n += 5) n]);
      await choose(tester, 'stage-0-practice-0-minutes', '每次 110 分钟');
      await choose(tester, 'stage-0-weeks', '11 周');
      await collapse(tester);
      expect(find.text('第 1–11 周 · 热身'), findsOneWidget);
      expect(find.text('慢跑，每周 7 次，每次 110 分钟'), findsOneWidget);
    });

    testWidgets('分钟不是 5 的倍数：照样显示，还能选回来', (tester) async {
      final plan = planJson();
      ((plan['stages'] as List)[0]['practices'] as List)[0]['minutes'] = 18;
      await _edit(tester, _package({'plan': plan}));
      await _tap(tester, '第 1–4 周 · 打基础');
      final minutes = _menuAt(tester, 'stage-0-practice-0-minutes');
      expect([minutes.value, minutes.items!.map((i) => i.value).take(5)], [18, [5, 10, 15, 18, 20]]);
      await choose(tester, 'stage-0-practice-0-minutes', '每次 20 分钟');
      expect(_menuAt(tester, 'stage-0-practice-0-minutes').value, 20);
    });
  });

  group('双击只算一次', () {
    /// 第一段里三项练习，展开着
    Future<void> openThree(WidgetTester tester) async {
      _screen(tester, const Size(390, 844), 1);
      await _openDrafted(tester);
      await _tap(tester, '第 1–4 周 · 打基础');
      for (final (i, title) in ['平板支撑', '臀桥'].indexed) {
        await _tap(tester, _addPractice);
        await _write(tester, 'stage-0-practice-${i + 1}-title', title);
      }
      await tester.pump(_halfSecond);
    }

    List<String> practices(WidgetTester tester) => [
          for (var i = 0; _at('stage-0-practice-$i-title').evaluate().isNotEmpty; i++) _textAt(tester, 'stage-0-practice-$i-title'),
        ];

    /// 点一下 [target]，过 0.12 秒，中间照常重画；返回点的地方，这时顶到手指下面的是 [under]
    Future<Offset> tapOnce(WidgetTester tester, Finder target, {required Finder under}) async {
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      final spot = tester.getCenter(target);
      await tester.tapAt(spot);
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 30));
      }
      expect(tester.getRect(under).contains(spot), isTrue, reason: '第二下正好落在它上面');
      return spot;
    }

    Future<void> tapAgain(WidgetTester tester, Offset spot) async {
      await tester.tapAt(spot);
      await tester.pumpAndSettle();
    }

    testWidgets('"×"：只删点的那一项，顶上来的下一项不删；过了半秒再点照常删', (tester) async {
      await openThree(tester);
      final first = _at('stage-0-practice-0-remove');
      final spot = await tapOnce(tester, first, under: first);
      await tester.tapAt(spot);
      await tester.pump(const Duration(milliseconds: 180)); // 这时是 0.3 秒
      await tester.tapAt(spot);
      await tester.pump(const Duration(milliseconds: 220));
      expect(practices(tester), ['平板支撑', '臀桥']);
      await tapAgain(tester, spot);
      expect(practices(tester), ['臀桥']);
    });

    testWidgets('手机卡住、中间没来得及重画：也只删一项；已经 5 段时也只加一段', (tester) async {
      await openThree(tester);
      Future<void> tapTwice(Finder target) async {
        await tester.ensureVisible(target);
        await tester.pumpAndSettle();
        await tester.tap(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
        await tester.pump(_halfSecond);
      }
      await tapTwice(_at('stage-0-practice-0-remove'));
      expect(practices(tester), ['平板支撑', '臀桥']);
      final add = find.text(_addStage);
      for (var i = 0; i < 2; i++) {
        await _tap(tester, _addStage);
      }
      await tester.pump(_halfSecond);
      await tapTwice(add);
      expect(_at('stage-5-name'), findsOneWidget);
      expect(_at('stage-6-name'), findsNothing);
    });

    testWidgets('最后一段的"删掉这一段"：前一段的按钮正好顶到手指下面，不删', (tester) async {
      _screen(tester, const Size(390, 844), 1);
      await _open(tester);
      await _tap(tester, _own);
      await _write(tester, 'stage-0-name', '甲');
      for (final (i, name) in ['乙', '丙'].indexed) {
        await _tap(tester, _addStage);
        await _write(tester, 'stage-${i + 1}-name', name);
      }
      await tester.pump(_halfSecond);
      // 键盘收起来了。不收的话，删掉正在写的那段，光标跳到前一段，页面一滚，第二下就点不中了
      FocusManager.instance.primaryFocus!.unfocus();
      final remove = find.widgetWithText(TextButton, '删掉这一段');
      await tapAgain(tester, await tapOnce(tester, remove.last, under: remove.last));
      expect([for (final i in [0, 1]) _textAt(tester, 'stage-$i-name')], ['甲', '乙']);
      expect(_at('stage-2-name'), findsNothing);
    });

    testWidgets('"收起"：收起以后不会又展开；点收起的卡，展开以后不会又收起', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, '第 1–4 周 · 打基础');
      await tester.pump(_halfSecond);
      final card = find.ancestor(of: find.text('第 1–4 周 · 打基础'), matching: find.byType(Card));
      final collapse = find.widgetWithText(TextButton, '收起');
      final spot = await tapOnce(tester, collapse, under: card);
      await tapAgain(tester, spot);
      expect(_at('stage-0-name'), findsNothing);

      await tester.pump(_halfSecond);
      await tester.tapAt(spot);
      await tester.pump(const Duration(milliseconds: 120));
      expect(tester.getRect(collapse).contains(spot), isTrue);
      await tapAgain(tester, spot);
      expect(_at('stage-0-name'), findsOneWidget);
    });

    testWidgets('更多设置里的"不要这份计划"：去掉以后不会又加回来', (tester) async {
      _screen(tester, const Size(390, 844), 1);
      await _edit(tester, _mixed);
      Finder button(String text) => find.widgetWithText(TextButton, text);
      final spot = await tapOnce(tester, button(_removePlan), under: button(_addPlan));
      await tapAgain(tester, spot);
      expect(button(_removePlan), findsNothing);
      expect(_titles(tester), isEmpty);
      await tester.pump(_halfSecond);
      await tapAgain(tester, spot);
      expect(_titles(tester), hasLength(3));
    });

    testWidgets('刚删完就按下、过一会儿才松手，也不算', (tester) async {
      await openThree(tester);
      final first = _at('stage-0-practice-0-remove');
      final finger = await tester.startGesture(await tapOnce(tester, first, under: first));
      await tester.pump(const Duration(milliseconds: 420)); // 松手时已经过了半秒；再久就成长按了
      await finger.up();
      await tester.pumpAndSettle();
      expect(practices(tester), ['平板支撑', '臀桥']);
    });

    testWidgets('就在那半秒里：读屏软件点"删除"有效，点输入框照常', (tester) async {
      final semantics = tester.ensureSemantics();
      await openThree(tester);
      final first = _at('stage-0-practice-0-remove');
      await tester.tapAt(await tapOnce(tester, first, under: first));
      await tester.pump();
      expect(practices(tester), ['平板支撑', '臀桥'], reason: '手指的第二下不算');
      tester.semantics.tap(find.semantics.byPredicate((node) => node.tooltip == '删除').first);
      await tester.pump();
      expect(practices(tester), ['臀桥']);
      await tester.tap(_at('stage-0-practice-0-title'));
      await tester.pump();
      expect(tester.testTextInput.isVisible, isTrue);
      semantics.dispose();
    });
  });

  testWidgets('读屏：收起的一段念出是按钮；展开以后，每个标签就在它的框前面', (tester) async {
    final semantics = tester.ensureSemantics();
    await _openDrafted(tester);
    expect(
      tester.getSemantics(find.text('第 1–4 周 · 打基础')),
      isSemantics(label: '第 1–4 周 · 打基础\n跪姿俯卧撑，每周 3 次，每次 20 分钟\n练到：一次能做 15 个跪姿的', isButton: true, hasTapAction: true),
    );
    await _tap(tester, '第 1–4 周 · 打基础');
    final read = [
      for (final node in tester.semantics.simulatedAccessibilityTraversal(startNode: find.semantics.byLabel('第 1–4 周'), endNode: find.semantics.byLabel('删掉这一段')))
        node.value.isEmpty ? node.label : node.value,
    ];
    expect(read, [
      '第 1–4 周', '收起', '这一段叫什么', '打基础', '练几周', '4 周',
      '练什么', '跪姿俯卧撑', '5/20', '每周 3 次', '每次 20 分钟', '膝盖着地，胸口贴近地面再撑起来',
      _addPractice, '练到什么程度', '一次能做 15 个跪姿的', '12/60', '删掉这一段',
    ], reason: '名字和练几周是并排的，也一格一格念');
    semantics.dispose();
  });

  group('编辑', () {
    testWidgets('从改计划那一步开始：最上面写明已经排好的不变，跟着名字变；卡片下面还是写着量力而行', (tester) async {
      await _edit(tester, _package());
      expect(find.text('看看这份计划'), findsOneWidget);
      expect(find.text('3/4'), findsOneWidget);
      expect(find.text('上一步'), findsNothing);
      expect(tester.getTopLeft(find.text(_edited)).dy, lessThan(tester.getTopLeft(find.text('名字')).dy));
      expect(tester.getTopLeft(find.text(_byMe)).dy, greaterThan(tester.getTopLeft(find.text('第 9–12 周 · 冲目标')).dy));
      expect(find.text(_byAi), findsNothing);
      await type(tester, '名字', '练胸');
      expect(find.textContaining('"重新排一下练胸"'), findsOneWidget);
    });

    testWidgets('Scenario 练到一半改计划：第二段改成每周 4 次，保存的只有这一处不一样', (tester) async {
      final http = await _edit(tester, _package({'intro': '每天练胸'}));
      await _tap(tester, '第 5–8 周 · 上强度');
      await choose(tester, 'stage-1-practice-0-times', '每周 4 次');
      await _tap(tester, '下一步');
      expect(find.text('4/4'), findsOneWidget);
      await _tap(tester, '保存');
      final plan = planJson();
      ((plan['stages'] as List)[1]['practices'] as List)[0]['timesPerWeek'] = 4;
      expect(_saved(http), _package({'intro': '每天练胸', 'plan': plan})..remove('version'));
    });
  });

  group('更多设置', () {
    /// 选"体重"的例子，走到最后一步，点进"更多设置"
    Future<FakeHttp> openWeight(WidgetTester tester) async {
      final http = await pumpBuilder(tester, answer: (_, path) => path == '/plugins/mine' ? {'id': 'u-abc12345'} : null);
      await _tap(tester, '记东西，回头看');
      await _tap(tester, '体重');
      for (var i = 0; i < 4; i++) {
        await _tap(tester, '下一步');
      }
      await _tap(tester, '更多设置');
      return http;
    }

    testWidgets('Scenario 给记录插件加一份计划：说法按名字写好一次，写好一段就能存；原来记体重的都不变', (tester) async {
      final http = await openWeight(tester);
      expect(find.text('练习计划'), findsOneWidget);
      expect(tester.getTopLeft(find.text('练习计划')).dy, greaterThan(tester.getTopLeft(find.text('到点提醒')).dy));
      expect(find.text(_removePlan), findsNothing);
      await _tap(tester, _addPlan);
      expect(find.text(_addPlan), findsNothing);
      expect(find.text(_removePlan), findsOneWidget);
      expect(find.text(_byMe), findsOneWidget);
      expect(textOf(tester, '想开始时，说'), '开始练体重记录');
      expect(find.text('还差：写一下这一段叫什么、写一下练什么、写一下练到什么程度'), findsOneWidget);
      expect(enabled(tester, '改好了'), isFalse);
      await _write(tester, 'stage-0-name', '起步');
      await _write(tester, 'stage-0-practice-0-title', '快走');
      await _write(tester, 'stage-0-outcome', '轻两斤');
      await _tap(tester, '改好了');
      await _tap(tester, '保存');
      final before = exampleOf(PurposeKind.log, 'weight').draft.toJson();
      expect(_saved(http), {
        'language': 'zh', ...before,
        'plan': {
          'start': '开始练体重记录',
          'stages': [{'name': '起步', 'weeks': 4, 'outcome': '轻两斤', 'practices': [{'title': '快走', 'timesPerWeek': 3, 'minutes': 20}]}],
        },
      });
    });

    testWidgets('Scenario 点错了不要这份计划：没离开这一页又加，还是刚才那份，也还写着是 AI 的草稿', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, '下一步');
      await _tap(tester, '更多设置');
      expect(_titles(tester), ['第 1–4 周 · 打基础', '第 5–8 周 · 上强度', '第 9–12 周 · 冲目标']);
      expect(find.text(_byAi), findsOneWidget);
      await _tap(tester, '第 1–4 周 · 打基础');
      await _write(tester, 'stage-0-name', '热身');
      await type(tester, '想开始时，说', '开练');
      await _tap(tester, _removePlan);
      expect(_titles(tester), isEmpty);
      expect(inputOf('想开始时，说'), findsNothing);
      expect(find.text(_byAi), findsNothing);
      expect(enabled(tester, '改好了'), isFalse, reason: '什么都没有了，存不了');
      await _tap(tester, _addPlan);
      expect(_titles(tester), ['第 1–4 周 · 热身', '第 5–8 周 · 上强度', '第 9–12 周 · 冲目标']);
      expect(textOf(tester, '想开始时，说'), '开练');
      expect(find.text(_byAi), findsOneWidget);
      await _tap(tester, '改好了');
      expect(find.text('4/4'), findsOneWidget, reason: '又是按周练习了');
    });

    testWidgets('不要这份计划以后离开过这一页：再加的是空的一段', (tester) async {
      await _openDrafted(tester);
      await _tap(tester, '下一步');
      await _tap(tester, '更多设置');
      await _tap(tester, _removePlan);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      await _tap(tester, '更多设置');
      await _tap(tester, _addPlan);
      expect(_titles(tester), isEmpty);
      expect(_textAt(tester, 'stage-0-name'), '');
      expect(find.text(_byMe), findsOneWidget);
    });

    testWidgets('Scenario 练习计划再记个数：加一项个数、一句"今天做了 12 个"，两样都存上', (tester) async {
      final http = await _openDrafted(tester);
      await _tap(tester, '下一步');
      await _tap(tester, '更多设置');
      await _tap(tester, '要记东西');
      await _write(tester, 'field-0-label', '个数');
      await choose(tester, 'field-0-type', '数字');
      await _tap(tester, '＋ 再加一项（最多 3 项）');
      await _write(tester, 'ability-0-example', '今天做了 12 个');
      await _tap(tester, '改好了');
      expect(find.text('建好以后是这样'), findsOneWidget);
      await _tap(tester, '保存');
      expect(_saved(http)['plan'], planJson());
      expect(_saved(http)['record'], {'fields': [{'label': '个数', 'type': 'number'}]});
      expect(_saved(http)['abilities'], [{'action': 'add_record', 'example': '今天做了 12 个'}]);
    });

    testWidgets('编辑时去掉计划，能存上；这一页也写明已经排好的不变', (tester) async {
      final http = await _edit(tester, _mixed);
      expect(find.text('更多设置'), findsOneWidget);
      expect(find.text(_edited), findsOneWidget);
      expect(find.text(_byMe), findsOneWidget);
      await _tap(tester, _removePlan);
      expect(find.text(_edited), findsNothing);
      await _tap(tester, '改好了');
      await _tap(tester, '保存');
      expect(_saved(http), {..._mixed}..remove('version')..remove('plan'));
    });

    testWidgets('编辑时给原来没有计划的加一份：还没排过，下面写量力而行，不说已经排好的不变', (tester) async {
      await _edit(tester, {..._mixed}..remove('plan'));
      await _tap(tester, _addPlan);
      expect(find.text(_byMe), findsOneWidget);
      expect(find.textContaining('已经排好的练习不变'), findsNothing);
    });
  });

  group('放得下', () {
    for (final (width, scale, beside) in [(390.0, 1.0, true), (390.0, 1.5, false), (320.0, 1.0, false)]) {
      testWidgets('$width 宽、$scale 倍字号：周数、次数和分钟${beside ? '并排' : '各占一行'}', (tester) async {
        _screen(tester, Size(width, 844), scale);
        await _openDrafted(tester);
        await _tap(tester, '第 1–4 周 · 打基础');
        for (final (left, right) in [('stage-0-name', 'stage-0-weeks'), ('stage-0-practice-0-times', 'stage-0-practice-0-minutes')]) {
          final (a, b) = (tester.getRect(_at(left)), tester.getRect(_at(right)));
          expect(beside ? a.right < b.left && a.overlaps(b.translate(a.left - b.left, 0)) : a.bottom <= b.top, isTrue, reason: '$left $a，$right $b');
        }
      });
    }

    testWidgets('iPhone 最大的字号（3.1 倍）：下拉框跟着变高，字不会被裁掉', (tester) async {
      _screen(tester, const Size(320, 844), 3.1);
      await _openDrafted(tester);
      await _tap(tester, '第 1–4 周 · 打基础');
      expect(tester.getSize(_at('stage-0-weeks')).height, greaterThan(kMinInteractiveDimension), reason: '一行字就比原来的高');
      expect(tester.takeException(), isNull);
    });

    // 屏幕高减去键盘、再除以字号倍数，依次是 227、508、315、170、164、210
    for (final (size, statusBar, keys, scale, fits) in [
      (const Size(360, 640), 24.0, 300.0, 1.5, true),
      (const Size(390, 844), 47.0, 336.0, 1.0, true),
      (const Size(320, 568), 20.0, 253.0, 1.0, true),
      (const Size(360, 640), 24.0, 300.0, 2.0, false),
      (const Size(390, 844), 47.0, 336.0, 3.1, false),
      (const Size(320, 568), 20.0, 253.0, 1.5, false),
    ]) {
      testWidgets('键盘弹着，${size.width.toInt()}×${size.height.toInt()}、$scale 倍字号：${fits ? '放得下，照样写还差什么' : '放不下，先不写还差什么'}；正在写的那一行看得到', (tester) async {
        _screen(tester, size, scale);
        tester.view.padding = FakeViewPadding(top: statusBar);

        /// 点 [box] 开始写，键盘弹起来看一遍，收起来再看一遍
        Future<void> check(Finder box, String missing) async {
          await tester.ensureVisible(box);
          await tester.tap(box);
          await keyboard(tester, keys);
          expect(tester.takeException(), isNull);
          expectWritingVisible(tester);
          expect(find.text(missing), fits ? findsOneWidget : findsNothing);
          if (fits) expect(tester.getRect(find.text(missing)).bottom, lessThan(size.height - keys));
          await keyboard(tester, 0);
          expect(find.text(missing), findsOneWidget);
        }

        await _open(tester);
        await _tap(tester, '自己写');
        await check(_at('input-wish'), '还差：让 AI 起草，或者自己写');
        await _tap(tester, _own);
        await check(_at('stage-0-outcome'), '还差：写一下名字、写一下这一段叫什么、写一下练什么、写一下练到什么程度、写一句你会怎么说');
      });
    }

    testWidgets('键盘弹着：加起来超过 52 周这种没有自己输入框的错误，也照样写着', (tester) async {
      _screen(tester, const Size(390, 844), 1);
      await _openDrafted(tester, written: {
        'name': '俯卧撑', 'start': '开始练俯卧撑',
        'stages': [for (var i = 1; i <= 5; i++) {'name': '第$i段', 'weeks': 12, 'outcome': '好', 'practices': [{'title': '俯卧撑', 'timesPerWeek': 3, 'minutes': 20}]}],
      });
      await tester.tap(inputOf('名字'));
      await keyboard(tester, 336);
      expect(find.text('一共最多 52 周'), findsOneWidget);
      expectWritingVisible(tester);
    });

    for (final brightness in Brightness.values) {
      testWidgets('${brightness.name}：320×640、1.5 倍字号，起草、没起草出来、三项练习、有错、更多设置，都放得下', (tester) async {
        _screen(tester, const Size(320, 640), 1.5);
        final http = await _open(tester, theme: brightness == Brightness.dark ? AppTheme.dark : AppTheme.light);
        final good = http.bodyOf!;
        _refuse(http, 502, _failed);
        await _tap(tester, _draft);
        expect(find.text(_failed), findsOneWidget);
        http
          ..statusOf = ((_) => 200)
          ..bodyOf = good;
        final written = Completer<void>();
        http.beforeFetch = (_) => written.future;
        await tester.tap(find.text(_draft));
        await tester.pump();
        expect(find.text(_drafting), findsOneWidget);
        expect(tester.takeException(), isNull);
        written.complete();
        await tester.pumpAndSettle();

        await _tap(tester, '第 1–4 周 · 打基础');
        await _tap(tester, _addPractice);
        await _tap(tester, _addPractice);
        expect(find.text('一周最多练 7 次'), findsOneWidget);
        await _write(tester, 'stage-0-name', '一二三四五六七八九');
        await _write(tester, 'stage-0-practice-1-title', '字' * 21);
        expect(tester.takeException(), isNull);
        for (final j in [2, 1]) {
          await _tapAt(tester, 'stage-0-practice-$j-remove');
        }
        await _write(tester, 'stage-0-name', '一二三四五六七八');
        await _tap(tester, '上一步');
        expect(find.text(_redraft), findsOneWidget);
        await _tap(tester, '下一步');
        await _tap(tester, '下一步');
        await _tap(tester, '更多设置');
        await _tap(tester, '第 1–4 周 · 一二三四五六七八');
        expect(tester.takeException(), isNull);
      });
    }
  });

  testWidgets('英文界面没有汉字：想练什么、起草、改计划、更多设置', (tester) async {
    final http = await _open(tester, language: 'en', written: _guitar);
    expect(find.text('What do you want to practice?'), findsOneWidget);
    expect(find.text('Still needed: draft a plan, or write your own'), findsOneWidget);
    expectNoCjk(tester);
    final written = Completer<void>();
    http.beforeFetch = (_) => written.future;
    await tester.tap(find.text('Draft a plan with AI (about 1 point)'));
    await tester.pump();
    expect(find.text('Drafting, this takes a moment…'), findsOneWidget);
    expectNoCjk(tester);
    written.complete();
    await tester.pumpAndSettle();

    expect(find.text('Look over the plan'), findsOneWidget);
    for (final line in [
      'Week 1 · First chords', 'Chord changes, 3× a week, 30 min', 'Goal: Switch between G and C', 'Weeks 2–4 · First song', '4 weeks, 3× a week',
    ]) {
      expect(find.text(line), findsOneWidget);
    }
    await _tap(tester, 'Week 1 · First chords');
    expect(find.text('1 week'), findsOneWidget);
    expectNoCjk(tester);
    await _write(tester, 'stage-0-name', 'A' * 21);
    expect(find.text('At most 20 characters'), findsOneWidget, reason: '英文的上限另有一套');
    expectNoCjk(tester);
    await _write(tester, 'stage-0-name', 'First chords');
    await _tap(tester, 'Next');
    await _tap(tester, 'More settings');
    expect(find.text('Practice plan'), findsOneWidget);
    expectNoCjk(tester);
  });
}
