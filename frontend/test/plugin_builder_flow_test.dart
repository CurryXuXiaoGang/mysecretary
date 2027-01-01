import 'package:mysecretary/models/glyph.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/models/recipe_plan_draft.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/builder_flow.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/builder_texts.dart';
import 'package:mysecretary/services/analytics/usage_events.dart';
import 'support/builder_fixtures.dart';
import 'support/l10n_host.dart';

void main() {
  final info = builderInfo();
  PurposeInfo purpose(PurposeKind kind) => info.purposes.firstWhere((p) => p.kind == kind);
  RecipeDraft draftOf(PurposeKind kind, String id) => exampleOf(kind, id).draft.copy();
  /// 写好了的俯卧撑计划：三段各 4 周，每周 3 次
  RecipeDraft pushups() => RecipeDraft(
      name: '俯卧撑', glyph: '俯', color: '#DB2777', intro: '一共 12 周，每周 3 次', plan: PlanDraft.fromJson(planJson()));

  /// 这一步的问题，写成 "哪一处 问题"；还没填的前面加"还差"
  List<String> issues(BuilderStep step, RecipeDraft draft, {String language = 'zh'}) => issuesOf(step, draft, info.limits, language)
      .map((i) => '${i.missing ? '还差 ' : ''}${i.path} ${i.problem.name}${i.max == null ? '' : ' ${i.max}'}')
      .toList();

  test('图标上的字：两种语言都收一个汉字，或一到两个字母、数字', () {
    for (final language in ['zh', 'en']) {
      for (final (raw, want) in [('e', 'E'), ('E', 'E'), ('ex1', 'EX'), ('e1', 'E1'), ('搜', '搜'), ('我的', '的'), ('😀', ''), ('！', '')]) {
        expect(cleanGlyph(raw), want, reason: '$language $raw');
      }
      for (final glyph in ['E', 'EX', 'E1', '搜']) {
        final draft = draftOf(PurposeKind.log, 'water')..glyph = glyph;
        expect(issues(BuilderStep.logSetup, draft, language: language), isEmpty, reason: '$language $glyph');
      }
    }
  });

  group('每类用途有哪几步', () {
    test('Scenario 只问这一类需要的：帮我写东西后面只有三步', () {
      expect(stepsOf(PurposeKind.write), [BuilderStep.writeSetup, BuilderStep.writeTalk, BuilderStep.result]);
      expect(stepsOf(PurposeKind.log),
          [BuilderStep.logSetup, BuilderStep.logTalk, BuilderStep.logDaily, BuilderStep.logRemind, BuilderStep.result]);
      expect(stepsOf(PurposeKind.daily), [BuilderStep.dailySetup, BuilderStep.dailyContent, BuilderStep.result]);
      expect(stepsOf(PurposeKind.inbox), [BuilderStep.inboxSetup, BuilderStep.result]);
      expect(stepsOf(PurposeKind.remind), [BuilderStep.remindSetup, BuilderStep.remindTime, BuilderStep.result]);
    });

    test('Scenario 按周练习一共四步：想练什么、改计划、建好以后是这样', () {
      expect(stepsOf(PurposeKind.practice), [BuilderStep.planWish, BuilderStep.planStages, BuilderStep.result]);
    });

    test('每一类的每一步，使用统计都认得', () {
      for (final kind in PurposeKind.values) {
        for (final step in stepsOf(kind)) {
          final props = {'step': step.name, 'purpose': kind.name};
          expect(UsageEvent.pluginBuilderStep.clean(props), props);
        }
      }
    });
  });

  group('认出是哪类用途', () {
    test('每个例子都能认回自己的用途，中英文都是', () {
      for (final language in ['zh', 'en']) {
        for (final p in builderInfo(language).purposes) {
          for (final e in p.examples) {
            final draft = e.draft.copy();
            // 按周练习的例子只有一句想练什么，写好计划才认得出
            if (p.kind == PurposeKind.practice) draft.plan = PlanDraft();
            expect(purposeOf(draft), p.kind, reason: '$language ${e.id}');
          }
        }
      }
    });

    test('用这几步能改出来的样子也认得：不看一眼、让 AI 每天现写', () {
      expect(purposeOf(draftOf(PurposeKind.log, 'water')..daily = RecipeDailySource.none), PurposeKind.log);
      expect(
        purposeOf(draftOf(PurposeKind.daily, 'line')
          ..daily = RecipeDailySource.model
          ..page = RecipePageShow.none),
        PurposeKind.daily,
      );
    });

    test('记东西开了提醒还是记东西', () {
      expect(purposeOf(draftOf(PurposeKind.log, 'weight')..remindOn = true), PurposeKind.log);
    });

    test('Scenario 混着搭的认不出', () {
      final mixed = {
        '记东西又每天有 AI 写的卡片': draftOf(PurposeKind.log, 'water')..daily = RecipeDailySource.model,
        '记东西但点开是一段说明': draftOf(PurposeKind.log, 'water')..page = RecipePageShow.text,
        '记东西但只会记': draftOf(PurposeKind.log, 'water')..abilities.removeLast(),
        '帮我写东西又带上记过的': draftOf(PurposeKind.write, 'report')
          ..hasRecord = true
          ..abilities.first.recentDays = 7,
        '帮我写东西有两种写法': draftOf(PurposeKind.write, 'report')..abilities.add(RecipeAbilityDraft(action: RecipeAction.askModel)),
        '每天给我一条但点开什么都没有': draftOf(PurposeKind.daily, 'line')..page = RecipePageShow.none,
        '每天给我一条又会写东西': draftOf(PurposeKind.daily, 'line')..abilities.add(RecipeAbilityDraft(action: RecipeAction.askModel)),
        '收集箱记的是数字': draftOf(PurposeKind.inbox, 'inbox')..fields.first.type = RecipeFieldType.number,
        '收集箱每天有卡片': draftOf(PurposeKind.inbox, 'inbox')..daily = RecipeDailySource.recordsSummary,
        '收集箱整理时不带存着的': draftOf(PurposeKind.inbox, 'inbox')..abilities.last.recentDays = 0,
        '周报加了提醒': draftOf(PurposeKind.write, 'report')..remindOn = true,
        '每天给我一条加了提醒': draftOf(PurposeKind.daily, 'line')..remindOn = true,
        '收集箱加了提醒': draftOf(PurposeKind.inbox, 'inbox')..remindOn = true,
        '到点叫我又有每天的卡片': draftOf(PurposeKind.remind, 'walk')..daily = RecipeDailySource.model,
        '到点叫我把提醒关了': draftOf(PurposeKind.remind, 'walk')..remindOn = false,
        '什么都没有': RecipeDraft(),
      };
      mixed.forEach((what, draft) => expect(purposeOf(draft), isNull, reason: what));
    });

    test('只有计划的是按周练习；有计划又有别的，认不出', () {
      expect(purposeOf(pushups()), PurposeKind.practice);
      final mixed = {
        '还记东西': pushups()..hasRecord = true,
        '还会写东西': pushups()..abilities.add(RecipeAbilityDraft(action: RecipeAction.askModel)),
        '每天还有一张卡片': pushups()..daily = RecipeDailySource.model,
        '点开还有一段说明': pushups()..page = RecipePageShow.text,
        '还到点提醒': pushups()..remindOn = true,
        '喝水记录加了一份计划': draftOf(PurposeKind.log, 'water')..plan = PlanDraft(),
        '收集箱加了一份计划': draftOf(PurposeKind.inbox, 'inbox')..plan = PlanDraft(),
        '到点叫我加了一份计划': draftOf(PurposeKind.remind, 'walk')..plan = PlanDraft(),
      };
      mixed.forEach((what, draft) => expect(purposeOf(draft), isNull, reason: what));
    });
  });

  group('每一步的检查：没填的', () {
    test('例子原样时每一步都没有问题', () {
      for (final (kind, id) in [
        (PurposeKind.log, 'water'), (PurposeKind.log, 'weight'), (PurposeKind.log, 'spending'), (PurposeKind.log, 'checkin'),
        (PurposeKind.write, 'report'), (PurposeKind.write, 'email'), (PurposeKind.write, 'translate'), (PurposeKind.inbox, 'inbox'),
        (PurposeKind.log, 'after-work'), (PurposeKind.remind, 'walk'), (PurposeKind.remind, 'drink'),
      ]) {
        for (final step in [...stepsOf(kind), BuilderStep.more]) {
          expect(issues(step, draftOf(kind, id)), isEmpty, reason: '$id ${step.name}');
        }
      }
    });

    test('记东西：名字、要记的名字、两句话', () {
      final draft = draftOf(PurposeKind.log, 'custom')..intro = '说一句，就记下';
      expect(issues(BuilderStep.logSetup, draft), ['还差 name name', '还差 record.fields.0.label fieldLabel']);
      expect(issues(BuilderStep.logTalk, draft), ['还差 abilities.0.example talk', '还差 abilities.1.example talk']);
      draft.fields.clear();
      expect(issues(BuilderStep.logSetup, draft..name = '俯卧撑'), ['还差 record.fields fields']);
    });

    test('选项一个没写也算还差', () {
      final draft = draftOf(PurposeKind.log, 'water')..fields.first.type = RecipeFieldType.choice;
      expect(issues(BuilderStep.logSetup, draft), ['还差 record.fields.0.options options']);
    });

    test('每天给我一条：一条都没写；让 AI 写时没写要求', () {
      final draft = draftOf(PurposeKind.daily, 'line');
      expect(issues(BuilderStep.dailyContent, draft), ['还差 daily.pool pool']);
      draft.daily = RecipeDailySource.model;
      expect(issues(BuilderStep.dailyContent, draft), ['还差 daily.prompt prompt']);
    });

    test('帮我写东西：要求和怎么说', () {
      final draft = draftOf(PurposeKind.write, 'own')..name = '翻译'..intro = '翻译';
      expect(issues(BuilderStep.writeSetup, draft), ['还差 abilities.0.prompt prompt']);
      expect(issues(BuilderStep.writeTalk, draft), ['还差 abilities.0.example talk']);
    });

    test('提醒：没选时间、没选哪几天、没写话；关着就不查', () {
      final draft = draftOf(PurposeKind.log, 'weight')
        ..remindOn = true
        ..remindTimes = []
        ..remindDays = []
        ..remindText = ' ';
      for (final step in [BuilderStep.logRemind, BuilderStep.more]) {
        expect(issues(step, draft), ['还差 remind.times remindTime', '还差 remind.days remindDay', '还差 remind.text remindText'],
            reason: step.name);
      }
      expect(issues(BuilderStep.logRemind, draft..remindOn = false), isEmpty);
    });

    test('到点叫我：名字和说的话在一步，时间在下一步', () {
      final draft = draftOf(PurposeKind.remind, 'own')
        ..intro = '到点叫你一声'
        ..remindTimes = [];
      expect(issues(BuilderStep.remindSetup, draft), ['还差 name name', '还差 remind.text remindText']);
      expect(issues(BuilderStep.remindTime, draft), ['还差 remind.times remindTime']);
    });

    test('按周练习：还没有计划，写着让 AI 起草或者自己写；写好的计划每一步都没有问题', () {
      expect(issues(BuilderStep.planWish, draftOf(PurposeKind.practice, 'pushups')), ['还差 plan planMissing']);
      for (final step in [...stepsOf(PurposeKind.practice), BuilderStep.more]) {
        expect(issues(step, pushups()), isEmpty, reason: step.name);
      }
    });

    test('按周练习：自己写的一段还空着，叫什么、练什么、练到什么程度、怎么说都还差；怎么练可以不写', () {
      final draft = pushups()..plan = PlanDraft();
      for (final step in [BuilderStep.planStages, BuilderStep.more]) {
        expect(
          issues(step, draft),
          [
            '还差 plan.stages.0.name planStageName', '还差 plan.stages.0.practices.0.title planPractice',
            '还差 plan.stages.0.outcome planOutcome', '还差 plan.start talk',
          ],
          reason: step.name,
        );
      }
      draft.plan!
        ..start = ' '
        ..stages.first.name = ' ';
      expect(issues(BuilderStep.planStages, draft), hasLength(4), reason: '只有空格也算没填');
    });

    test('按周练习：名字、图标、简介和计划在同一步查', () {
      expect(issues(BuilderStep.planStages, pushups()..name = ''..glyph = ''..intro = ''),
          ['还差 name name', '还差 icon.glyph glyph', '还差 intro intro']);
    });

    test('简介或图标清空了', () {
      final draft = draftOf(PurposeKind.log, 'water')..intro = ' '..glyph = '';
      expect(issues(BuilderStep.logSetup, draft), ['还差 icon.glyph glyph', '还差 intro intro']);
    });
  });

  group('每一步的检查：不对的', () {
    test('Scenario 输入时提示超长：名字第 13 个字', () {
      expect(issues(BuilderStep.logSetup, draftOf(PurposeKind.log, 'water')..name = '一二三四五六七八九十一二三'), ['name tooLong 12']);
    });

    test('超长：简介、要记的名字、单位、两句话、要求；首尾空格不算', () {
      final draft = draftOf(PurposeKind.log, 'water')
        ..name = '  喝水记录  '
        ..intro = '字' * 31;
      draft.fields.first
        ..label = '字' * 9
        ..unit = '一二三四五';
      expect(issues(BuilderStep.logSetup, draft), ['intro tooLong 30', 'record.fields.0.label tooLong 8', 'record.fields.0.unit tooLong 4']);
      expect(issues(BuilderStep.logTalk, draft..abilities.first.example = '字' * 31), ['abilities.0.example tooLong 30']);
      expect(issues(BuilderStep.writeSetup, draftOf(PurposeKind.write, 'report')..abilities.first.prompt = '字' * 501), ['abilities.0.prompt tooLong 500']);
    });

    test('英文插件的简介最多 80 个字符，图标是一到两个大写字母', () {
      final draft = exampleOf(PurposeKind.log, 'water', language: 'en').draft.copy()..intro = 'a' * 80;
      expect(issues(BuilderStep.logSetup, draft, language: 'en'), isEmpty);
      expect(issues(BuilderStep.logSetup, draft..intro = 'a' * 81..glyph = 'www', language: 'en'), ['icon.glyph glyph', 'intro tooLong 80']);
    });

    test('重名、数量超过上限', () {
      final draft = draftOf(PurposeKind.log, 'spending')..fields.last.label = '金额';
      expect(issues(BuilderStep.logSetup, draft), ['record.fields.2.label duplicate']);
      draft.fields = List.generate(7, (i) => RecipeFieldDraft(label: '第$i项'));
      expect(issues(BuilderStep.logSetup, draft), ['record.fields tooMany 6']);
    });

    test('选项：太少、太多、太长、重复', () {
      List<String> withOptions(List<String> options) =>
          issues(BuilderStep.logSetup, draftOf(PurposeKind.log, 'spending')..fields[1].options = options);
      expect(withOptions(['吃饭']), ['record.fields.1.options tooFewOptions 6']);
      expect(withOptions(List.generate(7, (i) => '$i')), ['record.fields.1.options tooManyOptions 6']);
      expect(withOptions(['吃饭', '一二三四五六七八九']), ['record.fields.1.options optionTooLong 8']);
      expect(withOptions(['吃饭', '吃饭']), ['record.fields.1.options optionDuplicate']);
    });

    test('提醒：话太长、时间太多', () {
      final draft = draftOf(PurposeKind.remind, 'walk')
        ..remindText = '字' * 101
        ..remindTimes = [for (var i = 0; i < 7; i++) '0$i:00'];
      expect(issues(BuilderStep.remindSetup, draft), ['remind.text tooLong 100']);
      expect(issues(BuilderStep.remindTime, draft), ['remind.times tooManyTimes 6']);
    });

    for (final (language, name, title, howTo, outcome) in [('zh', 8, 20, 150, 60), ('en', 20, 40, 300, 120)]) {
      test('计划里的文字刚好不超和多一个字，按插件的语言取上限（$language）', () {
        RecipeDraft over(int extra) => RecipeDraft(
              name: 'A', glyph: language == 'zh' ? '练' : 'P', intro: 'A',
              plan: PlanDraft(start: 'a' * (30 + extra), stages: [
                PlanStageDraft(
                  name: 'a' * (name + extra),
                  outcome: 'a' * (outcome + extra),
                  practices: [PracticeDraft(title: 'a' * (title + extra), howTo: 'a' * (howTo + extra))],
                ),
              ]),
            );
        for (final step in [BuilderStep.planStages, BuilderStep.more]) {
          expect(issues(step, over(0), language: language), isEmpty, reason: step.name);
          expect(
            issues(step, over(1), language: language),
            [
              'plan.stages.0.name tooLong $name', 'plan.stages.0.practices.0.title tooLong $title',
              'plan.stages.0.practices.0.howTo tooLong $howTo', 'plan.stages.0.outcome tooLong $outcome', 'plan.start tooLong 30',
            ],
            reason: step.name,
          );
        }
      });
    }

    test('Scenario 一周排不下：一段里各项加起来 7 次刚好，8 次就指出是哪一段', () {
      final draft = pushups();
      final second = draft.plan!.stages[1].practices..add(PracticeDraft(title: '平板支撑', timesPerWeek: 4));
      expect(issues(BuilderStep.planStages, draft), isEmpty);
      second.last.timesPerWeek = 5;
      for (final step in [BuilderStep.planStages, BuilderStep.more]) {
        expect(issues(step, draft), ['plan.stages.1.practices planTooOften 7'], reason: step.name);
      }
    });

    test('计划一共 52 周刚好，53 周太长', () {
      final draft = pushups();
      void weeks(List<int> all) => draft.plan!.stages = [
            for (final n in all) PlanStageDraft(name: '一段', weeks: n, outcome: '能坚持', practices: [PracticeDraft(title: '跑步')]),
          ];
      weeks([12, 12, 12, 12, 4]);
      expect(issues(BuilderStep.planStages, draft), isEmpty);
      weeks([12, 12, 12, 12, 5]);
      for (final step in [BuilderStep.planStages, BuilderStep.more]) {
        expect(issues(step, draft), ['plan.stages planTooLong 52'], reason: step.name);
      }
    });

    test('自己写的内容：太多条、某一条太长', () {
      final draft = draftOf(PurposeKind.daily, 'line')..pool = List.filled(101, '一条');
      expect(issues(BuilderStep.dailyContent, draft), ['daily.pool tooManyLines 100']);
      draft.pool = ['第一条', '字' * 201];
      expect(issues(BuilderStep.dailyContent, draft), ['daily.pool.1 lineTooLong 200']);
    });
  });

  group('更多设置：全部都查', () {
    test('名字、内容、要求、说明一起查，每条都指到那一处', () {
      final draft = draftOf(PurposeKind.log, 'water')
        ..name = ''
        ..daily = RecipeDailySource.model
        ..page = RecipePageShow.text;
      draft.abilities.first.example = '';
      expect(issues(BuilderStep.more, draft), [
        '还差 name name', '还差 abilities.0.example talk', '还差 daily.prompt prompt', '还差 page.text pageText',
      ]);
    });

    test('超长：每天现写的要求、点开看的说明、以前写过的"秘书什么时候用"', () {
      final draft = draftOf(PurposeKind.log, 'water')
        ..daily = RecipeDailySource.model
        ..dailyPrompt = '字' * 501
        ..page = RecipePageShow.text
        ..pageText = '字' * 501;
      draft.abilities.last.when = '字' * 61;
      expect(issues(BuilderStep.more, draft), ['abilities.1.when tooLong 60', 'daily.prompt tooLong 500', 'page.text tooLong 500']);
    });

    test('以前写过"秘书什么时候用"的旧插件，没有例句也可以', () {
      final draft = draftOf(PurposeKind.log, 'water');
      draft.abilities.last
        ..example = ''
        ..when = '用户问最近喝了多少水时';
      expect(issues(BuilderStep.more, draft), isEmpty);
      expect(issues(BuilderStep.logTalk, draft), isEmpty);
    });

    test('要用到记过的内容，却没有要记的', () {
      final draft = draftOf(PurposeKind.log, 'water')
        ..hasRecord = false
        ..fields.clear();
      expect(issues(BuilderStep.more, draft), [
        '还差 abilities.0.action saves', '还差 abilities.1.action saves', '还差 daily.source saves', '还差 page.show saves',
      ]);
    });

    test('帮我写东西点错"要记东西"、勾了带最近的、又改回不记：还认得出是帮我写', () {
      expect(purposeOf(draftOf(PurposeKind.write, 'report')..abilities.first.recentDays = 7), PurposeKind.write);
    });

    test('不记东西时，勾着的"带上记过的"不算，也不发给后端；改回来还在', () {
      final draft = draftOf(PurposeKind.inbox, 'inbox')
        ..hasRecord = false
        ..page = RecipePageShow.none;
      draft.abilities.removeAt(0);
      expect(issues(BuilderStep.more, draft), isEmpty);
      expect((draft.toJson()['abilities'] as List).single, isNot(contains('recentDays')));
      draft.hasRecord = true;
      expect((draft.toJson()['abilities'] as List).single, containsPair('recentDays', 31));
    });

    test('点开看写好的内容，每天那张却不是写好的内容；三样都没有', () {
      expect(issues(BuilderStep.more, draftOf(PurposeKind.daily, 'line')..daily = RecipeDailySource.none), ['page.show pagePool']);
      final empty = RecipeDraft(name: '空的', glyph: '空', intro: '空的');
      expect(issues(BuilderStep.more, empty), ['还差 abilities nothing']);
      expect(issues(BuilderStep.more, empty.copy()..remindOn = true..remindTimes = ['09:00']..remindDays = [1]..remindText = '喝水'), isEmpty,
          reason: '只有提醒也算一样');
      expect(issues(BuilderStep.more, empty.copy()..plan = PlanDraft.fromJson(planJson())), isEmpty, reason: '只有练习计划也算一样');
      expect(issues(BuilderStep.more, empty..abilities = List.generate(4, (_) => RecipeAbilityDraft(when: '随时'))..hasRecord = true..fields = [RecipeFieldDraft(label: '事')]),
          ['abilities tooManyAbilities 3']);
    });
  });

  group('计划的问题怎么说', () {
    List<String> lines(BuilderStep step, RecipeDraft draft) => footerLines(zhL10n, issuesOf(step, draft, info.limits, 'zh'));

    test('没填的并成一行"还差"', () {
      expect(lines(BuilderStep.planWish, RecipeDraft()), ['还差：让 AI 起草，或者自己写']);
      expect(lines(BuilderStep.planStages, pushups()..plan = PlanDraft()),
          ['还差：写一下这一段叫什么、写一下练什么、写一下练到什么程度、写一句你会怎么说']);
    });

    test('一共太多周没有输入框可标，写在按钮上方；一周太多次写在那张卡上，这里不重复', () {
      final draft = pushups();
      draft.plan!.stages.first
        ..weeks = 60
        ..practices.first.timesPerWeek = 8;
      final all = issuesOf(BuilderStep.planStages, draft, info.limits, 'zh');
      expect({for (final i in all) i.path: issueText(zhL10n, i)},
          {'plan.stages.0.practices': '一周最多练 7 次', 'plan.stages': '一共最多 52 周'});
      expect(footerLines(zhL10n, all), ['一共最多 52 周']);
    });
  });

  group('有记录时', () {
    test('原来的选项少了一个或改了：不对；只加没有问题；新加的项不管', () {
      final before = [
        RecipeFieldDraft(key: 'f1', label: '花在哪', type: RecipeFieldType.choice, options: ['吃饭', '交通']),
      ];
      List<String> check(List<String> options) => issuesOf(
            BuilderStep.logSetup,
            draftOf(PurposeKind.log, 'water')
              ..fields = [
                RecipeFieldDraft(key: 'f1', label: '花在哪', type: RecipeFieldType.choice, options: options),
                RecipeFieldDraft(label: '和谁', type: RecipeFieldType.choice, options: ['家人', '同事']),
              ],
            info.limits, 'zh',
            recorded: before,
          ).map((i) => '${i.path} ${i.problem.name}').toList();
      expect(check(['吃饭', '交通', '看病']), isEmpty);
      expect(check(['交通', '吃饭']), isEmpty);
      expect(check(['吃饭', '看病']), ['record.fields.0.options optionLocked']);
    });
  });

  group('按 path 找到能改的那一步', () {
    BuilderStep? go(PurposeKind? kind, String path) => stepForPath(kind, path);

    test('Scenario 后端发现的问题能直接去改：名字回到填名字的那一步', () {
      expect([for (final k in PurposeKind.values) go(k, 'name')], [
        BuilderStep.logSetup, BuilderStep.dailySetup, BuilderStep.writeSetup, BuilderStep.inboxSetup, BuilderStep.remindSetup,
        BuilderStep.planStages,
      ]);
      for (final path in ['intro', 'icon.glyph', 'icon.color']) {
        expect(go(PurposeKind.log, path), BuilderStep.logSetup);
      }
    });

    test('要记的、两句话、要求、每天的内容各回各的步', () {
      expect(go(PurposeKind.log, 'record.fields.0.label'), BuilderStep.logSetup);
      expect(go(PurposeKind.log, 'abilities.1.example'), BuilderStep.logTalk);
      expect(go(PurposeKind.write, 'abilities.0.prompt'), BuilderStep.writeSetup);
      expect(go(PurposeKind.write, 'abilities.0.example'), BuilderStep.writeTalk);
      expect(go(PurposeKind.daily, 'daily.pool.3'), BuilderStep.dailyContent);
      expect(go(PurposeKind.daily, 'daily.prompt'), BuilderStep.dailyContent);
      expect(go(PurposeKind.inbox, 'abilities.0.example'), BuilderStep.inboxSetup);
    });

    test('提醒的：记东西有自己的一步，到点叫我分两步，别的几类进更多设置', () {
      expect(go(PurposeKind.log, 'remind.text'), BuilderStep.logRemind);
      expect(go(PurposeKind.log, 'remind.times'), BuilderStep.logRemind);
      expect(go(PurposeKind.remind, 'remind.text'), BuilderStep.remindSetup);
      expect(go(PurposeKind.remind, 'remind.days'), BuilderStep.remindTime);
      expect(go(PurposeKind.write, 'remind.text'), BuilderStep.more);
    });

    test('按周练习：计划的每一处和名字、图标、简介，都回改计划那一步', () {
      for (final path in [
        'plan.start', 'plan.stages', 'plan.stages.0.name', 'plan.stages.1.weeks', 'plan.stages.0.outcome', 'plan.stages.2.practices',
        'plan.stages.0.practices.0.title', 'plan.stages.0.practices.0.timesPerWeek', 'plan.stages.0.practices.0.minutes',
        'plan.stages.0.practices.0.howTo', 'intro', 'icon.glyph', 'icon.color',
      ]) {
        expect(go(PurposeKind.practice, path), BuilderStep.planStages, reason: path);
        expect(go(null, path), BuilderStep.more, reason: '混着搭的 $path');
      }
      expect(go(PurposeKind.practice, 'abilities'), BuilderStep.more);
    });

    test('这一类的几步里改不了的，进更多设置；认不出用途的都进更多设置', () {
      expect(go(PurposeKind.inbox, 'record.fields.0.label'), BuilderStep.more);
      expect(go(PurposeKind.log, 'abilities.0.when'), BuilderStep.more);
      expect(go(PurposeKind.inbox, 'abilities.1.prompt'), BuilderStep.more);
      expect(go(PurposeKind.daily, 'page.show'), BuilderStep.more);
      expect(go(null, 'name'), BuilderStep.more);
    });

    test('到 20 个上限和填的内容无关，没有地方可改', () {
      expect(go(PurposeKind.log, 'plugins'), isNull);
      expect(go(PurposeKind.log, ''), BuilderStep.more);
    });
  });

  test('只看几点和哪几天、不管说什么：时间按先后排、不重复；哪几天写成每天、工作日或者自己选', () {
    final draft = draftOf(PurposeKind.remind, 'walk');
    addRemindTime(draft, '09:30');
    addRemindTime(draft, '15:00');
    expect(draft.remindTimes, ['09:30', '10:00', '15:00']);
    toggleRemindDay(draft, 3);
    toggleRemindDay(draft, 7);
    expect(draft.remindDays, [1, 2, 4, 5, 7]);
    expect([for (final days in [everyDay, workdays, <int>[], [1, 3]]) remindDaysOf(days).name], ['every', 'workdays', 'custom', 'custom']);
  });

  group('第一次打开提醒先填好', () {
    test('每天 21:00 和一句问话，给早就建好的体重插件加提醒也是；改过再关再开，改过的还在', () {
      final draft = draftOf(PurposeKind.log, 'weight');
      turnRemind(draft, true, 'zh');
      expect([draft.remindOn, draft.remindTimes, draft.remindDays, draft.remindText], [true, ['21:00'], everyDay, '今天体重多少？']);
      draft
        ..remindTimes = ['22:00']
        ..remindDays = [6]
        ..remindText = '称了吗？';
      turnRemind(draft, false, 'zh');
      turnRemind(draft, true, 'zh');
      expect([draft.remindTimes, draft.remindDays, draft.remindText], [['22:00'], [6], '称了吗？']);
    });

    test('问话用插件自己的语言写', () {
      final draft = exampleOf(PurposeKind.log, 'weight', language: 'en').draft.copy();
      turnRemind(draft, true, 'en');
      expect(draft.remindText, 'Weight today?');
    });

    test('例子自带的时间不动', () {
      final draft = draftOf(PurposeKind.log, 'after-work');
      turnRemind(draft, false, 'zh');
      turnRemind(draft, true, 'zh');
      expect([draft.remindTimes, draft.remindDays], [['17:30'], workdays]);
    });

    test('周报没有现成的问话，等用户写', () {
      final draft = draftOf(PurposeKind.write, 'report');
      turnRemind(draft, true, 'zh');
      expect(issues(BuilderStep.more, draft), ['还差 remind.text remindText']);
    });
  });

  group('能代填的先代填', () {
    AutoFill start(PurposeKind kind, String id, RecipeDraft draft) =>
        AutoFill(purpose(kind), 'zh', exampleOf(kind, id).start())..apply(draft);

    test('Scenario 给体重开提醒：例子的问话先放好，还没开就不发', () {
      final draft = exampleOf(PurposeKind.log, 'weight').start();
      start(PurposeKind.log, 'weight', draft);
      expect([draft.remindOn, draft.remindText, draft.toJson().containsKey('remind')], [false, '今天体重多少？', false]);
      turnRemind(draft, true, 'zh');
      expect(draft.toJson()['remind'], {'times': ['21:00'], 'days': everyDay, 'text': '今天体重多少？'});
    });

    test('Scenario 提醒的话跟着第一项变：自己改过之后不再变', () {
      final draft = exampleOf(PurposeKind.log, 'custom').start();
      final auto = start(PurposeKind.log, 'custom', draft);
      String item(String label, RecipeFieldType type) {
        draft.fields.first
          ..label = label
          ..type = type;
        auto.apply(draft);
        return draft.remindText;
      }

      expect(item('个数', RecipeFieldType.number), '今天个数多少？');
      expect(item('俯卧撑', RecipeFieldType.number), '今天俯卧撑多少？');
      expect(item('早起', RecipeFieldType.boolean), '今天早起了吗？');
      draft.name = '心情本';
      expect(item('心情', RecipeFieldType.text), '该记心情本了，说一句就行');

      draft.remindText = '起了没？';
      expect(item('起床', RecipeFieldType.boolean), '起了没？');
    });

    test('例子写好的问话和说法一样，一直留着', () {
      for (final (id, text) in [('water', '今天喝了几杯水？'), ('after-work', '今天最满意的一件事？\n卡在哪了？\n明天先做什么？')]) {
        final draft = exampleOf(PurposeKind.log, id).start();
        final auto = start(PurposeKind.log, id, draft);
        auto.apply(draft
          ..name = '我的本子'
          ..fields.first.label = '别的');
        expect(draft.remindText, text);
      }
    });

    test('到点叫我：简介写好，说的话等用户写；没有名字时图标用"叫"', () {
      final draft = exampleOf(PurposeKind.remind, 'own').start();
      start(PurposeKind.remind, 'own', draft);
      expect([draft.glyph, draft.intro, draft.remindText], ['叫', '到点叫你一声', '']);
    });

    test('Scenario 只写了名字和一项：图标、简介、两句话都写好，每一步都没有问题', () {
      final draft = draftOf(PurposeKind.log, 'custom');
      final auto = start(PurposeKind.log, 'custom', draft);
      expect([draft.glyph, draft.intro, draft.abilities[0].example, draft.abilities[1].example], ['记', '说一句，就记下', '', ''],
          reason: '名字和要记的都没写时，两句话先空着');
      draft.name = '俯卧撑';
      draft.fields.first
        ..label = '个数'
        ..type = RecipeFieldType.number
        ..unit = '个';
      auto.apply(draft);
      expect(draft.glyph, '俯');
      expect(draft.intro, '说一句，就记下个数');
      expect(draft.abilities.map((a) => a.example), ['记一下个数 10个', '最近俯卧撑怎么样']);
      for (final step in stepsOf(PurposeKind.log)) {
        expect(issues(step, draft), isEmpty, reason: step.name);
      }
    });

    test('"是/否"的提示照着填，替用户写好的话是通顺的', () {
      final draft = draftOf(PurposeKind.log, 'custom');
      final auto = start(PurposeKind.log, 'custom', draft);
      draft.fields.first
        ..label = '早起'
        ..type = RecipeFieldType.boolean;
      auto.apply(draft);
      expect(draft.abilities.first.example, '记一下，早起了');
    });

    test('"记的时候"按第一项的类型写', () {
      String say(RecipeFieldType type, {List<String> options = const []}) {
        final draft = draftOf(PurposeKind.log, 'custom');
        final auto = start(PurposeKind.log, 'custom', draft);
        draft.fields.first
          ..label = '打卡'
          ..type = type
          ..options = options;
        auto.apply(draft);
        return draft.abilities.first.example;
      }

      expect(say(RecipeFieldType.text), '记一下打卡');
      expect(say(RecipeFieldType.boolean), '记一下，打卡了');
      expect(say(RecipeFieldType.choice, options: ['早上', '晚上']), '记一下打卡：早上');
      expect(say(RecipeFieldType.number), '记一下打卡 10');
    });

    test('英文插件用英文写，图标取第一个字母', () {
      final draft = exampleOf(PurposeKind.log, 'custom', language: 'en').draft.copy();
      final en = builderInfo('en').purposes.first;
      final auto = AutoFill(en, 'en', exampleOf(PurposeKind.log, 'custom', language: 'en').draft)..apply(draft);
      draft.name = 'push-ups';
      draft.fields.first
        ..label = 'Reps'
        ..type = RecipeFieldType.number;
      auto.apply(draft);
      expect([draft.glyph, draft.intro], ['P', 'Say it and your Reps is saved']);
      expect(draft.abilities.map((a) => a.example), ['Log Reps: 10', "How's push-ups lately?"]);
    });

    test('Scenario 改过的不再自动变：图标改成"撑"，再改名字也不动；清空了也算改过', () {
      final draft = draftOf(PurposeKind.log, 'custom');
      final auto = start(PurposeKind.log, 'custom', draft);
      draft.name = '俯卧撑';
      draft.fields.first.label = '个数';
      auto.apply(draft);
      expect(draft.abilities.first.example, '记一下个数');
      draft.glyph = '撑';
      draft.abilities.first.example = '';
      auto.apply(draft);
      draft.name = '仰卧起坐';
      draft.fields.first.label = '次数';
      auto.apply(draft);
      expect(draft.glyph, '撑');
      expect(draft.abilities.first.example, '');
      expect(draft.abilities.last.example, '最近仰卧起坐怎么样', reason: '没碰过的还跟着变');
    });

    test('"更多设置"里删掉一项、换了做法：不出错，剩下的那句照样跟着变', () {
      final draft = draftOf(PurposeKind.log, 'custom');
      final auto = start(PurposeKind.log, 'custom', draft);
      draft.abilities.removeAt(0);
      draft
        ..name = '俯卧撑'
        ..fields.first.label = '个数';
      auto.apply(draft);
      expect(draft.abilities.single.example, '最近俯卧撑怎么样');
      draft.abilities.single.action = RecipeAction.askModel;
      draft.name = '仰卧起坐';
      auto.apply(draft);
      expect(draft.abilities.single.example, '最近俯卧撑怎么样', reason: '换成让 AI 写之后不再替他写');
      draft.abilities.clear();
      auto.apply(draft..name = '跑步');
    });

    test('例子自带的图标和简介：名字和第一项没改时先不动，改了就照新内容写；说法一直留着', () {
      final draft = draftOf(PurposeKind.log, 'water');
      final auto = start(PurposeKind.log, 'water', draft);
      draft.fields.first.unit = '毫升';
      auto.apply(draft);
      expect([draft.glyph, draft.intro], ['水', '喝水，说一句就记下']);
      draft
        ..name = '俯卧撑'
        ..fields.first.label = '个数';
      auto.apply(draft);
      expect([draft.glyph, draft.intro], ['俯', '说一句，就记下个数'], reason: '不能还写着喝水');
      expect(draft.abilities.first.example, '刚喝了两杯水');
      draft.name = '';
      auto.apply(draft);
      expect(draft.glyph, '记', reason: '名字里没有字时用这一类自己的字');
      draft
        ..name = '喝水记录'
        ..fields.first.label = '杯数';
      auto.apply(draft);
      expect([draft.glyph, draft.intro], ['水', '喝水，说一句就记下'], reason: '改回来还是原来的');
      draft
        ..intro = '多喝水，少生病'
        ..name = '喝水本';
      auto.apply(draft);
      expect(draft.intro, '多喝水，少生病', reason: '自己写过的不动');
    });

    test('例子的简介以后端给的为准：每一类没改过内容时都不换成 App 里那句', () {
      for (final purpose in builderInfo().purposes) {
        final example = purpose.examples.first.draft.copy()..intro = '后端新写的一句';
        final draft = example.copy();
        AutoFill(purpose, 'zh', example).apply(draft);
        expect(draft.intro, '后端新写的一句', reason: purpose.kind.name);
      }
    });

    test('每天给我一条：换成让 AI 写，简介跟着换；换回来也换回来', () {
      final draft = draftOf(PurposeKind.daily, 'line');
      final auto = start(PurposeKind.daily, 'line', draft);
      auto.apply(draft..daily = RecipeDailySource.model);
      expect(draft.intro, '每天由 AI 写一条');
      auto.apply(draft..daily = RecipeDailySource.pool);
      expect(draft.intro, '每天给你一条');
    });

    test('自己写：简介按用途写一句；代填的都不超过上限', () {
      final own = draftOf(PurposeKind.write, 'own');
      start(PurposeKind.write, 'own', own);
      expect(own.intro, '按你的要求写，写好直接用');
      final long = draftOf(PurposeKind.log, 'custom');
      final auto = start(PurposeKind.log, 'custom', long);
      long.name = '字' * 12;
      long.fields.first
        ..label = '字' * 8
        ..type = RecipeFieldType.choice
        ..options = ['选' * 8, '二'];
      auto.apply(long);
      for (final step in stepsOf(PurposeKind.log)) {
        expect(issues(step, long), isEmpty, reason: step.name);
      }
    });
  });

  group('能代填的先代填：按周练习', () {
    /// 点了一个例子，还没有计划
    (RecipeDraft, AutoFill) start([String language = 'zh']) {
      final draft = exampleOf(PurposeKind.practice, 'own', language: language).start();
      final auto = AutoFill(builderInfo(language).purposes.firstWhere((p) => p.kind == PurposeKind.practice), language, draft.copy())
        ..apply(draft);
      return (draft, auto);
    }

    /// 点了"自己写"
    (RecipeDraft, AutoFill) own([String language = 'zh']) {
      final (draft, auto) = start(language);
      addPlan(draft, language);
      auto.planReplaced(draft, byAi: false);
      return (draft, auto);
    }

    /// AI 起草好了一份
    void drafted(RecipeDraft draft, AutoFill auto, String name, String say) {
      draft
        ..name = name
        ..plan = (PlanDraft.fromJson(planJson())..start = say);
      auto.planReplaced(draft, byAi: true);
    }

    test('还没有计划：图标用"练"，简介和说法先空着', () {
      final (draft, _) = start();
      expect([draft.glyph, draft.intro, draft.plan], ['练', '', null]);
    });

    test('Scenario 开始的那句话已经写好：自己写的跟着名字变，自己改过之后不再变', () {
      final (draft, auto) = own();
      expect(draft.plan!.start, '', reason: '还没有名字，先空着');
      auto.apply(draft..name = '引体');
      expect(draft.plan!.start, '开始练引体');
      auto.apply(draft..name = '引体向上 ');
      expect(draft.plan!.start, '开始练引体向上');
      draft.plan!.start = '练起来';
      auto.apply(draft);
      auto.apply(draft..name = '俯卧撑');
      expect(draft.plan!.start, '练起来');
    });

    test('Scenario 自己写：名字"练字"，说法是"开始练字"，不多写一个"练"', () {
      final (draft, auto) = own();
      auto.apply(draft..name = '练字');
      expect(draft.plan!.start, '开始练字');
      draft.plan!.stages.single
        ..name = '基本笔画'
        ..outcome = '横平竖直'
        ..practices.single.title = '临帖一页';
      auto.apply(draft);
      for (final step in stepsOf(PurposeKind.practice)) {
        expect(issues(step, draft), isEmpty, reason: step.name);
      }
    });

    test('AI 起草的用它给的说法，改名字也不动', () {
      final (draft, auto) = start();
      drafted(draft, auto, '背单词', '开始背单词');
      auto.apply(draft..name = '背四级单词');
      expect(draft.plan!.start, '开始背单词');
    });

    test('先自己写、再让 AI 起草：它给的说法正好和我们写的一样，也当作用户写的，不再动', () {
      final (draft, auto) = own();
      auto.apply(draft..name = '俯卧撑');
      drafted(draft, auto, '俯卧撑', '开始练俯卧撑');
      auto.apply(draft..name = '俯卧撑进阶');
      expect(draft.plan!.start, '开始练俯卧撑');
    });

    test('图标跟着名字；简介按段算：Scenario 改短一段，周数跟着变；各段次数不同写成 3–4', () {
      final (draft, auto) = start();
      drafted(draft, auto, '俯卧撑', '开始练俯卧撑');
      final stages = draft.plan!.stages;
      String after(void Function() change) {
        change();
        auto.apply(draft);
        return draft.intro;
      }

      expect([draft.glyph, draft.intro], ['俯', '一共 12 周，每周 3 次']);
      expect(after(() => stages.first.weeks = 2), '一共 10 周，每周 3 次');
      expect(after(() => stages[1].practices.single.timesPerWeek = 4), '一共 10 周，每周 3–4 次');
      expect(after(() => stages.last.practices.add(PracticeDraft(timesPerWeek: 2))), '一共 10 周，每周 3–5 次', reason: '一段里几项加起来算');
      expect(after(() => draft.intro = '练就完了'), '练就完了');
      expect(after(() => stages.removeLast()), '练就完了', reason: '自己写过的不动');
    });

    test('英文插件用英文写', () {
      final (draft, auto) = own('en');
      auto.apply(draft..name = 'guitar');
      expect([draft.glyph, draft.intro, draft.plan!.start], ['G', '4 weeks, 3× a week', 'Start guitar']);
      auto.apply(draft..plan!.stages.single.weeks = 1);
      expect(draft.intro, '1 week, 3× a week');
    });

    test('代填的都不超过上限：名字最长、一共 52 周', () {
      for (final language in ['zh', 'en']) {
        final (draft, auto) = own(language);
        draft
          ..name = (language == 'zh' ? '字' : 'n') * 12
          ..plan!.stages = [
            for (final weeks in [12, 12, 12, 12, 4])
              PlanStageDraft(name: '1', outcome: '1', weeks: weeks, practices: [PracticeDraft(title: '1', timesPerWeek: weeks ~/ 2 + 1)]),
          ];
        auto.apply(draft);
        expect(issues(BuilderStep.planStages, draft, language: language), isEmpty);
      }
    });

    test('在"更多设置"里去掉计划又放回同一份：自己写的说法还跟着名字变，去掉的时候改了名字也一样；自己改过的不动', () {
      final (draft, auto) = own();
      void change(void Function(RecipeDraft d) change) {
        change(draft);
        auto.apply(draft);
      }

      change((d) => d.name = '引体');
      final plan = draft.plan;
      change((d) => d.plan = null);
      change((d) => d.plan = plan);
      expect([draft.plan!.start, draft.intro], ['开始练引体', '一共 4 周，每周 3 次']);
      change((d) => d.name = '引体向上');
      expect(draft.plan!.start, '开始练引体向上');

      change((d) => d.plan = null);
      change((d) => d.name = '俯卧撑');
      change((d) => d.plan = plan);
      expect(draft.plan!.start, '开始练俯卧撑');

      change((d) => d.plan!.start = '练起来');
      change((d) => d.plan = null);
      change((d) => d.plan = plan);
      change((d) => d.name = '引体');
      expect(draft.plan!.start, '练起来');
    });

    test('在"更多设置"里去掉计划不出错；再加一份空的，说法按名字先写好一次', () {
      final (draft, auto) = start();
      drafted(draft, auto, '俯卧撑', '练起来');
      auto.apply(draft..plan = null);
      expect(draft.intro, '');
      addPlan(draft, 'zh');
      auto.apply(draft);
      expect([draft.plan!.start, draft.plan!.stages.length, draft.intro], ['开始练俯卧撑', 1, '一共 4 周，每周 3 次']);
      final log = draftOf(PurposeKind.log, 'weight');
      addPlan(log, 'zh');
      expect(log.plan!.start, '开始练体重记录', reason: '别的几类也能加');
    });
  });

  test('代填和检查共用一份上限：英文代填的句子取最长时也不超', () {
    final en = builderInfo('en');
    final draft = exampleOf(PurposeKind.log, 'custom', language: 'en').draft.copy();
    final auto = AutoFill(en.purposes.first, 'en', exampleOf(PurposeKind.log, 'custom', language: 'en').draft)..apply(draft);
    draft.name = 'n' * 12;
    draft.fields.first
      ..label = 'L' * 8
      ..type = RecipeFieldType.choice
      ..options = ['o' * 8, 'p'];
    auto.apply(draft);
    expect(issues(BuilderStep.logTalk, draft, language: 'en'), isEmpty);
    expect(issues(BuilderStep.logSetup, draft, language: 'en'), isEmpty);
    expect(issues(BuilderStep.logRemind, draft..remindOn = true..remindTimes = ['21:00']..remindDays = everyDay, language: 'en'), isEmpty);
  });
}
