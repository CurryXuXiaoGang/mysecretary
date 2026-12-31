import 'dart:async';
import 'package:dio/dio.dart' show RequestOptions;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/models/recipe_plan_draft.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/builder_controller.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/builder_flow.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/providers/plugin_builder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/builder_fixtures.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('切换界面语言后重新取用途和例子，请求带新的语言', () async {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
    final http = FakeHttp()
      ..body = {'canCreate': true, 'purposes': [], 'colors': <String>[], 'limits': <String, int>{}};
    ApiService().init(httpClientAdapter: http);
    final container = ProviderContainer(
      overrides: [languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh'))],
    );
    addTearDown(container.dispose);
    container.listen(pluginBuilderInfoProvider, (_, __) {});
    await container.read(pluginBuilderInfoProvider.future);
    await container.read(languageProvider.notifier).choose('en');
    await container.read(pluginBuilderInfoProvider.future);
    expect(http.requests.map((r) => r.headers['Accept-Language']), ['zh', 'en']);
  });

  test('没取到的不留着：离开列表再进来会重新取，"新建插件"不会一直不见；取到了就不再取', () async {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
    var broken = true;
    final http = FakeHttp()
      ..statusOf = ((_) => broken ? 500 : 200)
      ..body = {'canCreate': true, 'purposes': [], 'colors': <String>[], 'limits': <String, int>{}};
    ApiService().init(httpClientAdapter: http);
    final container = ProviderContainer(
      overrides: [languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh'))],
    );
    addTearDown(container.dispose);
    /// 进一次列表页再离开
    Future<bool> visit() async {
      final page = container.listen(pluginBuilderInfoProvider, (_, __) {});
      try {
        return (await container.read(pluginBuilderInfoProvider.future)).canCreate;
      } catch (_) {
        return false;
      } finally {
        page.close();
        await container.pump();
      }
    }
    expect(await visit(), isFalse);
    broken = false;
    expect(await visit(), isTrue);
    final requests = http.requests.length;
    expect(await visit(), isTrue);
    expect(http.requests, hasLength(requests));
  });

  group('按周练习', () {
    late FakeHttp http;

    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
      http = FakeHttp()
        ..bodyOf = (options) => switch (options.path) {
              '/plugins/mine/plan-draft' => {'name': '俯卧撑', ...planJson()},
              '/plugins/mine' => {'id': 'u-abc12345'},
              _ => {'scenes': <Object>[]},
            };
      ApiService().init(httpClientAdapter: http);
    });

    /// 新建，选好了按周练习
    BuilderController open([String language = 'zh']) {
      final info = builderInfo(language);
      return BuilderController(info, language)..choose(info.purposes.firstWhere((p) => p.kind == PurposeKind.practice));
    }

    /// 打开已经建好的俯卧撑；change 是和只有计划时不一样的几处，language 是插件自己的语言
    BuilderController edit([void Function(RecipeDraft d)? change, String language = 'zh']) {
      final draft = RecipeDraft(name: '俯卧撑', glyph: '俯', intro: '一共 12 周，每周 3 次', plan: PlanDraft.fromJson(planJson()));
      change?.call(draft);
      return BuilderController.edit(builderInfo(), language, 'u-abc12345', draft, hasRecords: false);
    }

    /// 起草没成功，后端说了原因
    void refuse(int status, String message) => http
      ..statusOf = ((_) => status)
      ..body = {'message': message}
      ..bodyOf = null;

    test('选了按周练习，先问想练什么：例子的话已经填好，还没有计划就不能往下走', () {
      final c = open();
      expect([c.step, c.progress, c.exampleId], [BuilderStep.planWish, (2, 4), 'pushups']);
      expect(c.wish, '12 周练好俯卧撑。现在一次只能做 5 个，每周能练 3 次，每次 20 分钟');
      expect(c.issues.map((i) => i.problem), [BuilderProblem.planMissing]);
      expect([c.canDraft, c.drafting, c.draftError, c.planByAi], [true, false, null, false]);
    });

    test('Scenario 一句话起草：发的只有那段话和语言，写好就进第 3 步，名字、每一段和说法都填好', () async {
      final c = open()..wish = ' 12 周练好俯卧撑\n';
      await c.draftPlan();
      final request = http.requests.single;
      expect([request.method, request.path], ['POST', '/plugins/mine/plan-draft']);
      expect(request.data, {'wish': '12 周练好俯卧撑', 'language': 'zh'});
      expect(request.receiveTimeout, const Duration(seconds: 60), reason: '服务端最多写 50 秒');
      expect([c.step, c.progress, c.drafting, c.planByAi], [BuilderStep.planStages, (3, 4), false, true]);
      expect(c.draft.toJson(), {
        'name': '俯卧撑', 'icon': {'glyph': '俯', 'color': '#DB2777'}, 'intro': '一共 12 周，每周 3 次', 'abilities': <Object>[],
        'plan': planJson(),
      });
      expect(c.issues, isEmpty);
    });

    test('Scenario 按周练习一共四步：起草好什么都不改，一路点到保存；那段话不跟着存', () async {
      final c = open();
      await c.draftPlan();
      c.next();
      expect([c.step, c.progress], [BuilderStep.result, (4, 4)]);
      await pumpEventQueue();
      expect(await c.save(), 'u-abc12345');
      expect(http.requests.last.path, '/plugins/mine');
      expect(http.requests.last.data, {'language': 'zh', ...c.draft.toJson()});
      expect('${http.requests.last.data}', isNot(contains(c.wish)));
    });

    test('正在起草时不能再点，连着点两下只发一次', () async {
      final written = Completer<void>();
      http.beforeFetch = (_) => written.future;
      final c = open();
      final first = c.draftPlan();
      expect([c.drafting, c.canDraft, c.step], [true, false, BuilderStep.planWish]);
      await c.draftPlan();
      written.complete();
      await first;
      expect(http.requests, hasLength(1));
      expect(c.drafting, isFalse);
    });

    for (final (name, status, reason) in [
      ('没起草出来', 502, '这次没起草出来，没有扣点。可以再试一次，或者自己写'),
      ('点数不够', 402, '点数不够，充值后才能让 AI 写'),
    ]) {
      test('Scenario $name：说明原因，写的那段话还在，能再试；改了那段话、起草好了、改成自己写了，就不再显示原因', () async {
        final c = open()..wish = '跑 5 公里';
        final good = http.bodyOf;
        refuse(status, reason);
        await c.draftPlan();
        expect([c.draftError, c.wish, c.step, c.draft.plan, c.drafting, c.canDraft],
            [reason, '跑 5 公里', BuilderStep.planWish, null, false, true]);
        c.wish = '跑 10 公里';
        expect(c.draftError, isNull);
        c.wish = '跑 5 公里';
        expect(c.draftError, reason);

        final own = open();
        await own.draftPlan();
        expect(own.draftError, reason);
        own
          ..writeOwnPlan()
          ..back();
        expect([own.step, own.draftError], [BuilderStep.planWish, null], reason: '改成自己写了');

        http
          ..statusOf = ((_) => 200)
          ..bodyOf = good;
        await c.draftPlan();
        expect([c.draftError, c.step], [null, BuilderStep.planStages]);
      });

      test('等的时候改了那段话，后来$name：照样说明原因，之后再改才不显示', () async {
        final answered = Completer<void>();
        refuse(status, reason);
        http.beforeFetch = (_) => answered.future;
        final c = open()..wish = '跑 5 公里';
        final drafting = c.draftPlan();
        c.wish = '跑 5 公里，每周 3 次';
        answered.complete();
        await drafting;
        expect([c.draftError, c.wish, c.canDraft], [reason, '跑 5 公里，每周 3 次', true]);
        c.wish = '跑 5 公里，每周 4 次';
        expect(c.draftError, isNull);
      });
    }

    test('Scenario 已经有一份再起草：没起草出来时原来那份不动；写好的把名字、说法、每一段整个换掉，自己改过的图标、颜色和简介不动', () async {
      final c = open();
      await c.draftPlan();
      c.edit((d) => d
        ..name = '俯卧撑计划'
        ..plan!.start = '开练'
        ..plan!.stages.removeLast());
      final mine = c.draft.toJson();
      c.back();
      expect([c.step, c.issues, c.canDraft], [BuilderStep.planWish, isEmpty, true], reason: '有计划了，不起草也能往下走');

      refuse(502, '这次没起草出来');
      await c.draftPlan();
      expect([c.step, c.draftError, c.planByAi], [BuilderStep.planWish, '这次没起草出来', true]);
      expect(c.draft.toJson(), mine);

      http
        ..statusOf = ((_) => 200)
        ..body = {
          'name': '跑步', 'start': '开始跑步',
          'stages': [{'name': '热身', 'weeks': 2, 'outcome': '不喘', 'practices': [{'title': '慢跑', 'timesPerWeek': 2, 'minutes': 30}]}],
        };
      await c.draftPlan();
      expect([c.step, c.draft.name, c.draft.plan!.start, c.draft.plan!.stages.map((s) => s.name)],
          [BuilderStep.planStages, '跑步', '开始跑步', ['热身']]);
      expect([c.draft.glyph, c.draft.intro], ['跑', '一共 2 周，每周 2 次']);

      c
        ..edit((d) => d
          ..name = '晨跑'
          ..glyph = '晨'
          ..color = '#059669'
          ..intro = '早起跑一跑')
        ..back();
      await c.draftPlan();
      expect([c.draft.name, c.draft.glyph, c.draft.color, c.draft.intro], ['跑步', '晨', '#059669', '早起跑一跑']);
    });

    for (final (how, leave) in <(String, void Function(BuilderController))>[
      ('点上一步', (c) => c.back()),
      ('离开这一页', (c) => c.dispose()),
      ('界面调 cancelDraft', (c) => c.cancelDraft()),
    ]) {
      test('Scenario 起草到一半走开（$how）：请求断开，不算没起草出来，晚到的也不用', () async {
        late RequestOptions asked;
        final written = Completer<void>();
        http.beforeFetch = (options) {
          asked = options;
          return written.future;
        };
        final c = open();
        final drafting = c.draftPlan();
        await pumpEventQueue();
        expect(asked.cancelToken!.isCancelled, isFalse);
        leave(c);
        expect([asked.cancelToken!.isCancelled, c.drafting], [true, false]);
        await drafting;
        written.complete();
        await pumpEventQueue();
        expect([c.draftError, c.draft.plan, c.draft.name], [null, null, '']);
        expect(c.step, isNot(BuilderStep.planStages));
      });
    }

    test('起草到一半退回第一步，再选按周练习：那段话还在，能再起草', () async {
      final written = Completer<void>();
      http.beforeFetch = (_) => written.future;
      final c = open()..wish = '跑 5 公里';
      final drafting = c.draftPlan();
      c
        ..back()
        ..choose(c.info.purposes.firstWhere((p) => p.kind == PurposeKind.practice));
      await drafting;
      expect([c.step, c.wish, c.draftError, c.canDraft], [BuilderStep.planWish, '跑 5 公里', null, true]);
      written.complete();
      await c.draftPlan();
      expect(c.step, BuilderStep.planStages);
    });

    test('写的时候换去看别的例子：写好的放在点的那个例子上，不把人带走；各个例子的话和计划都留着', () async {
      final written = Completer<void>();
      http.beforeFetch = (_) => written.future;
      final c = open();
      final drafting = c.draftPlan();
      c.chooseExample('running');
      expect([c.drafting, c.canDraft, c.wish.startsWith('8 周能连续跑 5 公里')], [false, true, true]);
      c.wish = '跑 10 公里';
      written.complete();
      await drafting;
      expect([c.step, c.exampleId, c.draft.plan, c.planByAi], [BuilderStep.planWish, 'running', null, false]);
      c.chooseExample('pushups');
      expect([c.step, c.draft.name, c.draft.intro, c.planByAi, c.issues], [BuilderStep.planWish, '俯卧撑', '一共 12 周，每周 3 次', true, isEmpty]);
      c.chooseExample('running');
      expect([c.wish, c.draft.name], ['跑 10 公里', '']);
    });

    test('写的时候换去看别的例子：没起草出来的原因也在点的那个例子上', () async {
      refuse(502, '这次没起草出来');
      final c = open();
      final drafting = c.draftPlan();
      c.chooseExample('running');
      await drafting;
      expect(c.draftError, isNull);
      c.chooseExample('pushups');
      expect(c.draftError, '这次没起草出来');
    });

    test('那段话空着、超过 300 个字时不能起草，刚好 300 个可以；打字时界面跟着变', () async {
      final c = open();
      var told = 0;
      c.addListener(() => told++);
      for (final (wish, ok) in [('', false), (' \n', false), ('字' * 301, false), ('字' * 300, true), (' ${'字' * 300} ', true)]) {
        c.wish = wish;
        expect(c.canDraft, ok, reason: '${wish.length} 个字');
      }
      expect(told, 5);
      c.wish = '';
      await c.draftPlan();
      expect(http.requests, isEmpty);
    });

    test('Scenario 自己写：不用 AI，第 3 步里只有空的一段；写了名字，说法就好了；一路点到保存', () async {
      final c = open()..writeOwnPlan();
      expect([c.step, c.progress, c.planByAi], [BuilderStep.planStages, (3, 4), false]);
      expect(c.draft.plan!.toJson(), PlanDraft().toJson());
      c.edit((d) => d.name = '练字');
      expect(c.draft.plan!.start, '开始练字');
      c.edit((d) => d.plan!.stages.single
        ..name = '基本笔画'
        ..outcome = '横平竖直'
        ..practices.single.title = '临帖一页');
      expect(c.issues, isEmpty);
      c.next();
      await pumpEventQueue();
      expect(await c.save(), 'u-abc12345');
      expect(http.requests.map((r) => r.path), ['/plugins/mine/preview', '/plugins/mine']);
    });

    test('编辑只有计划的插件：从改计划那一步开始，3/4、4/4，在这一步返回就离开；不说是 AI 写的', () {
      final c = edit();
      expect([c.step, c.progress, c.atEntry, c.planByAi, c.issues], [BuilderStep.planStages, (3, 4), true, false, isEmpty]);
      c.next();
      expect([c.step, c.progress, c.atEntry], [BuilderStep.result, (4, 4), false]);
      c.back();
      expect([c.step, c.atEntry], [BuilderStep.planStages, true]);
      c
        ..next()
        ..fix('plan.stages.1.name');
      expect(c.step, BuilderStep.planStages);
    });

    test('Scenario 编辑时改短了计划：存着的简介正好是按原来的计划写的，跟着周数和次数变；图标、开始时说的话照旧不动', () async {
      final c = edit()..edit((d) => d.plan!.stages.first.weeks = 2);
      expect(c.draft.intro, '一共 10 周，每周 3 次');
      await c.save();
      expect((http.requests.last.data as Map)['intro'], '一共 10 周，每周 3 次', reason: '存出去的就是新的');
      c.edit((d) => d
        ..name = '引体'
        ..plan!.stages[1].practices.single.timesPerWeek = 4);
      expect([c.draft.intro, c.draft.glyph, c.draft.plan!.start], ['一共 10 周，每周 3–4 次', '俯', '开始练俯卧撑']);

      final mixed = edit((d) => d.remindOn = true)..edit((d) => d.plan!.stages.last.weeks = 1);
      expect([mixed.step, mixed.draft.intro], [BuilderStep.more, '一共 9 周，每周 3 次'], reason: '直接打开"更多设置"的也一样');

      final en = edit((d) => d.intro = '12 weeks, 3× a week', 'en')..edit((d) => d.plan!.stages.first.weeks = 2);
      expect(en.draft.intro, '10 weeks, 3× a week', reason: '按插件自己的语言算');
    });

    test('编辑时简介是用户自己写的，或者打开以后改过：改了计划也不动', () {
      for (final mine in ['每天练胸', '一共 12 周，每周 3 次！', '12 weeks, 3× a week']) {
        final c = edit((d) => d.intro = mine)..edit((d) => d.plan!.stages.first.weeks = 2);
        expect(c.draft.intro, mine);
      }
      final c = edit()
        ..edit((d) => d.intro = '练胸')
        ..edit((d) => d.plan!.stages.first.weeks = 2)
        ..edit((d) => d.intro = '一共 10 周，每周 3 次')
        ..edit((d) => d.plan!.stages.first.weeks = 4);
      expect(c.draft.intro, '一共 10 周，每周 3 次', reason: '改过一次就算自己写的');
    });

    test('编辑计划以外还有别的插件：直接打开更多设置', () {
      expect(edit((d) => d.remindOn = true).step, BuilderStep.more);
    });

    test('编辑时在"更多设置"里去掉计划：不再算按周练习，只用"更多设置"改；什么都没有时存不了', () {
      final c = edit()
        ..next()
        ..openMore()
        ..edit((d) => d.plan = null);
      expect([c.draft.intro, c.issues.map((i) => i.problem)], ['', [BuilderProblem.intro, BuilderProblem.nothing]],
          reason: '简介也清空，请用户自己写');
      c.back();
      expect([c.step, c.progress, c.stepFor('name')], [BuilderStep.result, null, BuilderStep.more]);
      c.back();
      expect([c.step, c.atEntry], [BuilderStep.more, true]);
      c.edit((d) => d.plan = PlanDraft.fromJson(planJson()));
      expect([c.draft.intro, c.issues], ['一共 12 周，每周 3 次', isEmpty]);
      c.next();
      expect([c.step, c.progress], [BuilderStep.result, (4, 4)], reason: '加回来又算');
    });

    test('新建时在"更多设置"里去掉计划：再往回是"想练什么"，不会停在没有计划可改的那一步', () async {
      final c = open();
      await c.draftPlan();
      c
        ..next()
        ..openMore()
        ..edit((d) => d.plan = null)
        ..back();
      expect([c.step, c.stepFor('name')], [BuilderStep.result, BuilderStep.more]);
      c.back();
      expect([c.step, c.progress, c.canDraft], [BuilderStep.planWish, (2, 4), true]);
      c.writeOwnPlan();
      expect([c.step, c.planByAi, c.draft.plan!.start], [BuilderStep.planStages, false, '开始练俯卧撑'], reason: '名字还是刚才那个');
      c.edit((d) => d.name = '俯卧撑进阶');
      expect(c.draft.plan!.start, '开始练俯卧撑进阶');
    });

    test('新建时在"更多设置"里把计划换成到点提醒：不再算按周练习，只用"更多设置"改', () {
      final c = open()
        ..writeOwnPlan()
        ..next()
        ..openMore()
        ..edit((d) => turnRemind(d..plan = null, true, 'zh'))
        ..next();
      expect([c.step, c.progress], [BuilderStep.result, null]);
      c.back();
      expect(c.step, BuilderStep.more);
    });

    test('在"更多设置"里换成自己写的一份：不再说是 AI 写的', () async {
      final c = open();
      await c.draftPlan();
      c
        ..next()
        ..openMore()
        ..edit((d) => d.plan = null)
        ..edit((d) => addPlan(d, c.language));
      expect(c.planByAi, isFalse);
    });

    test('英文界面：带上语言，说法和简介用英文', () async {
      final c = open('en')..writeOwnPlan();
      c.edit((d) => d.name = 'Guitar');
      expect([c.draft.plan!.start, c.draft.intro], ['Start Guitar', '4 weeks, 3× a week']);
      c
        ..back()
        ..wish = 'Play a song in 8 weeks';
      await c.draftPlan();
      expect(http.requests.single.data, {'wish': 'Play a song in 8 weeks', 'language': 'en'});
    });
  });
}
