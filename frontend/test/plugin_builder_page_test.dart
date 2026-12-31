import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/models/recipe_plan_draft.dart';
import 'package:mysecretary/pages/plugins/plugin_builder_page.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/builder_controller.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/builder_flow.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/color_dots.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_icon_view.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/builder_fixtures.dart';
import 'support/builder_host.dart';
import 'support/fake_http.dart';
import 'support/reminder_fakes.dart';

/// 已经建了 20 个自己的插件
class _FullPlugins extends FakePlugins {
  _FullPlugins() {
    state = PluginsState(plugins: [
      for (var i = 0; i < 20; i++)
        PluginSummary.fromJson({
          'id': 'u-full$i', 'name': '插件$i', 'intro': '…', 'icon': {'glyph': '插', 'color': '#2563EB'},
          'needsAccount': false, 'hasDailyCard': false, 'installed': true, 'mine': true, 'needsFix': false,
        }),
    ]);
  }
}

void main() {
  group('第一步选用途', () {
    testWidgets('问"你想让它帮你做什么？"，每类一张卡，写明名字和用起来的样子，没有"下一步"', (tester) async {
      await pumpBuilder(tester);
      expect(find.text('你想让它帮你做什么？'), findsOneWidget);
      expect(find.text('第 1 步'), findsOneWidget);
      for (final p in builderInfo().purposes) {
        expect(find.text(p.title), findsOneWidget);
        expect(find.text(p.description), findsOneWidget);
      }
      expect(find.text('下一步'), findsNothing);
    });

    testWidgets('Scenario 只问这一类需要的：点"帮我写东西"直接进第 2 步，一共 4 步', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '帮我写东西');
      expect(find.text('2/4'), findsOneWidget);
      expect(find.text('帮我写东西'), findsOneWidget, reason: '标题换成这一类的名字');
      for (final progress in ['3/4', '4/4']) {
        await tapText(tester, '下一步');
        expect(find.text(progress), findsOneWidget);
      }
      expect(find.text('建好以后是这样'), findsOneWidget);
    });

    testWidgets('每一类的步数对得上：记东西 6 步，每天给我一条 4 步，先存着 3 步，到点叫我 4 步', (tester) async {
      await pumpBuilder(tester);
      for (final (title, progress) in [('记东西，回头看', '2/6'), ('每天给我一条', '2/4'), ('先存着，回头再安排', '2/3'), ('到点叫我', '2/4')]) {
        await tapText(tester, title);
        expect(find.text(progress), findsOneWidget);
        await tapText(tester, '上一步');
      }
    });

    testWidgets('Scenario App 不认识的用途：只显示认识的，不报错', (tester) async {
      final json = builderJson();
      (json['purposes'] as List).insert(0, {'id': 'someday', 'title': '以后才有的', 'when': '以后才有'});
      await pumpBuilder(tester, builder: json);
      expect(find.text('以后才有的'), findsNothing);
      expect(find.text('记东西，回头看'), findsOneWidget);
    });

    testWidgets('用途是按钮，读屏念得出来', (tester) async {
      final semantics = tester.ensureSemantics();
      await pumpBuilder(tester);
      expect(tester.getSemantics(find.text('记东西，回头看')), containsSemantics(isButton: true, hasTapAction: true));
      semantics.dispose();
    });

    testWidgets('换了界面语言：还没选用途时几张卡跟着换；已经在填的不动', (tester) async {
      SharedPreferences.setMockInitialValues({});
      final http = await pumpBuilder(tester);
      final language = ProviderScope.containerOf(tester.element(find.byType(PluginBuilderPage))).read(languageProvider.notifier);
      http.bodyOf = (options) => builderJson(options.headers['Accept-Language'] as String);
      Future<void> switchTo(String code) async {
        await language.choose(code);
        await tester.pump(const Duration(milliseconds: 100)); // 画面不动，得自己把时间往前走，请求才回得来
        await tester.pumpAndSettle();
      }
      await switchTo('en');
      expect(find.text('记东西，回头看'), findsNothing);
      await tapText(tester, 'Keep a log');
      expect(textOf(tester, '名字'), 'Water log');
      await type(tester, '名字', 'My water');
      await switchTo('zh');
      expect(textOf(tester, '名字'), 'My water');
    });

    testWidgets('刚换完语言就进来：等新的取回来再画，不拿旧语言的例子', (tester) async {
      SharedPreferences.setMockInitialValues({});
      final http = await pumpBuilder(tester);
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      final arrived = Completer<void>();
      http
        ..bodyOf = ((_) => builderJson('en'))
        ..beforeFetch = (_) => arrived.future;
      await ProviderScope.containerOf(tester.element(find.text('OPEN'))).read(languageProvider.notifier).choose('en');
      await tester.tap(find.text('OPEN'));
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      expect(find.text('记东西，回头看'), findsNothing);
      arrived.complete();
      await tester.pumpAndSettle();
      expect(find.text('Keep a log'), findsOneWidget);
    });

    testWidgets('已经建满 20 个：一进来就说，不等填完保存才说', (tester) async {
      await pumpBuilder(tester, plugins: _FullPlugins());
      expect(find.text('最多建 20 个插件，先删掉一个再来'), findsOneWidget);
      expect(find.text('记东西，回头看'), findsNothing);
    });

    testWidgets('进来时插件列表还没加载好、之后才知道满了：还没选用途就改口', (tester) async {
      final plugins = _FullPlugins();
      final full = plugins.debugState;
      plugins.state = const PluginsState();
      await pumpBuilder(tester, plugins: plugins);
      expect(find.text('记东西，回头看'), findsOneWidget);
      plugins.state = full;
      await tester.pumpAndSettle();
      expect(find.text('最多建 20 个插件，先删掉一个再来'), findsOneWidget);
    });

    testWidgets('不能新建时不显示用途', (tester) async {
      await pumpBuilder(tester, builder: {...builderJson(), 'canCreate': false});
      expect(find.text('记东西，回头看'), findsNothing);
      expect(find.text('你还不能新建插件'), findsOneWidget);
    });

    testWidgets('英文界面用英文', (tester) async {
      await pumpBuilder(tester, language: 'en');
      expect(find.text('What should it do for you?'), findsOneWidget);
      await tapText(tester, 'Keep a log');
      expect(find.text('2/6'), findsOneWidget);
    });
  });

  group('返回', () {
    testWidgets('左上角返回和系统返回都等同于"上一步"；在第一步才离开', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '记东西，回头看');
      await tapText(tester, '下一步');
      expect(find.text('3/6'), findsOneWidget);
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      expect(find.text('2/6'), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('你想让它帮你做什么？'), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('OPEN'), findsOneWidget, reason: '第一步再返回就离开这一页');
    });
  });

  group('每一步当场检查', () {
    testWidgets('没填好时"下一步"点不了，按钮上方写还差什么', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '每天给我一条');
      expect(enabled(tester, '下一步'), isTrue);
      expect(find.textContaining('还差'), findsNothing);
      await tapText(tester, '下一步');
      expect(find.text('3/4'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      expect(find.text('还差：至少写一条内容'), findsOneWidget);
    });
  });

  for (final (language, scale) in [('zh', 2.0), ('en', 1.3)]) {
    testWidgets('小屏加大字号，每一类一路走到"更多设置"都放得下（$language，$scale 倍）', (tester) async {
      tester.view
        ..physicalSize = const Size(320, 568)
        ..devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearAllTestValues);
      String say(String zh, String en) => language == 'zh' ? zh : en;
      for (final purpose in builderInfo(language).purposes) {
        final practice = purpose.kind == PurposeKind.practice;
        await pumpBuilder(tester, language: language,
            answer: (_, path) => path == '/plugins/mine/preview' && !practice ? scenesJson(purpose.kind) : null);
        await tapText(tester, purpose.title);
        if (practice) {
          // 自己写：空的那一段是展开的，几样都填上才走得下去
          await tapText(tester, say('也可以自己一项一项写', 'Or write it yourself'));
          for (final key in [say('input-名字', 'input-Name'), 'stage-0-name', 'stage-0-practice-0-title', 'stage-0-outcome']) {
            await tester.enterText(find.byKey(ValueKey(key)), say('先完成，再完美', 'Do it'));
            await tester.pumpAndSettle();
          }
        }
        if (purpose.kind == PurposeKind.log) {
          // 名字最长的一项，收起、展开各看一遍；再把选项那一项也展开
          await tapText(tester, say('记账', 'Spending'));
          await tapText(tester, say('金额', 'Amount'));
          await tester.enterText(find.byKey(const ValueKey('field-0-label')), say('一共花了多少块钱', 'Spending'));
          await tapText(tester, say('花在哪', 'Spent on'));
        }
        while (find.text(say('下一步', 'Next')).evaluate().isNotEmpty) {
          if (!enabled(tester, say('下一步', 'Next'))) {
            await tester.enterText(find.byType(TextField).last, say('先完成，再完美', 'Done is better than perfect'));
            await tester.pumpAndSettle();
          }
          await tapText(tester, say('下一步', 'Next'));
        }
        await tapText(tester, say('更多设置', 'More settings'));
        expect(tester.takeException(), isNull, reason: purpose.kind.name);
        await tester.pumpWidget(const SizedBox());
      }
    });
  }

  testWidgets('键盘弹着，360×640、1.5 倍字号：按钮上方照样写还差什么，正在写的那一行看得到', (tester) async {
    tester.view
      ..physicalSize = const Size(360, 640)
      ..devicePixelRatio = 1
      ..padding = const FakeViewPadding(top: 24);
    tester.platformDispatcher.textScaleFactorTestValue = 1.5;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearAllTestValues);
    await pumpBuilder(tester);
    await tapText(tester, '记东西，回头看');
    await tapText(tester, '自己定');
    final label = find.byKey(const ValueKey('field-0-label'));
    await tester.ensureVisible(label);
    await tester.tap(label);
    await keyboard(tester, 300);
    expect(tester.takeException(), isNull);
    expect(find.text('还差：写一下名字、写一下每次记什么'), findsOneWidget);
    expectWritingVisible(tester);
  });

  group('图标上的字，正在打的时候', () {
    /// 键盘给的内容；composing 是字还带着下划线：拼音没选字，或者英文键盘在联想
    Future<void> ime(WidgetTester tester, String text, {required bool composing}) async {
      tester.testTextInput.updateEditingValue(TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: text.length),
        composing: composing ? TextRange(start: 0, end: text.length) : TextRange.empty,
      ));
      await tester.pumpAndSettle();
    }

    Future<void> focus(WidgetTester tester, String label) async {
      await tester.ensureVisible(inputOf(label));
      await tester.tap(inputOf(label));
      await tester.pumpAndSettle();
    }

    String glyph(WidgetTester tester) => tester.widget<PluginIconView>(find.byType(PluginIconView)).icon.glyph;

    testWidgets('英文插件：带联想的键盘打的字母马上算数，不会卡在"还差"', (tester) async {
      await pumpBuilder(tester, language: 'en');
      await tapText(tester, 'Keep a log');
      await tapText(tester, 'Edit');
      await focus(tester, 'Letters on the icon');
      await ime(tester, '', composing: false);
      expect(enabled(tester, 'Next'), isFalse);
      await ime(tester, 'd', composing: true);
      expect([textOf(tester, 'Letters on the icon'), glyph(tester)], ['D', 'D']);
      expect(enabled(tester, 'Next'), isTrue);
    });

    testWidgets('中文插件：拼音选好字才整理；没选字、直接留下字母的算没填', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '记东西，回头看');
      await tapText(tester, '改');
      await focus(tester, '图标上的字');
      await ime(tester, 'wo', composing: true);
      expect(textOf(tester, '图标上的字'), 'wo', reason: '拼音还没选字，不能动它');
      await ime(tester, '我', composing: false);
      expect(glyph(tester), '我');
      await ime(tester, 'ab', composing: true);
      await ime(tester, 'ab', composing: false);
      expect(textOf(tester, '图标上的字'), '');
      expect(find.text('还差：图标上的字'), findsOneWidget);
    });
  });

  group('返回第一步', () {
    testWidgets('再选同一类，填过的还在；选另一类再选回来，从头开始', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '记东西，回头看');
      await type(tester, '名字', '多喝水');
      await tapText(tester, '上一步');
      await tapText(tester, '记东西，回头看');
      expect(textOf(tester, '名字'), '多喝水');
      await tapText(tester, '上一步');
      await tapText(tester, '先存着，回头再安排');
      await tapText(tester, '上一步');
      await tapText(tester, '记东西，回头看');
      expect(textOf(tester, '名字'), '喝水记录');
    });
  });

  group('记东西：第 2 步', () {
    Future<void> open(WidgetTester tester, [String? example]) async {
      await pumpBuilder(tester);
      await tapText(tester, '记东西，回头看');
      if (example != null) await tapText(tester, example);
    }

    testWidgets('Scenario 点一个现成的例子：名字、要记的、第 3 步的两句话都填好', (tester) async {
      await open(tester, '体重');
      await tapText(tester, '喝水');
      expect(textOf(tester, '名字'), '喝水记录');
      expect(find.text('杯数'), findsOneWidget);
      expect(find.text('数字 · 杯'), findsOneWidget);
      expect(find.text('加起来'), findsOneWidget);
      await tapText(tester, '下一步');
      expect(textOf(tester, '记的时候'), '刚喝了两杯水');
      expect(textOf(tester, '问的时候'), '这周喝了多少水');
    });

    testWidgets('在例子之间切换，各自改过的都还在', (tester) async {
      await open(tester);
      await type(tester, '名字', '多喝水');
      await tapText(tester, '记账');
      expect(textOf(tester, '名字'), '记账本');
      expect(find.text('数字 · 元'), findsOneWidget);
      expect(find.text('选项 · 吃饭、交通、购物、其他'), findsOneWidget);
      await tapText(tester, '喝水');
      expect(textOf(tester, '名字'), '多喝水');
    });

    testWidgets('图标、颜色、简介收成一行"已经配好"，点"改"才展开', (tester) async {
      await open(tester);
      expect(find.text('喝水，说一句就记下'), findsOneWidget);
      expect(find.text('图标、颜色、简介已经配好'), findsOneWidget);
      expect(find.byType(ColorDots), findsNothing);
      await tapText(tester, '改');
      expect(find.byType(ColorDots), findsOneWidget);
      expect(textOf(tester, '一句话简介'), '喝水，说一句就记下');
      expect(textOf(tester, '图标上的字'), '水');
      await tester.tap(find.byType(ColorDots));
      await tapText(tester, '收起');
      expect(find.byType(ColorDots), findsNothing);
    });

    testWidgets('颜色一个个点得准，读屏念得出第几种、选没选', (tester) async {
      final semantics = tester.ensureSemantics();
      await open(tester);
      await tapText(tester, '改');
      final second = find.bySemanticsLabel('第 2 种颜色');
      expect(tester.getSize(second), const Size(40, 40));
      await tester.ensureVisible(second);
      await tester.tap(second);
      await tester.pumpAndSettle();
      expect(tester.getSemantics(second), containsSemantics(isButton: true, isSelected: true));
      semantics.dispose();
    });

    testWidgets('"自己定"：提示跟着类型换，照着填不会对不上', (tester) async {
      await open(tester, '自己定');
      expect(find.text('比如：想法'), findsOneWidget);
      await choose(tester, 'field-0-type', '数字');
      expect(find.text('比如：个数'), findsOneWidget);
      await choose(tester, 'field-0-type', '是/否');
      expect(find.text('比如：早起'), findsOneWidget);
    });

    testWidgets('清空了简介或图标：那一行自己展开，按钮上方写还差什么', (tester) async {
      await open(tester);
      await tapText(tester, '改');
      await type(tester, '一句话简介', '');
      expect(find.text('还差：写一句简介'), findsOneWidget);
      expect(textOf(tester, '一句话简介'), '', reason: '没填好就不收起');
    });

    testWidgets('Scenario 输入时提示超长：第 13 个字当场标红，下一步点不了', (tester) async {
      await open(tester);
      await type(tester, '名字', '一二三四五六七八九十一二三');
      expect(find.text('最多 12 个字'), findsOneWidget);
      expect(find.text('13/12'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      expect(find.textContaining('还差'), findsNothing);
    });

    testWidgets('Scenario 只写了名字和一项：图标是"俯"，别的都写好了，能一路点到最后一步', (tester) async {
      await open(tester, '自己定');
      expect(find.text('还差：写一下名字、写一下每次记什么'), findsOneWidget);
      await type(tester, '名字', '俯卧撑');
      await tester.enterText(find.byKey(const ValueKey('field-0-label')), '个数');
      await tester.pumpAndSettle();
      await choose(tester, 'field-0-type', '数字');
      await tester.enterText(find.byKey(const ValueKey('field-0-unit')), '个');
      await tester.pumpAndSettle();
      expect(tester.widget<PluginIconView>(find.byType(PluginIconView)).icon.glyph, '俯');
      expect(find.text('说一句，就记下个数'), findsOneWidget);
      for (final progress in ['3/6', '4/6', '5/6', '6/6']) {
        await tapText(tester, '下一步');
        expect(find.text(progress), findsOneWidget);
      }
    });

    testWidgets('加一项、删一项；到 6 项就不能再加；两项重名当场标红', (tester) async {
      await open(tester);
      await tapText(tester, '＋ 再记一项（最多 6 项）');
      await tester.enterText(find.byKey(const ValueKey('field-1-label')), '杯数');
      await tester.pumpAndSettle();
      expect(find.text('和别的重名了'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      await tester.enterText(find.byKey(const ValueKey('field-1-label')), '备注');
      await tester.pumpAndSettle();
      expect(enabled(tester, '下一步'), isTrue);
      for (var i = 2; i < 6; i++) {
        await tapText(tester, '＋ 再记一项（最多 6 项）');
      }
      expect(find.text('＋ 再记一项（最多 6 项）'), findsNothing);
      await tester.tap(find.byKey(const ValueKey('field-5-remove')));
      await tester.pumpAndSettle();
      expect(find.text('＋ 再记一项（最多 6 项）'), findsOneWidget);
    });

    testWidgets('收起的一行整行好点，点了展开；"×"读屏念得出"删除"', (tester) async {
      await open(tester, '记账');
      final note = find.ancestor(of: find.text('备注'), matching: find.byType(InkWell)).first;
      expect(tester.getSize(note).height, greaterThanOrEqualTo(40), reason: '没有下拉菜单的一行也要够高');
      await tester.tap(note);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('field-2-label')), findsOneWidget);
      expect(find.byTooltip('删除'), findsOneWidget);
    });

    testWidgets('因为有错自己展开的，改好了也不收起：正打着字，输入框不会没了', (tester) async {
      await open(tester, '记账');
      await tapText(tester, '花在哪');
      final options = find.byKey(const ValueKey('field-1-options'));
      await tester.ensureVisible(options);
      await tester.enterText(options, '吃饭');
      await tester.pumpAndSettle();
      await tapText(tester, '喝水');
      await tapText(tester, '记账');
      expect(find.text('至少写两个选项'), findsOneWidget, reason: '换回来时有错，自己展开');
      await tester.ensureVisible(options);
      await tester.enterText(options, '吃饭，交');
      await tester.pumpAndSettle();
      expect(options, findsOneWidget);

      await tapText(tester, '改');
      await type(tester, '一句话简介', '');
      expect(enabled(tester, '收起'), isFalse, reason: '没填好时收不起来');
      await type(tester, '一句话简介', '记');
      expect(inputOf('一句话简介'), findsOneWidget);
      await tapText(tester, '收起');
      expect(inputOf('一句话简介'), findsNothing);
    });

    testWidgets('删掉中间一项：后面那项的字和标红都跟着它走', (tester) async {
      await open(tester, '记账');
      await tapText(tester, '花在哪');
      await tapText(tester, '备注');
      final note = find.byKey(const ValueKey('field-2-label'));
      await tester.ensureVisible(note);
      await tester.enterText(note, '一二三四五六七八九');
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('field-1-remove')));
      await tester.tap(find.byKey(const ValueKey('field-1-remove')));
      await tester.pumpAndSettle();
      expect(note, findsNothing);
      expect(tester.widget<TextField>(find.byKey(const ValueKey('field-1-label'))).controller!.text, '一二三四五六七八九');
      expect(find.text('最多 8 个字'), findsOneWidget);
    });

    testWidgets('只剩一项时不能删；数字能改成只看最近一次', (tester) async {
      await open(tester);
      expect(find.byKey(const ValueKey('field-0-remove')), findsNothing);
      await choose(tester, 'field-0-agg', '只看最近一次');
      expect(find.text('只看最近一次'), findsOneWidget);
    });

    testWidgets('选项用逗号分开写；太少、重复当场说', (tester) async {
      await open(tester, '记账');
      await tapText(tester, '花在哪');
      final options = find.byKey(const ValueKey('field-1-options'));
      await tester.ensureVisible(options);
      expect(tester.widget<TextField>(options).controller!.text, '吃饭，交通，购物，其他');
      await tester.enterText(options, '吃饭');
      await tester.pumpAndSettle();
      expect(find.text('至少写两个选项'), findsOneWidget);
      await tester.enterText(options, '吃饭，吃饭');
      await tester.pumpAndSettle();
      expect(find.text('有两个选项一样'), findsOneWidget);
      await tester.enterText(options, '吃饭、交通,打车');
      await tester.pumpAndSettle();
      expect(enabled(tester, '下一步'), isTrue);
    });
  });

  group('记东西：第 3、4 步', () {
    testWidgets('两句话清空了：写还差什么；改名字、改要记的，没碰过的那句跟着变', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '记东西，回头看');
      await tapText(tester, '自己定');
      await type(tester, '名字', '跑步');
      await tester.enterText(find.byKey(const ValueKey('field-0-label')), '公里数');
      await tester.pumpAndSettle();
      await tapText(tester, '下一步');
      expect(textOf(tester, '记的时候'), '记一下公里数');
      expect(textOf(tester, '问的时候'), '最近跑步怎么样');
      expect(find.text('替你写好了，改成你平时的说法就行。说类似的话它也听得懂'), findsOneWidget);
      await type(tester, '问的时候', '');
      expect(find.text('还差：写一句你会怎么说'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      await tapText(tester, '上一步');
      await type(tester, '名字', '夜跑');
      await tapText(tester, '下一步');
      expect(textOf(tester, '问的时候'), '', reason: '清空过，不再自动写');
      expect(textOf(tester, '记的时候'), '记一下公里数');
    });

    testWidgets('每天看一眼：画的是后端按草稿算出来的样子；关掉就不画了', (tester) async {
      await pumpBuilder(tester, answer: (_, path) => path != '/plugins/mine/preview' ? null : {
        'scenes': [
          {'type': 'daily', 'ai': false, 'card': {'title': '喝水记录', 'blocks': [{'type': 'text', 'text': '昨天 6 杯，这周一共 12 杯'}]}},
        ],
      });
      await tapText(tester, '记东西，回头看');
      await tapText(tester, '下一步');
      await tapText(tester, '下一步');
      expect(find.text('每天要不要看一眼？'), findsOneWidget);
      expect(find.text('昨天 6 杯，这周一共 12 杯'), findsOneWidget);
      await tester.tap(find.byType(Switch));
      await tester.pumpAndSettle();
      expect(find.text('昨天 6 杯，这周一共 12 杯'), findsNothing);
      expect(enabled(tester, '下一步'), isTrue);
    });
  });

  testWidgets('每天看一眼：样子取不到就不画，不挡着往下走', (tester) async {
    await pumpBuilder(tester, statusOf: (path) => path == '/plugins/mine/preview' ? 500 : 200);
    await tapText(tester, '记东西，回头看');
    await tapText(tester, '下一步');
    await tapText(tester, '下一步');
    expect(find.text('每天要不要看一眼？'), findsOneWidget);
    expect(enabled(tester, '下一步'), isTrue);
  });

  group('记东西：第 5 步，要不要到点提醒', () {
    late FakeReminderPermissions permissions;
    setUp(() {
      SharedPreferences.setMockInitialValues({});
      permissions = FakeReminderPermissions();
    });
    tearDown(() => TestMode.active = false);

    /// 选一个例子，走到第 5 步
    Future<FakeHttp> open(WidgetTester tester, {String example = '体重', Map<String, dynamic>? builder}) async {
      final http = await pumpBuilder(tester, permissions: permissions, builder: builder);
      await tapText(tester, '记东西，回头看');
      await tapText(tester, example);
      for (var i = 0; i < 3; i++) {
        await tapText(tester, '下一步');
      }
      expect(find.text('5/6'), findsOneWidget);
      return http;
    }

    Future<void> turn(WidgetTester tester) async {
      await tester.tap(find.byType(Switch));
      await tester.pumpAndSettle();
    }

    Map<String, dynamic>? sent(FakeHttp http) =>
        (http.requests.lastWhere((r) => r.path == '/plugins/mine/preview').data as Map)['remind'] as Map<String, dynamic>?;

    /// 在系统的时间选择里直接选定
    Future<void> pickTime(WidgetTester tester, TimeOfDay time) async {
      await tapText(tester, '＋ 再加一个时间');
      Navigator.of(tester.element(find.byType(TimePickerDialog))).pop(time);
      await tester.pumpAndSettle();
    }

    testWidgets('默认关着，不挡着往下走，也不申请权限', (tester) async {
      permissions.access = NotificationAccess.denied;
      final http = await open(tester);
      expect(find.text('要不要到点提醒你？'), findsOneWidget);
      expect(find.text('不想要就关着，建好以后也能再加'), findsOneWidget);
      expect(find.text('几点'), findsNothing);
      await tapText(tester, '下一步');
      expect(sent(http), isNull);
      expect(permissions.requestCalls, 0);
    });

    testWidgets('Scenario 给体重开提醒：每天 21:00 和问话都填好，下面画出通知；例子自带的打开时就开着', (tester) async {
      final http = await open(tester);
      await turn(tester);
      expect(find.text('21:00'), findsNWidgets(2), reason: '选的时间，和通知上的钟');
      expect(textOf(tester, '到时候说'), '今天体重多少？');
      expect(find.text('7/100'), findsOneWidget);
      final notice = find.byKey(const ValueKey('remind-notice'));
      for (final text in ['体重记录', '今天体重多少？', '现在']) {
        expect(find.descendant(of: notice, matching: find.text(text)), findsOneWidget);
      }
      expect(find.text('有些手机的省电设置会拦掉提醒，漏了会出事的别靠它，比如吃药'), findsOneWidget);
      await tapText(tester, '下一步');
      expect(sent(http), {'times': ['21:00'], 'days': [1, 2, 3, 4, 5, 6, 7], 'text': '今天体重多少？'});

      await tester.pumpWidget(const SizedBox());
      await open(tester, example: '下班三问');
      expect(tester.widget<Switch>(find.byType(Switch)).value, isTrue);
      expect(find.text('17:30'), findsNWidgets(2));
    });

    testWidgets('提醒没填完就退回上一步：每天看一眼的样子照样画，不带没填完的提醒', (tester) async {
      final http = await open(tester);
      await turn(tester);
      await type(tester, '到时候说', '');
      expect(find.text('还差：写一句到时候说什么'), findsOneWidget);
      await tapText(tester, '上一步');
      expect(find.text('每天要不要看一眼？'), findsOneWidget);
      expect(sent(http), isNull);
    });

    testWidgets('申请权限时出错：当没允许，写明到点不会响', (tester) async {
      permissions
        ..access = NotificationAccess.denied
        ..popup = Completer();
      await open(tester);
      await turn(tester);
      permissions.popup!.completeError(PlatformException(code: 'PermissionHandler.PermissionManager'));
      await tester.pumpAndSettle();
      expect(find.text('没有通知权限，这台手机到点不会响'), findsOneWidget);
    });

    testWidgets('下班三问自己带着提醒：走到这一步不申请权限，只写明到点不会响', (tester) async {
      permissions.access = NotificationAccess.denied;
      await open(tester, example: '下班三问');
      expect(tester.widget<Switch>(find.byType(Switch)).value, isTrue);
      expect(permissions.requestCalls, 0);
      expect(find.text('没有通知权限，这台手机到点不会响'), findsOneWidget);
    });

    testWidgets('加时间、去掉时间：按先后排，一样的不重复，最多 6 个；一个都没有时还差一个时间', (tester) async {
      await open(tester);
      await turn(tester);
      await pickTime(tester, const TimeOfDay(hour: 8, minute: 5));
      await pickTime(tester, const TimeOfDay(hour: 21, minute: 0));
      expect(find.descendant(of: find.byKey(const ValueKey('remind-notice')), matching: find.text('08:05')), findsOneWidget,
          reason: '通知上的钟是最早的那个');
      expect(find.byType(InputChip), findsNWidgets(2));
      for (var h = 9; h < 13; h++) {
        await pickTime(tester, TimeOfDay(hour: h, minute: 0));
      }
      expect(find.byType(InputChip), findsNWidgets(6));
      expect(find.text('＋ 再加一个时间'), findsNothing);
      while (find.byType(InputChip).evaluate().isNotEmpty) {
        await tester.tap(find.descendant(of: find.byType(InputChip).first, matching: find.byIcon(Icons.close)));
        await tester.pumpAndSettle();
      }
      expect(find.text('还差：加一个时间'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      expect(find.byKey(const ValueKey('remind-notice')), findsNothing);
    });

    testWidgets('哪几天：每天、工作日，或者自己选；一天都没选时还差哪几天', (tester) async {
      final http = await open(tester);
      await turn(tester);
      expect(find.text('一'), findsNothing);
      await tapText(tester, '工作日');
      await tapText(tester, '自己选');
      expect(find.byType(FilterChip), findsNWidgets(7));
      await tapText(tester, '六');
      await tapText(tester, '下一步');
      expect(sent(http)!['days'], [1, 2, 3, 4, 5, 6]);

      await tapText(tester, '上一步');
      expect(find.byType(FilterChip), findsNWidgets(7), reason: '不是每天也不是工作日，回来还是自己选');
      for (final day in ['一', '二', '三', '四', '五', '六']) {
        await tapText(tester, day);
      }
      expect(find.text('还差：选一下哪几天'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
    });

    testWidgets('通知的样子跟着写的话变，几行都画出来；太长当场说', (tester) async {
      await open(tester);
      await turn(tester);
      await type(tester, '到时候说', '称了吗？\n多少？');
      expect(find.descendant(of: find.byKey(const ValueKey('remind-notice')), matching: find.text('称了吗？\n多少？')), findsOneWidget);
      await type(tester, '到时候说', '字' * 101);
      expect(find.text('最多 100 个字'), findsOneWidget);
      await type(tester, '到时候说', '');
      expect(find.text('还差：写一句到时候说什么'), findsOneWidget);
    });

    testWidgets('Scenario 打开提醒时没允许：写明到点不会响，照样能往下走；允许以后这句话没了', (tester) async {
      permissions
        ..access = NotificationAccess.denied
        ..requestResult = NotificationAccess.denied;
      await open(tester);
      await turn(tester);
      expect(permissions.requestCalls, 1);
      expect(find.text('没有通知权限，这台手机到点不会响'), findsOneWidget);
      expect(enabled(tester, '下一步'), isTrue);
      await turn(tester);
      expect(permissions.requestCalls, 1, reason: '关掉的时候不问');
      expect(find.text('没有通知权限，这台手机到点不会响'), findsNothing);
      await turn(tester);

      permissions.requestResult = NotificationAccess.granted;
      await tapText(tester, '去开启');
      expect(permissions.allowCalls, 1);
      expect(find.text('没有通知权限，这台手机到点不会响'), findsNothing);
    });

    for (final (answer, line) in [(NotificationAccess.granted, findsNothing), (NotificationAccess.denied, findsOneWidget)]) {
      testWidgets('系统弹窗还开着时先不说没有权限；点了${answer == NotificationAccess.granted ? '允许就不说' : '拒绝才说'}', (tester) async {
        permissions
          ..access = NotificationAccess.denied
          ..requestResult = answer
          ..popup = Completer();
        await open(tester);
        await turn(tester);
        expect(permissions.requestCalls, 1);
        expect(find.text('没有通知权限，这台手机到点不会响'), findsNothing);
        permissions.popup!.complete();
        await tester.pumpAndSettle();
        expect(find.text('没有通知权限，这台手机到点不会响'), line);
      });
    }

    testWidgets('去系统设置里允许了再回来：这句话没了', (tester) async {
      permissions.access = NotificationAccess.permanentlyDenied;
      await open(tester);
      await turn(tester);
      expect(permissions.requestCalls, 0, reason: '系统不会再弹窗的，不去申请');
      expect(find.text('没有通知权限，这台手机到点不会响'), findsOneWidget);
      permissions.access = NotificationAccess.granted;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(find.text('没有通知权限，这台手机到点不会响'), findsNothing);
    });

    testWidgets('Scenario 不顺带打开任务提醒', (tester) async {
      permissions.access = NotificationAccess.denied;
      await open(tester);
      await turn(tester);
      expect(permissions.access, NotificationAccess.granted);
      expect(find.text('没有通知权限，这台手机到点不会响'), findsNothing, reason: '一允许就没了，不用等回到前台');
      expect(await const ReminderPreference().isEnabled(), isFalse);
    });

    testWidgets('测试账户里：写明不发通知，不申请权限', (tester) async {
      TestMode.active = true;
      permissions.access = NotificationAccess.denied;
      await open(tester);
      await turn(tester);
      expect(find.text('测试账户不发通知'), findsOneWidget);
      expect(find.text('去开启'), findsNothing);
      expect(permissions.requestCalls, 0);
    });

    testWidgets('编辑早就建好的体重插件：打开提醒，问话也填好', (tester) async {
      final http = await pumpBuilder(tester, permissions: permissions, pluginId: 'u-abc12345', answer: (method, path) =>
          method == 'GET' && path == '/plugins/mine/u-abc12345'
              ? {
                  'id': 'u-abc12345', 'needsFix': false, 'hasRecords': true,
                  'package': {'version': 1, 'language': 'zh', ...exampleOf(PurposeKind.log, 'weight').draft.toJson()},
                }
              : null);
      for (var i = 0; i < 3; i++) {
        await tapText(tester, '下一步');
      }
      await turn(tester);
      expect(textOf(tester, '到时候说'), '今天体重多少？');
      await tapText(tester, '下一步');
      expect(sent(http)!['times'], ['21:00']);
    });

    for (final brightness in Brightness.values) {
      testWidgets('${brightness.name}：320 宽、两倍字号，没有权限、自己选、几行的话，都放得下', (tester) async {
        tester.view
          ..physicalSize = const Size(320, 568)
          ..devicePixelRatio = 1;
        tester.platformDispatcher.textScaleFactorTestValue = 2;
        addTearDown(tester.view.reset);
        addTearDown(tester.platformDispatcher.clearAllTestValues);
        permissions
          ..access = NotificationAccess.denied
          ..requestResult = NotificationAccess.denied;
        await pumpBuilder(tester, permissions: permissions, theme: brightness == Brightness.dark ? AppTheme.dark : AppTheme.light);
        await tapText(tester, '记东西，回头看');
        await tapText(tester, '下班三问');
        for (var i = 0; i < 3; i++) {
          await tapText(tester, '下一步');
        }
        await tapText(tester, '自己选');
        await pickTime(tester, const TimeOfDay(hour: 9, minute: 0));
        expect(tester.takeException(), isNull);
      });
    }
  });

  group('每天给我一条', () {
    Future<void> open(WidgetTester tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '每天给我一条');
    }

    testWidgets('第 2 步：名字、内容从哪来二选一，写明扣不扣点；只有一个例子，不显示例子那一排', (tester) async {
      await open(tester);
      expect(textOf(tester, '名字'), '每日一句');
      expect(find.text('每天出一条，出完从头再来。不扣点'), findsOneWidget);
      expect(find.text('你说清楚要什么，它每天写一条新的。每天约 1 点'), findsOneWidget);
      expect(find.text('点一个现成的，改改就行'), findsNothing);
    });

    testWidgets('自己写好一批：一行一条，写了几条就说够几天；空行不算；能选打乱', (tester) async {
      await open(tester);
      await tapText(tester, '下一步');
      expect(find.text('把内容写进来'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('input-lines')), '先完成，再完美\n\n  今天也要记得喝水  \n难的事，拆小一点就不难了\n');
      await tester.pumpAndSettle();
      expect(find.text('一行一条。写了 3 条，够 3 天'), findsOneWidget);
      expect(enabled(tester, '下一步'), isTrue);
      await tapText(tester, '打乱');
      await tapText(tester, '下一步');
      expect(find.text('4/4'), findsOneWidget);
      await tapText(tester, '上一步');
      expect(tester.widget<ChoiceChip>(find.widgetWithText(ChoiceChip, '打乱')).selected, isTrue);
      expect(tester.widget<TextField>(find.byKey(const ValueKey('input-lines'))).controller!.text, contains('今天也要记得喝水'));
    });

    testWidgets('两种来源来回切：两边写过的都还在，发给后端的只有现在这一种', (tester) async {
      final http = await pumpBuilder(tester);
      Map<String, dynamic> sent() => http.requests.last.data as Map<String, dynamic>;
      final lines = find.byKey(const ValueKey('input-lines'));
      await tapText(tester, '每天给我一条');
      await tapText(tester, '下一步');
      await tester.enterText(lines, '先完成，再完美');
      await tester.pumpAndSettle();
      await tapText(tester, '上一步');
      await tapText(tester, '让 AI 每天现写');
      await tapText(tester, '下一步');
      await tester.enterText(find.byKey(const ValueKey('input-request')), '写一句打气的话');
      await tester.pumpAndSettle();
      await tapText(tester, '下一步');
      expect(sent()['daily'], {'source': 'model', 'prompt': '写一句打气的话'});
      expect(sent().containsKey('page'), isFalse);
      await tapText(tester, '上一步');
      await tapText(tester, '上一步');
      await tapText(tester, '我自己写好一批');
      await tapText(tester, '下一步');
      expect(tester.widget<TextField>(lines).controller!.text, '先完成，再完美');
      await tapText(tester, '下一步');
      expect(sent()['daily'], {'source': 'pool', 'pool': ['先完成，再完美'], 'order': 'sequential'});
      expect(sent()['page'], {'show': 'pool'});
    });

    testWidgets('某一条太长当场说是第几条', (tester) async {
      await open(tester);
      await tapText(tester, '下一步');
      await tester.enterText(find.byKey(const ValueKey('input-lines')), '第一条\n${'长' * 201}');
      await tester.pumpAndSettle();
      expect(find.text('第 2 条太长了，最多 200 个字'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
    });

    testWidgets('Scenario 没填就点不了下一步：让 AI 每天现写，没写要求时写着还差一句要求', (tester) async {
      await open(tester);
      await tapText(tester, '让 AI 每天现写');
      expect(find.text('每天由 AI 写一条'), findsOneWidget, reason: '简介跟着换');
      await tapText(tester, '下一步');
      expect(find.text('你想让它写什么？'), findsOneWidget);
      expect(find.text('还差：写一句要求'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      await tester.enterText(find.byKey(const ValueKey('input-request')), '写一句打气的话');
      await tester.pumpAndSettle();
      expect(find.text('7/500，每天按这个写，不和前几天重复'), findsOneWidget);
      expect(enabled(tester, '下一步'), isTrue);
    });
  });

  group('帮我写东西', () {
    Future<void> open(WidgetTester tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '帮我写东西');
    }

    testWidgets('例子填好名字和要求；字数写在下面', (tester) async {
      await open(tester);
      expect(textOf(tester, '名字'), '周报助手');
      expect(textOf(tester, '你的要求'), '写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。');
      expect(find.text('34/500，以后每次都按这个写'), findsOneWidget);
    });

    testWidgets('Scenario 切换例子不丢内容', (tester) async {
      await open(tester);
      await type(tester, '你的要求', '写成两段');
      await tapText(tester, '翻译');
      expect(textOf(tester, '你的要求'), startsWith('把我给的内容翻译成英文'));
      await tapText(tester, '周报');
      expect(textOf(tester, '你的要求'), '写成两段');
    });

    testWidgets('自己写：名字和要求都空着，写了才能下一步', (tester) async {
      await open(tester);
      await tapText(tester, '自己写');
      expect(find.text('还差：写一下名字、写一句要求'), findsOneWidget);
      await type(tester, '名字', '起标题');
      await type(tester, '你的要求', '起三个标题');
      await tapText(tester, '下一步');
      expect(find.text('还差：写一句你会怎么说'), findsOneWidget);
    });
  });

  group('试写一次', () {
    const report = '本周完成：登录页改版，修复 2 个缺陷。';

    /// 走到"帮我写东西"的第 3 步；reply 是试写接口的返回
    Future<FakeHttp> open(WidgetTester tester, {Object reply = const {'text': report}, int status = 200}) async {
      final http = await pumpBuilder(
        tester,
        answer: (_, path) => path == '/plugins/mine/try' ? reply : null,
        statusOf: (path) => path == '/plugins/mine/try' ? status : 200,
      );
      await tapText(tester, '帮我写东西');
      await tapText(tester, '下一步');
      return http;
    }

    List<Object?> tried(FakeHttp http) => [for (final r in http.requests) if (r.path == '/plugins/mine/try') r.data];

    testWidgets('Scenario 试写成功：要求和给的内容都带上，结果显示在下面，不满意可以回去改', (tester) async {
      final http = await open(tester);
      expect(find.text('先试一次？（可以跳过）'), findsOneWidget);
      expect(tester.widget<TextField>(find.byKey(const ValueKey('input-material'))).controller!.text, startsWith('改了登录页'));
      await tapText(tester, '试写一次（约 1 点）');
      expect(tried(http).single, {
        'mode': 'write',
        'prompt': '写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。',
        'material': '改了登录页，修了两个 bug，和产品对了下周需求',
        'language': 'zh',
      });
      expect(find.text(report), findsOneWidget);
      expect(find.text('不满意就回上一步改要求，再试一次'), findsOneWidget);
    });

    testWidgets('写的时候按钮不能点；写好了又能点', (tester) async {
      final http = await open(tester);
      final wait = Completer<void>();
      http.beforeFetch = (_) => wait.future;
      await tester.tap(find.text('试写一次（约 1 点）'));
      await tester.pump();
      expect(enabled(tester, '正在写…'), isFalse);
      wait.complete();
      await tester.pumpAndSettle();
      expect(enabled(tester, '试写一次（约 1 点）'), isTrue);
    });

    testWidgets('要求改了之后，旧的结果不再显示；改回来又有', (tester) async {
      await open(tester);
      await tapText(tester, '试写一次（约 1 点）');
      await tapText(tester, '上一步');
      await type(tester, '你的要求', '写成两段');
      await tapText(tester, '下一步');
      expect(find.text(report), findsNothing);
      await tapText(tester, '上一步');
      await type(tester, '你的要求', '写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。');
      await tapText(tester, '下一步');
      expect(find.text(report), findsOneWidget);
    });

    testWidgets('Scenario 试写时点数不够：说明点数不够，还能继续下一步', (tester) async {
      await open(tester, status: 402, reply: {'message': '点数不够，充值后才能让 AI 写', 'code': 'INSUFFICIENT_CREDITS'});
      await tapText(tester, '试写一次（约 1 点）');
      expect(find.text('点数不够，充值后才能让 AI 写'), findsOneWidget);
      expect(enabled(tester, '下一步'), isTrue);
    });

    testWidgets('Scenario 试写失败不扣点：说明这次没写出来、没有扣点', (tester) async {
      await open(tester, status: 502, reply: {'message': '这次没写出来，没有扣点。稍后再试'});
      await tapText(tester, '试写一次（约 1 点）');
      expect(find.text('这次没写出来，没有扣点。稍后再试'), findsOneWidget);
    });

    testWidgets('连着点两下只写一次；写的时候换到别的例子，没写出来的原因还在原来那个例子下面，再试就没了', (tester) async {
      final http = await open(tester, status: 502, reply: {'message': '这次没写出来，没有扣点。稍后再试'});
      final wait = Completer<void>();
      http.beforeFetch = (_) => wait.future;
      await tester.tap(find.text('试写一次（约 1 点）'));
      await tester.tap(find.text('试写一次（约 1 点）'));
      await tester.pump();
      await tapText(tester, '上一步');
      await tapText(tester, '翻译');
      await tapText(tester, '下一步');
      expect(enabled(tester, '试写一次（约 1 点）'), isTrue, reason: '这个例子没在写');
      wait.complete();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pumpAndSettle();
      expect(tried(http), hasLength(1));
      expect(find.text('这次没写出来，没有扣点。稍后再试'), findsNothing);
      await tapText(tester, '上一步');
      await tapText(tester, '周报');
      await tapText(tester, '下一步');
      expect(find.text('这次没写出来，没有扣点。稍后再试'), findsOneWidget);
      http
        ..statusOf = ((_) => 200)
        ..bodyOf = ((_) => {'text': report});
      await tapText(tester, '试写一次（约 1 点）');
      expect(find.text('这次没写出来，没有扣点。稍后再试'), findsNothing);
      expect(find.text(report), findsOneWidget);
    });

    testWidgets('没写出来之后改了要求：上次的原因不再显示', (tester) async {
      await open(tester, status: 402, reply: {'message': '点数不够，充值后才能让 AI 写', 'code': 'INSUFFICIENT_CREDITS'});
      await tapText(tester, '试写一次（约 1 点）');
      await tapText(tester, '上一步');
      await type(tester, '你的要求', '写成两段');
      await tapText(tester, '下一步');
      expect(find.text('点数不够，充值后才能让 AI 写'), findsNothing);
    });

    testWidgets('还在写就离开这一页：结果回来不出错', (tester) async {
      final http = await open(tester);
      final wait = Completer<void>();
      http.beforeFetch = (_) => wait.future;
      await tester.tap(find.text('试写一次（约 1 点）'));
      for (var i = 0; i < 3; i++) {
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
      }
      expect(find.text('OPEN'), findsOneWidget);
      wait.complete();
      await tester.pump(const Duration(milliseconds: 100));
      expect(tester.takeException(), isNull);
    });

    testWidgets('每天现写的也能试：不带材料', (tester) async {
      final http = await pumpBuilder(tester, answer: (_, path) => path == '/plugins/mine/try' ? {'text': '先挑最小的那件。'} : null);
      await tapText(tester, '每天给我一条');
      await tapText(tester, '让 AI 每天现写');
      await tapText(tester, '下一步');
      expect(enabled(tester, '试写一次（约 1 点）'), isFalse, reason: '还没写要求');
      await tester.enterText(find.byKey(const ValueKey('input-request')), '写一句打气的话');
      await tester.pumpAndSettle();
      await tapText(tester, '试写一次（约 1 点）');
      expect(tried(http).single, {'mode': 'daily', 'prompt': '写一句打气的话', 'language': 'zh'});
      expect(find.text('先挑最小的那件。'), findsOneWidget);
      expect(find.byKey(const ValueKey('input-material')), findsNothing);
    });
  });

  group('先存着，回头再安排', () {
    testWidgets('第 2 步：名字、想到一件事时怎么说、想安排时怎么说，都写好了', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '先存着，回头再安排');
      expect(textOf(tester, '名字'), '收集箱');
      expect(textOf(tester, '想到一件事时，说'), '先记下来：周五前交报销单');
      expect(textOf(tester, '想安排时，说'), '把收集箱整理一下');
      expect(find.text('都替你写好了，不想改就直接下一步'), findsOneWidget);
      expect(find.text('先存着，有空再安排'), findsOneWidget);
      await tapText(tester, '下一步');
      expect(find.text('3/3'), findsOneWidget);
    });

    testWidgets('清空一句：当场说还差什么；改成自己的说法就能往下走', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '先存着，回头再安排');
      await type(tester, '想安排时，说', '');
      expect(find.text('还差：写一句你会怎么说'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      await type(tester, '想安排时，说', '帮我理一理');
      expect(enabled(tester, '下一步'), isTrue);
      expect(textOf(tester, '想到一件事时，说'), '先记下来：周五前交报销单');
    });
  });

  group('到点叫我', () {
    late FakeReminderPermissions permissions;
    setUp(() {
      SharedPreferences.setMockInitialValues({});
      permissions = FakeReminderPermissions()..access = NotificationAccess.denied;
    });

    Future<FakeHttp> open(WidgetTester tester) async {
      final http = await pumpBuilder(tester, permissions: permissions, answer: (_, path) => switch (path) {
            '/plugins/mine/preview' => scenesJson(PurposeKind.remind),
            '/plugins/mine' => {'id': 'u-abc12345'},
            _ => null,
          });
      await tapText(tester, '到点叫我');
      return http;
    }

    testWidgets('Scenario 只叫一声：点"起来走走"一路点到保存，工作日 10:00 和 15:00 响，没有别的能力', (tester) async {
      final http = await open(tester);
      expect([textOf(tester, '名字'), textOf(tester, '到时候说')], ['起来走走', '坐了好久，起来走走']);
      expect(permissions.requestCalls, 0, reason: '还没到选时间那一步，先不问');
      await tapText(tester, '下一步');
      expect(find.text('什么时候叫你？'), findsOneWidget);
      expect(permissions.requestCalls, 1);
      expect(find.text('15:00'), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('remind-notice')), matching: find.text('坐了好久，起来走走')), findsOneWidget);
      await tapText(tester, '下一步');
      expect(find.text('4/4'), findsOneWidget);
      expect(find.text('到点提醒你时'), findsOneWidget);
      expect(find.text('工作日 10:00、15:00'), findsOneWidget);
      expect(find.text('点开，回一句就行'), findsNothing);
      await tapText(tester, '保存');
      final saved = http.requests.lastWhere((r) => r.path == '/plugins/mine').data as Map;
      expect(saved['remind'], {'times': ['10:00', '15:00'], 'days': [1, 2, 3, 4, 5], 'text': '坐了好久，起来走走'});
      expect([saved['abilities'], saved['record'], saved['daily'], saved['page']], [<Object>[], null, null, null]);
    });

    testWidgets('自己写：名字和说的话都空着，写了才能下一步；切换例子，各自改过的都还在', (tester) async {
      await open(tester);
      await type(tester, '到时候说', '该动一动了');
      await tapText(tester, '自己写');
      expect(find.text('还差：写一下名字、写一句到时候说什么'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      await type(tester, '名字', '关电脑');
      await type(tester, '到时候说', '该睡了');
      expect(enabled(tester, '下一步'), isTrue);
      await tapText(tester, '起来走走');
      expect(textOf(tester, '到时候说'), '该动一动了');
    });

    testWidgets('没允许通知：选时间那一步写明到点不会响，照样能保存；弹窗还开着时先不说', (tester) async {
      permissions
        ..requestResult = NotificationAccess.denied
        ..popup = Completer();
      await open(tester);
      await tapText(tester, '下一步');
      expect(find.text('没有通知权限，这台手机到点不会响'), findsNothing);
      permissions.popup!.complete();
      await tester.pumpAndSettle();
      expect(find.text('没有通知权限，这台手机到点不会响'), findsOneWidget);
      await tapText(tester, '下一步');
      expect(enabled(tester, '保存'), isTrue);
    });

    testWidgets('测试账户里：走到选时间那一步不申请权限，写明不发通知', (tester) async {
      TestMode.active = true;
      addTearDown(() => TestMode.active = false);
      permissions.access = NotificationAccess.denied;
      await open(tester);
      await tapText(tester, '下一步');
      expect(find.text('测试账户不发通知'), findsOneWidget);
      expect(permissions.requestCalls, 0);
    });
  });

  group('最后一步：建好以后是这样', () {
    /// 选一类，什么都不改（每天给我一条除外），走到最后一步
    Future<FakeHttp> open(
      WidgetTester tester,
      PurposeKind kind, {
      Object? Function(String method, String path)? answer,
      int Function(String path)? statusOf,
      FakePlugins? plugins,
    }) async {
      final http = await pumpBuilder(
        tester,
        answer: (method, path) => answer?.call(method, path) ?? (path == '/plugins/mine/preview' ? scenesJson(kind) : null),
        statusOf: statusOf,
        plugins: plugins,
      );
      await tapText(tester, builderInfo().purposes.firstWhere((p) => p.kind == kind).title);
      await tapText(tester, '下一步');
      if (kind == PurposeKind.daily) {
        await tester.enterText(find.byKey(const ValueKey('input-lines')), '先完成，再完美\n今天也要记得喝水\n难的事，拆小一点就不难了');
        await tester.pumpAndSettle();
      }
      while (find.text('下一步').evaluate().isNotEmpty) {
        await tapText(tester, '下一步');
      }
      return http;
    }

    void expectInOrder(WidgetTester tester, List<String> texts) {
      final tops = [for (final text in texts) tester.getTopLeft(find.text(text).first).dy];
      expect(tops, [...tops]..sort(), reason: texts.join(' → '));
    }

    testWidgets('记东西：三个场合按顺序；Scenario 示例和说的话对得上', (tester) async {
      await open(tester, PurposeKind.log);
      expect(find.text('建好以后是这样'), findsOneWidget);
      expect(find.text('6/6'), findsOneWidget);
      expectInOrder(tester, [
        '平时聊天时', '刚喝了两杯水', '记好了', '已记下：杯数 2杯', '也可以问"这周喝了多少水"',
        '每天第一次打开聊天时', '昨天 6 杯，这周一共 18 杯', '今天没看到的话，从明天开始',
        '想翻以前的记录时', '最近 14 天一共 64 杯，记了 12 天', '杯数 2杯', '点聊天页左上角的按钮，再点"喝水记录"',
      ]);
      expect(find.text('12-24'), findsNWidgets(2), reason: '图的最后一天，和今天那条记录；日期只写月和日');
    });

    testWidgets('Scenario 最后一步也有图：先是图，下面只列 3 条记录，都在同一块里', (tester) async {
      await open(tester, PurposeKind.log);
      final chart = find.byType(PluginChartView);
      expect(chart, findsOneWidget);
      final records = [for (final text in ['杯数 2杯', '杯数 6杯', '杯数 4杯']) tester.getTopLeft(find.text(text)).dy];
      expect([tester.getBottomLeft(chart).dy, ...records], [tester.getBottomLeft(chart).dy, ...records]..sort());
      expect(find.textContaining(RegExp(r'^杯数 \d+杯$')), findsNWidgets(3));
      final card = tester.element(find.ancestor(of: chart, matching: find.byType(Card)));
      expect(tester.element(find.ancestor(of: find.text('杯数 4杯'), matching: find.byType(Card))), same(card), reason: '图和记录在同一张卡片里');
    });

    testWidgets('Scenario 下班三问：平时说的那句分给三项；到点提醒那块画出通知和一问一答，放在翻记录前面', (tester) async {
      await pumpBuilder(tester, answer: (_, path) => path == '/plugins/mine/preview' ? afterWorkScenesJson : null);
      await tapText(tester, '记东西，回头看');
      await tapText(tester, '下班三问');
      while (find.text('下一步').evaluate().isNotEmpty) {
        await tapText(tester, '下一步');
      }
      const ask = '今天最满意的一件事？\n卡在哪了？\n明天先做什么？';
      expectInOrder(tester, ['平时聊天时', '到点提醒你时', '工作日 17:30', '点开，回一句就行', '想翻以前的记录时']);
      expect(find.text(ask), findsNWidgets(2), reason: '通知上一次，点开以后秘书问一次');
      expect(find.text('登录页上线了；测试环境老是挂；明天先写周报'), findsNWidgets(2), reason: '平时说的，和到点回的');
      expect(find.text('已记下：满意的事 登录页上线了，卡住的地方 测试环境老是挂，明天先做 明天先写周报'), findsNWidgets(2));
      expect(find.descendant(of: find.byKey(const ValueKey('remind-notice')), matching: find.text('17:30')), findsOneWidget);
    });

    testWidgets('每天给我一条：卡片，和想看全部内容时', (tester) async {
      await open(tester, PurposeKind.daily);
      expectInOrder(tester, ['每天第一次打开聊天时', '先完成，再完美', '想看全部内容时', '今天也要记得喝水', '难的事，拆小一点就不难了']);
      expect(find.text('平时聊天时'), findsNothing, reason: '没有的场合不显示');
      expect(find.byType(PluginChartView), findsNothing, reason: '不记东西就没有图');
    });

    testWidgets('先存着：存一件事、看还有什么、安排到从这里拿走为止', (tester) async {
      await open(tester, PurposeKind.inbox);
      expectInOrder(tester, [
        '想到一件事时', '先记下来：周五前交报销单', '存好了，先不排进日程',
        '想看还有什么没安排时', '给妈妈买生日礼物',
        '想安排时', '把收集箱整理一下', '都建，礼物改到周日', '建好了，这两条已经从收集箱拿走', '已拿走：\n周五前交报销单\n给妈妈买生日礼物',
      ]);
      expect(find.textContaining('1. 交报销单，周五'), findsOneWidget);
    });

    testWidgets('帮我写东西：没试过就是占位文字；用户说的话带上那段内容', (tester) async {
      await open(tester, PurposeKind.write);
      expect(find.text('帮我把这周写成周报：改了登录页，修了两个 bug，和产品对了下周需求'), findsOneWidget);
      expect(find.text('（AI 会按你的要求写在这里）'), findsOneWidget);
      expect(find.text('复制'), findsNothing, reason: '占位文字不用复制');
    });

    testWidgets('试写之后换了给它的内容、没再试：最后一步说的话和写出来的是同一次的', (tester) async {
      await open(tester, PurposeKind.write, answer: (_, path) => path == '/plugins/mine/try' ? {'text': '本周完成：登录页改版'} : null);
      await tapText(tester, '上一步');
      await tapText(tester, '试写一次（约 1 点）');
      await tester.enterText(find.byKey(const ValueKey('input-material')), '写了三篇文档');
      await tester.pumpAndSettle();
      await tapText(tester, '下一步');
      expect(find.text('本周完成：登录页改版'), findsOneWidget);
      expect(find.textContaining('改了登录页'), findsOneWidget);
      expect(find.textContaining('写了三篇文档'), findsNothing);
    });

    testWidgets('试写过、没改过要求：最后一步显示试写的结果，能复制；改了要求又变回占位文字', (tester) async {
      await open(tester, PurposeKind.write, answer: (_, path) => path == '/plugins/mine/try' ? {'text': '本周完成：登录页改版'} : null);
      await tapText(tester, '上一步');
      await tapText(tester, '试写一次（约 1 点）');
      await tapText(tester, '下一步');
      expect(find.text('本周完成：登录页改版'), findsOneWidget);
      expect(find.text('复制'), findsOneWidget);
      await tapText(tester, '上一步');
      await tapText(tester, '上一步');
      await type(tester, '你的要求', '写成两段');
      await tapText(tester, '下一步');
      await tapText(tester, '下一步');
      expect(find.text('（AI 会按你的要求写在这里）'), findsOneWidget);
    });

    testWidgets('Scenario 全部用预填的内容：先存着一个字不改，保存成功，打开这个插件的详情页', (tester) async {
      final plugins = FakePlugins();
      final http = await open(
        tester, PurposeKind.inbox, plugins: plugins,
        answer: (method, path) => method == 'POST' && path == '/plugins/mine' ? {'id': 'u-abc12345'} : null,
      );
      final loadsBefore = plugins.loads;
      await tapText(tester, '保存');
      final saved = http.requests.lastWhere((r) => r.path == '/plugins/mine').data as Map;
      expect(saved['name'], '收集箱');
      expect((saved['abilities'] as List).map((a) => a['example']), ['先记下来：周五前交报销单', '把收集箱整理一下']);
      expect((saved['abilities'] as List).any((a) => (a as Map).containsKey('when')), isFalse, reason: '由后端按例句生成');
      expect(plugins.loads, loadsBefore + 1, reason: '目录要重新取一次');
      expect(find.text('DETAIL u-abc12345'), findsOneWidget);
    });

    testWidgets('Scenario 后端发现的问题能直接去改：名字不合格，"去改"回到填名字的那一步，内容都还在', (tester) async {
      await open(
        tester, PurposeKind.log,
        statusOf: (path) => path == '/plugins/mine' ? 400 : 200,
        answer: (method, path) => path == '/plugins/mine'
            ? {'message': '名字最多 12 个字符', 'issues': [
                {'path': 'name', 'reason': '名字最多 12 个字符'},
                {'path': 'abilities.0.example', 'reason': '跟秘书说的那句话最多 30 个字符'},
              ]}
            : null,
      );
      await tapText(tester, '保存');
      expect(find.text('名字最多 12 个字符'), findsOneWidget);
      expect(find.text('跟秘书说的那句话最多 30 个字符'), findsOneWidget);
      expect(find.text('去改'), findsNWidgets(2));
      await tester.tap(find.text('去改').first);
      await tester.pumpAndSettle();
      expect(find.text('2/6'), findsOneWidget);
      expect(textOf(tester, '名字'), '喝水记录');
      for (var i = 0; i < 4; i++) {
        await tapText(tester, '下一步');
      }
      expect(find.text('名字最多 12 个字符'), findsNothing, reason: '重新走到最后一步，旧的原因不再显示');
      await tapText(tester, '保存');
      await tester.tap(find.text('去改').last);
      await tester.pumpAndSettle();
      expect(find.text('3/6'), findsOneWidget);
    });

    testWidgets('到 20 个上限：显示原因，没有"去改"', (tester) async {
      await open(
        tester, PurposeKind.log,
        statusOf: (path) => path == '/plugins/mine' ? 400 : 200,
        answer: (_, path) => path == '/plugins/mine'
            ? {'message': '最多建 20 个插件', 'issues': [{'path': 'plugins', 'reason': '最多建 20 个插件'}]}
            : null,
      );
      await tapText(tester, '保存');
      expect(find.text('最多建 20 个插件'), findsOneWidget);
      expect(find.text('去改'), findsNothing);
    });

    testWidgets('生成样子时后端就说不合格：原因和"去改"照样显示，保存点不了', (tester) async {
      await open(
        tester, PurposeKind.log,
        statusOf: (path) => path == '/plugins/mine/preview' ? 400 : 200,
        answer: (_, path) => path == '/plugins/mine/preview'
            ? {'message': 'x', 'issues': [{'path': 'record.fields.0.label', 'reason': '每一项的名字最多 8 个字符'}]}
            : null,
      );
      expect(find.text('每一项的名字最多 8 个字符'), findsOneWidget);
      expect(enabled(tester, '保存'), isFalse);
      await tapText(tester, '去改');
      expect(find.text('2/6'), findsOneWidget);
    });

    testWidgets('连不上网：说明原因，能重试；保存失败也说明原因，内容还在', (tester) async {
      var broken = true;
      final http = await open(
        tester, PurposeKind.log,
        statusOf: (path) => broken && path.startsWith('/plugins/mine') ? 500 : 200,
        answer: (_, path) => broken && path.startsWith('/plugins/mine') ? {'message': '服务器开小差了'} : null,
      );
      expect(find.text('服务器开小差了'), findsOneWidget);
      expect(enabled(tester, '保存'), isFalse);
      broken = false;
      await tapText(tester, '重试');
      expect(find.text('平时聊天时'), findsOneWidget);
      broken = true;
      await tapText(tester, '保存');
      expect(find.text('服务器开小差了'), findsOneWidget);
      expect(find.text('平时聊天时'), findsOneWidget);
      expect(enabled(tester, '保存'), isTrue, reason: '能再点一次');
      expect(http.requests.where((r) => r.path == '/plugins/mine'), hasLength(1));
    });

    testWidgets('说法本来就以冒号结尾：后面接内容时不会有两个冒号', (tester) async {
      await open(tester, PurposeKind.write, answer: (_, path) => path != '/plugins/mine/preview' ? null : {
        'scenes': [
          {'type': 'chat', 'say': '帮我翻译：', 'reply': '写好了', 'ai': true,
            'card': {'title': '翻译助手', 'blocks': [{'type': 'text', 'text': '（AI 会按你的要求写在这里）', 'copyable': true}]}},
        ],
      });
      expect(find.text('帮我翻译：改了登录页，修了两个 bug，和产品对了下周需求'), findsOneWidget);
    });

    testWidgets('滚到下面点保存没成：自己滚回上面，看得到原因', (tester) async {
      tester.view
        ..physicalSize = const Size(390, 500)
        ..devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await open(
        tester, PurposeKind.inbox,
        statusOf: (path) => path == '/plugins/mine' ? 400 : 200,
        answer: (_, path) => path == '/plugins/mine'
            ? {'message': '最多建 20 个插件', 'issues': [{'path': 'plugins', 'reason': '最多建 20 个插件'}]}
            : null,
      );
      await tester.drag(find.byType(SingleChildScrollView), const Offset(0, -2000));
      await tester.pumpAndSettle();
      await tapText(tester, '保存');
      expect(find.text('最多建 20 个插件').hitTestable(), findsOneWidget);
    });

    testWidgets('回去改了再进来，早先取的样子晚到了也不用', (tester) async {
      Map<String, dynamic> scenes(String name) => {
            'scenes': [{'type': 'daily', 'ai': false, 'card': {'title': name, 'blocks': [{'type': 'text', 'text': '$name的样子'}]}}],
          };
      final waits = <Completer<void>>[];
      final http = await pumpBuilder(tester);
      http
        ..beforeFetch = ((_) {
          waits.add(Completer<void>());
          return waits.last.future;
        })
        ..bodyOf = (options) => scenes((options.data as Map)['name'] as String);
      Future<void> goTo(String button) async {
        await tester.tap(find.text(button));
        await tester.pump(const Duration(milliseconds: 100));
      }
      await goTo('先存着，回头再安排');
      await goTo('下一步');
      await goTo('上一步');
      await tester.enterText(inputOf('名字'), '杂事');
      await tester.pump();
      await goTo('下一步');
      waits[1].complete();
      await tester.pumpAndSettle();
      waits[0].complete();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pumpAndSettle();
      expect(find.text('杂事的样子'), findsOneWidget);
      expect(find.text('收集箱的样子'), findsNothing);
    });

    testWidgets('保存的时候按钮不能点，不会存两次', (tester) async {
      final http = await open(tester, PurposeKind.inbox, answer: (method, path) => path == '/plugins/mine' ? {'id': 'u-abc12345'} : null);
      final wait = Completer<void>();
      http.beforeFetch = (_) => wait.future;
      await tester.tap(find.text('保存'));
      await tester.tap(find.text('保存'));
      await tester.pump();
      expect(enabled(tester, '正在保存…'), isFalse);
      expect(enabled(tester, '上一步'), isFalse);
      wait.complete();
      await tester.pumpAndSettle();
      expect(http.requests.where((r) => r.path == '/plugins/mine'), hasLength(1));
    });
  });

  group('更多设置', () {
    const lines = {'scenes': <Object>[]};

    /// 走到"喝水记录"的最后一步，点进"更多设置"
    Future<FakeHttp> open(WidgetTester tester) async {
      final http = await pumpBuilder(tester, answer: (method, path) => switch (path) {
            '/plugins/mine/preview' => lines,
            '/plugins/mine' => {'id': 'u-abc12345'},
            _ => null,
          });
      await tapText(tester, '记东西，回头看');
      for (var i = 0; i < 4; i++) {
        await tapText(tester, '下一步');
      }
      await tapText(tester, '更多设置');
      return http;
    }

    testWidgets('一页列出全部选项，没有步数；"改好了"回到最后一步，重新生成样子', (tester) async {
      final http = await open(tester);
      for (final title in ['名字和图标', '要记的', '每次记什么', '秘书会做什么', '每天给我一张', '点开插件看到什么', '到点提醒']) {
        expect(find.text(title), findsOneWidget);
      }
      expect(find.textContaining(RegExp(r'^\d/6$')), findsNothing);
      expect(find.text('上一步'), findsNothing);
      final before = http.requests.where((r) => r.path == '/plugins/mine/preview').length;
      await tapText(tester, '改好了');
      expect(find.text('6/6'), findsOneWidget);
      expect(http.requests.where((r) => r.path == '/plugins/mine/preview').length, before + 1);
    });

    testWidgets('从这里返回也回到最后一步', (tester) async {
      await open(tester);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('6/6'), findsOneWidget);
    });

    testWidgets('Scenario 混着搭：喝水记录的卡片改成让 AI 每天现写，保存后两样都有；最后一步的上一步也回到更多设置', (tester) async {
      final http = await open(tester);
      await tapText(tester, 'AI 每天现写');
      expect(find.text('还差：写一句要求'), findsOneWidget);
      expect(enabled(tester, '改好了'), isFalse);
      await tester.enterText(find.byKey(const ValueKey('input-request')), '写一句提醒喝水的话');
      await tester.pumpAndSettle();
      await tapText(tester, '改好了');
      expect(find.text('建好以后是这样'), findsOneWidget);
      expect(find.textContaining(RegExp(r'^\d/6$')), findsNothing, reason: '已经不是"记东西"的几步能表达的了');
      await tapText(tester, '上一步');
      expect(find.text('每天给我一张'), findsOneWidget);
      await tapText(tester, '改好了');
      await tapText(tester, '保存');
      final saved = http.requests.lastWhere((r) => r.path == '/plugins/mine').data as Map;
      expect(saved['daily'], {'source': 'model', 'prompt': '写一句提醒喝水的话'});
      expect((saved['abilities'] as List).map((a) => a['action']), ['add_record', 'show_recent']);
      expect(saved['record'], isNotNull);
    });

    testWidgets('混着搭、点了「改好了」，回来又改回原样：返回到最后一步，不会掉回「选用途」', (tester) async {
      await open(tester);
      await tapText(tester, 'AI 每天现写');
      await tester.enterText(find.byKey(const ValueKey('input-request')), '写一句提醒喝水的话');
      await tester.pumpAndSettle();
      await tapText(tester, '改好了');
      await tapText(tester, '上一步');
      await tapText(tester, '昨天和这周的数');
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('建好以后是这样'), findsOneWidget);
      expect(find.text('6/6'), findsOneWidget);
      await tapText(tester, '上一步');
      expect(find.text('5/6'), findsOneWidget);
      for (var i = 0; i < 3; i++) {
        await tapText(tester, '上一步');
      }
      expect(textOf(tester, '名字'), '喝水记录');
    });

    testWidgets('混着搭之后又改回来：又认得出是记东西', (tester) async {
      await open(tester);
      await tapText(tester, '不给');
      await tapText(tester, '改好了');
      expect(find.text('6/6'), findsOneWidget);
    });

    testWidgets('秘书会做什么：加一项、换做法、删一项，最多 3 项', (tester) async {
      await open(tester);
      await tapText(tester, '＋ 再加一项（最多 3 项）');
      expect(find.text('＋ 再加一项（最多 3 项）'), findsNothing);
      await choose(tester, 'ability-2-action', '按我的要求写');
      expect(find.textContaining('还差'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('ability-2-example')), '帮我写一句喝水的提醒');
      await tester.enterText(find.byKey(const ValueKey('ability-2-request')), '写短一点');
      await tester.pumpAndSettle();
      expect(enabled(tester, '改好了'), isTrue);
      await tester.ensureVisible(find.byKey(const ValueKey('ability-1-remove')));
      expect(tester.widget<IconButton>(find.byKey(const ValueKey('ability-1-remove'))).tooltip, '删除', reason: '读屏念得出');
      await tester.tap(find.byKey(const ValueKey('ability-1-remove')));
      await tester.pumpAndSettle();
      expect(find.text('＋ 再加一项（最多 3 项）'), findsOneWidget);
      expect(tester.widget<TextField>(find.byKey(const ValueKey('ability-1-example'))).controller!.text, '帮我写一句喝水的提醒');
    });

    testWidgets('自己定的插件也能在这里删掉一项', (tester) async {
      await pumpBuilder(tester);
      await tapText(tester, '记东西，回头看');
      await tapText(tester, '自己定');
      await type(tester, '名字', '俯卧撑');
      await tester.enterText(find.byKey(const ValueKey('field-0-label')), '个数');
      await tester.pumpAndSettle();
      for (var i = 0; i < 4; i++) {
        await tapText(tester, '下一步');
      }
      await tapText(tester, '更多设置');
      final remove = find.byKey(const ValueKey('ability-0-remove'));
      await tester.ensureVisible(remove);
      await tester.tap(remove);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(tester.widget<TextField>(find.byKey(const ValueKey('ability-0-example'))).controller!.text, '最近俯卧撑怎么样');
      expect(enabled(tester, '改好了'), isTrue);
    });

    testWidgets('带上记过的内容：让 AI 写时可以带最近几天的，整理成任务时带还存着的全部', (tester) async {
      final http = await open(tester);
      await choose(tester, 'ability-1-action', '按我的要求写');
      await tester.enterText(find.byKey(const ValueKey('ability-1-request')), '写成一段');
      await tapText(tester, '带上最近 7 天记过的');
      await tapText(tester, '改好了');
      await tapText(tester, '保存');
      final saved = http.requests.lastWhere((r) => r.path == '/plugins/mine').data as Map;
      expect((saved['abilities'] as List)[1], {'action': 'ask_model', 'example': '这周喝了多少水', 'prompt': '写成一段', 'recentDays': 7});
    });

    testWidgets('不记东西了：要用到记录的几样当场说还差什么', (tester) async {
      await open(tester);
      await tapText(tester, '不记东西');
      expect(find.text('还差：选上"要记东西"，或者去掉要用到它的几项'), findsOneWidget);
      expect(enabled(tester, '改好了'), isFalse);
      await tapText(tester, '要记东西');
      expect(find.text('杯数'), findsOneWidget, reason: '改回来，原来写的还在');
      expect(enabled(tester, '改好了'), isTrue);
    });

    testWidgets('收集箱改成不记东西：看不见的"带上还存着的"不会挡着"改好了"', (tester) async {
      await pumpBuilder(tester, answer: (_, path) => path == '/plugins/mine/preview' ? lines : null);
      await tapText(tester, '先存着，回头再安排');
      await tapText(tester, '下一步');
      await tapText(tester, '更多设置');
      await tapText(tester, '不记东西');
      await tester.ensureVisible(find.byKey(const ValueKey('ability-0-remove')));
      await tester.tap(find.byKey(const ValueKey('ability-0-remove')));
      await tester.pumpAndSettle();
      await tapText(tester, '只有简介');
      expect(find.textContaining('还差'), findsNothing);
      expect(enabled(tester, '改好了'), isTrue);
    });

    testWidgets('收集箱点了"不记东西"又点回来：还带着存着的内容，不会悄悄没了', (tester) async {
      final http = await pumpBuilder(tester, answer: (_, path) => path == '/plugins/mine/preview' ? lines : null);
      await tapText(tester, '先存着，回头再安排');
      await tapText(tester, '下一步');
      await tapText(tester, '更多设置');
      await tapText(tester, '不记东西');
      await tapText(tester, '要记东西');
      await tapText(tester, '改好了');
      expect((((http.requests.last.data as Map)['abilities'] as List)[1] as Map)['recentDays'], 31);
      expect(find.text('3/3'), findsOneWidget);
    });

    testWidgets('选"整理成任务"：默认带上存着的内容，不然整理不出什么', (tester) async {
      await open(tester);
      await tapText(tester, '＋ 再加一项（最多 3 项）');
      await choose(tester, 'ability-2-action', '整理成任务');
      expect(find.text('带上存着的全部内容'), findsOneWidget);
      expect(tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value, isTrue);
    });

    testWidgets('不记东西时，要用到记录的那几项旁边都标出来', (tester) async {
      await open(tester);
      expect(find.text('这一项要用到记下的东西'), findsNothing);
      await tapText(tester, '不记东西');
      // 记一条、告诉我最近的、昨天和这周的数、记过的内容
      expect(find.text('这一项要用到记下的东西'), findsNWidgets(4));
    });

    testWidgets('又选了一遍原来的做法：什么都不变，还认得出是哪一类', (tester) async {
      await pumpBuilder(tester, answer: (_, path) => path == '/plugins/mine/preview' ? lines : null);
      await tapText(tester, '先存着，回头再安排');
      await tapText(tester, '下一步');
      await tapText(tester, '更多设置');
      await choose(tester, 'ability-1-action', '整理成任务');
      await tapText(tester, '改好了');
      expect(find.text('3/3'), findsOneWidget);
    });

    testWidgets('每天那张换成 AI 写、又换回自己写好的：点开还是看全部内容', (tester) async {
      await pumpBuilder(tester, answer: (_, path) => path == '/plugins/mine/preview' ? lines : null);
      await tapText(tester, '每天给我一条');
      await tapText(tester, '下一步');
      await tester.enterText(find.byKey(const ValueKey('input-lines')), '先完成，再完美');
      await tester.pumpAndSettle();
      await tapText(tester, '下一步');
      await tapText(tester, '更多设置');
      await tapText(tester, 'AI 每天现写');
      await tapText(tester, '我写好的一批');
      await tapText(tester, '改好了');
      expect(find.text('4/4'), findsOneWidget);
    });

    testWidgets('不记东西的插件再加一项：先给"按我的要求写"，不会一加就说还差要记的', (tester) async {
      await pumpBuilder(tester, answer: (_, path) => path == '/plugins/mine/preview' ? lines : null);
      await tapText(tester, '帮我写东西');
      await tapText(tester, '下一步');
      await tapText(tester, '下一步');
      await tapText(tester, '更多设置');
      await tapText(tester, '＋ 再加一项（最多 3 项）');
      expect(find.text('按我的要求写'), findsNWidgets(2));
      expect(find.textContaining('要记东西"'), findsNothing);
    });

    testWidgets('点开插件看到一段说明：没写时还差一段说明', (tester) async {
      await open(tester);
      await tapText(tester, '一段说明');
      expect(find.text('还差：写一段说明'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('input-page-text')), '每天八杯水');
      await tester.pumpAndSettle();
      expect(enabled(tester, '改好了'), isTrue);
      await tapText(tester, '只有简介');
      expect(find.byKey(const ValueKey('input-page-text')), findsNothing);
    });

    testWidgets('Scenario 每周五问一次周报：从这里加提醒，写了问的话才能"改好了"；之后编辑直接进更多设置', (tester) async {
      SharedPreferences.setMockInitialValues({});
      final http = await pumpBuilder(tester, answer: (_, path) => path == '/plugins/mine/preview' ? {'scenes': <Object>[]} : null);
      await tapText(tester, '帮我写东西');
      await tapText(tester, '下一步');
      await tapText(tester, '下一步');
      await tapText(tester, '更多设置');
      final remind = find.widgetWithText(Card, '到点提醒我');
      await tester.ensureVisible(remind);
      expect(find.text('有些手机的省电设置会拦掉提醒，漏了会出事的别靠它，比如吃药'), findsNothing);
      await tester.tap(find.descendant(of: remind, matching: find.byType(Switch)));
      await tester.pumpAndSettle();
      expect(find.text('有些手机的省电设置会拦掉提醒，漏了会出事的别靠它，比如吃药'), findsOneWidget);
      expect(find.text('还差：写一句到时候说什么'), findsOneWidget);
      await tapText(tester, '自己选');
      for (final day in ['一', '二', '三', '四', '六', '日']) {
        await tapText(tester, day);
      }
      await type(tester, '到时候说', '这周干了什么？');
      expect(find.byKey(const ValueKey('remind-notice')), findsNothing, reason: '这一页已经很长，样子在最后一步看');
      await tapText(tester, '改好了');
      final sent = http.requests.lastWhere((r) => r.path == '/plugins/mine/preview').data as Map;
      expect(sent['remind'], {'times': ['21:00'], 'days': [5], 'text': '这周干了什么？'});
      expect(find.text('建好以后是这样'), findsOneWidget);
      expect(find.textContaining(RegExp(r'^\d/\d$')), findsNothing, reason: '周报自己的几步里没有提醒');
    });

    testWidgets('改用我写好的一批：卡片和点开看到的都能选它', (tester) async {
      await open(tester);
      expect(find.text('我写好的内容'), findsNothing, reason: '没写内容时没有可看的');
      await tapText(tester, '我写好的一批');
      await tester.enterText(find.byKey(const ValueKey('input-lines')), '先喝一杯\n再喝一杯');
      await tester.pumpAndSettle();
      await tapText(tester, '我写好的内容');
      expect(enabled(tester, '改好了'), isTrue);
      await tapText(tester, '昨天和这周的数');
      expect(find.text('记过的内容'), findsOneWidget);
      expect(enabled(tester, '改好了'), isTrue, reason: '点开看到的自动换回记过的内容');
    });
  });

  group('编辑', () {
    Map<String, dynamic> packageOf(PurposeKind kind, {Map<String, dynamic> change = const {}}) => {
          'version': 1, 'language': 'zh',
          ...builderInfo().purposes.firstWhere((p) => p.kind == kind).examples.first.draft.toJson(),
          ...change,
        };

    /// 打开编辑页；package 是 GET /plugins/mine/:id 给的插件包
    Future<FakeHttp> open(
      WidgetTester tester,
      Map<String, dynamic> package, {
      bool hasRecords = false,
      bool needsFix = false,
      String language = 'zh',
      int Function(String path)? statusOf,
    }) =>
        pumpBuilder(
          tester,
          pluginId: 'u-abc12345',
          language: language,
          statusOf: statusOf,
          answer: (method, path) => method == 'GET' && path == '/plugins/mine/u-abc12345'
              ? {'id': 'u-abc12345', 'package': package, 'needsFix': needsFix, 'hasRecords': hasRecords}
              : null,
        );

    Map<String, dynamic> sentOf(FakeHttp http) =>
        http.requests.lastWhere((r) => r.method == 'PUT').data as Map<String, dynamic>;

    testWidgets('以前设过带最近 14 天的：写的就是 14 天', (tester) async {
      await open(tester, packageOf(PurposeKind.log, change: {
        'abilities': [{'action': 'ask_model', 'example': '帮我写个总结', 'prompt': '写短一点', 'recentDays': 14}],
      }));
      expect(find.text('带上最近 14 天记过的'), findsOneWidget);
      expect(tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value, isTrue);
    });

    testWidgets('Scenario 按用途打开：从第 2 步开始，全都填好；不显示例子；在这一步返回就离开', (tester) async {
      await open(tester, packageOf(PurposeKind.log));
      expect(find.text('2/6'), findsOneWidget);
      expect(textOf(tester, '名字'), '喝水记录');
      expect(find.text('杯数'), findsOneWidget);
      expect(find.text('点一个现成的，改改就行'), findsNothing);
      expect(find.text('上一步'), findsNothing);
      await tapText(tester, '下一步');
      expect([textOf(tester, '记的时候'), textOf(tester, '问的时候')], ['刚喝了两杯水', '这周喝了多少水']);
      await tapText(tester, '上一步');
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('OPEN'), findsOneWidget);
    });

    testWidgets('改完保存：发到这个插件，改过名字图标不跟着变，回到来的那一页', (tester) async {
      final plugins = FakePlugins();
      final http = await pumpBuilder(
        tester, pluginId: 'u-abc12345', plugins: plugins,
        answer: (method, path) => method == 'GET' && path == '/plugins/mine/u-abc12345'
            ? {'id': 'u-abc12345', 'package': packageOf(PurposeKind.log), 'needsFix': false, 'hasRecords': false}
            : null,
      );
      await type(tester, '名字', '多喝水');
      for (var i = 0; i < 4; i++) {
        await tapText(tester, '下一步');
      }
      final loadsBefore = plugins.loads;
      await tapText(tester, '保存');
      final put = http.requests.lastWhere((r) => r.method == 'PUT');
      expect(put.path, '/plugins/mine/u-abc12345');
      expect((put.data as Map)['name'], '多喝水');
      expect(((put.data as Map)['icon'] as Map)['glyph'], '水');
      expect(plugins.loads, loadsBefore + 1);
      expect(find.text('OPEN'), findsOneWidget);
    });

    testWidgets('Scenario 编辑时换掉卡片又换回来：返回到最后一步，再上一步是「要不要到点提醒」', (tester) async {
      final http = await open(tester, packageOf(PurposeKind.log));
      for (var i = 0; i < 4; i++) {
        await tapText(tester, '下一步');
      }
      await tapText(tester, '更多设置');
      await tapText(tester, 'AI 每天现写');
      await tester.enterText(find.byKey(const ValueKey('input-request')), '写一句提醒喝水的话');
      await tester.pumpAndSettle();
      await tapText(tester, '改好了');
      await tapText(tester, '上一步');
      await tapText(tester, '不给');
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('建好以后是这样'), findsOneWidget);
      await tapText(tester, '上一步');
      expect(find.text('要不要到点提醒你？'), findsOneWidget);
      await tapText(tester, '下一步');
      await tapText(tester, '保存');
      expect(sentOf(http).containsKey('daily'), isFalse); // 「不给」就是没有这一项
      expect(sentOf(http)['name'], '喝水记录');
    });

    test('每一类编辑时都一样：换掉又换回来，返回到最后一步，一直往回是打开时的那一步', () {
      for (final kind in PurposeKind.values) {
        final draft = builderInfo().purposes.firstWhere((p) => p.kind == kind).examples.first.draft;
        if (kind == PurposeKind.practice) draft.plan = PlanDraft();
        final edit = BuilderController.edit(builderInfo(), 'zh', 'u-1', draft.copy(), hasRecords: false);
        final entry = edit.step;
        while (edit.step != BuilderStep.result) {
          edit.next();
        }
        final (daily, prompt, page) = (edit.draft.daily, edit.draft.dailyPrompt, edit.draft.page);
        edit
          ..openMore()
          ..edit((d) => d
            ..daily = daily == RecipeDailySource.model ? RecipeDailySource.recordsSummary : RecipeDailySource.model
            ..dailyPrompt = '写一句')
          ..next()
          ..back();
        expect(edit.step, BuilderStep.more, reason: '$kind');
        edit
          ..edit((d) => d
            ..daily = daily
            ..dailyPrompt = prompt
            ..page = page)
          ..back();
        expect(edit.step, BuilderStep.result, reason: '$kind');
        for (var i = 0; i < 6 && !edit.atEntry; i++) {
          edit.back();
        }
        expect(edit.step, entry, reason: '$kind');
        edit.dispose();
      }
    });

    testWidgets('Scenario 混着搭过的插件：直接打开更多设置，内容都在；返回就离开', (tester) async {
      await open(tester, packageOf(PurposeKind.log, change: {'daily': {'source': 'model', 'prompt': '写一句提醒喝水的话'}}));
      expect(find.text('更多设置'), findsOneWidget);
      expect(textOf(tester, '名字'), '喝水记录');
      expect(find.text('写一句提醒喝水的话'), findsOneWidget);
      expect(find.byKey(const ValueKey('ability-0-example')), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('OPEN'), findsOneWidget);
    });

    testWidgets('以前写过的"秘书什么时候用"：没碰的原样发回去，改了说法的那项不带', (tester) async {
      final package = packageOf(PurposeKind.log);
      package['abilities'] = [
        {'action': 'add_record', 'when': '用户说喝了水时', 'example': '刚喝了两杯水'},
        {'action': 'show_recent', 'when': '用户问最近喝了多少水时'},
      ];
      final http = await open(tester, package);
      await tapText(tester, '下一步');
      expect(enabled(tester, '下一步'), isTrue, reason: '旧插件没有例句也能过');
      await type(tester, '记的时候', '喝了一杯水');
      for (var i = 0; i < 3; i++) {
        await tapText(tester, '下一步');
      }
      await tapText(tester, '保存');
      expect(sentOf(http)['abilities'], [
        {'action': 'add_record', 'example': '喝了一杯水'},
        {'action': 'show_recent', 'when': '用户问最近喝了多少水时'},
      ]);
    });

    testWidgets('Scenario 有记录时不能删字段：已有的项不能删、不能改类型、选项只能加；能改名字、加新的', (tester) async {
      final package = {
        ...packageOf(PurposeKind.log),
        ...exampleOf(PurposeKind.log, 'spending').draft.toJson(),
      };
      (package['record'] as Map)['fields'] = [
        for (final (i, f) in ((package['record'] as Map)['fields'] as List).indexed) {...f as Map<String, dynamic>, 'key': 'f${i + 1}'},
      ];
      final http = await open(tester, package, hasRecords: true);
      await tapText(tester, '金额');
      expect(find.byKey(const ValueKey('field-0-remove')), findsNothing);
      expect(tester.widget<DropdownButton<RecipeFieldType>>(find.byKey(const ValueKey('field-0-type'))).onChanged, isNull);
      await tapText(tester, '花在哪');
      final options = find.byKey(const ValueKey('field-1-options'));
      await tester.enterText(options, '吃饭，交通');
      await tester.pumpAndSettle();
      expect(find.text('已经有记录，原来的选项不能删改，只能加'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      await tester.enterText(options, '吃饭，交通，购物，其他，看病');
      await tester.pumpAndSettle();
      await tapText(tester, '＋ 再记一项（最多 6 项）');
      expect(find.byKey(const ValueKey('field-3-remove')), findsOneWidget, reason: '新加的还能删');
      await tester.enterText(find.byKey(const ValueKey('field-3-label')), '和谁');
      await tester.pumpAndSettle();
      for (var i = 0; i < 4; i++) {
        await tapText(tester, '下一步');
      }
      await tapText(tester, '保存');
      final fields = (sentOf(http)['record'] as Map)['fields'] as List;
      expect(fields.map((f) => (f as Map)['key']), ['f1', 'f2', 'f3', null]);
      expect((fields[1] as Map)['options'], hasLength(5));
    });

    testWidgets('有记录时在更多设置里也不能改成不记', (tester) async {
      await open(tester, packageOf(PurposeKind.log, change: {'daily': {'source': 'model', 'prompt': '写一句'}}), hasRecords: true);
      expect(find.text('不记东西'), findsNothing);
    });

    testWidgets('存着的内容超过现在的数量上限：按钮上方说清楚是哪里超了，删到够为止', (tester) async {
      final package = packageOf(PurposeKind.log);
      (package['record'] as Map)['fields'] = [for (var i = 1; i <= 7; i++) {'label': '第$i项', 'type': 'text'}];
      await open(tester, package);
      expect(find.text('每次最多记 6 项'), findsOneWidget);
      expect(enabled(tester, '下一步'), isFalse);
      await tapText(tester, '第7项');
      await tester.tap(find.byKey(const ValueKey('field-6-remove')));
      await tester.pumpAndSettle();
      expect(find.text('每次最多记 6 项'), findsNothing);
      expect(enabled(tester, '下一步'), isTrue);
    });

    testWidgets('插件是中文的，界面是英文：上限和图标的规则按插件的语言', (tester) async {
      final http = await open(tester, packageOf(PurposeKind.log), language: 'en');
      await tapText(tester, 'Edit');
      expect(find.text('9/30'), findsOneWidget);
      for (var i = 0; i < 4; i++) {
        await tapText(tester, 'Next');
      }
      final previews = http.requests.where((r) => r.path == '/plugins/mine/preview');
      expect(previews.map((r) => (r.data as Map)['language']), ['zh', 'zh'], reason: '不带的话后端按界面的英文检查，中文的图标过不去，保存就一直点不了');
      expect(enabled(tester, 'Save'), isTrue);
    });

    testWidgets('以前建的插件，什么都不改就保存：内容和原来一样', (tester) async {
      final old = {
        'version': 1, 'language': 'zh', 'name': '读书会', 'icon': {'glyph': '书', 'color': '#2563EB'}, 'intro': '记读了什么，写书评',
        'record': {'fields': [
          {'key': 'f1', 'label': '页数', 'type': 'number', 'unit': '页'},
          {'key': 'f2', 'label': '哪本', 'type': 'choice', 'options': ['小说', '历史']},
        ]},
        'abilities': [
          {'action': 'add_record', 'when': '用户说读了多少页时'},
          {'action': 'ask_model', 'when': '用户要写书评时', 'example': '写个书评', 'prompt': '写两百字', 'recentDays': 14},
        ],
        'daily': {'source': 'pool', 'pool': ['开卷有益', '每天十页'], 'order': 'random'},
        'page': {'show': 'text', 'text': '每周日整理一次'},
      };
      final http = await open(tester, old, hasRecords: true);
      expect(find.text('名字和图标'), findsOneWidget, reason: '混着搭的直接打开更多设置');
      await tapText(tester, '改好了');
      await tapText(tester, '保存');
      expect(sentOf(http), {...old}..remove('version'));
    });

    testWidgets('以前只写了"什么时候用"、没写例句的：打了字又删掉，原来的还在', (tester) async {
      final http = await open(tester, packageOf(PurposeKind.log, change: {
        'abilities': [{'action': 'add_record', 'when': '用户说喝了水时'}, {'action': 'show_recent', 'when': '用户问喝了多少时'}],
      }));
      await tapText(tester, '下一步');
      expect(find.text('以前设好的还在用。写一句平时的说法，就改成听这句'), findsOneWidget);
      await type(tester, '记的时候', '喝');
      await type(tester, '记的时候', '');
      expect(enabled(tester, '下一步'), isTrue);
      await type(tester, '问的时候', '这周喝了多少');
      for (var i = 0; i < 3; i++) {
        await tapText(tester, '下一步');
      }
      await tapText(tester, '保存');
      expect(sentOf(http)['abilities'], [
        {'action': 'add_record', 'when': '用户说喝了水时'},
        {'action': 'show_recent', 'example': '这周喝了多少'},
      ]);
    });

    testWidgets('换了做法又换回来：没碰过的说法和"什么时候用"都还是原来的', (tester) async {
      final http = await open(tester, packageOf(PurposeKind.log, change: {
        'abilities': [{'action': 'add_record', 'when': '用户说喝了水时'}],
      }));
      await choose(tester, 'ability-0-action', '告诉我最近的');
      expect(enabled(tester, '改好了'), isFalse, reason: '换成别的做法，要重新写怎么说');
      await choose(tester, 'ability-0-action', '记一条');
      await tapText(tester, '改好了');
      await tapText(tester, '保存');
      expect(sentOf(http)['abilities'], [{'action': 'add_record', 'when': '用户说喝了水时'}]);
    });

    testWidgets('带着最近 14 天记录的那一项，换了做法又换回来：还是 14 天', (tester) async {
      await open(tester, packageOf(PurposeKind.log, change: {
        'abilities': [{'action': 'ask_model', 'example': '帮我写个总结', 'prompt': '写短一点', 'recentDays': 14}],
      }));
      await choose(tester, 'ability-0-action', '告诉我最近的');
      await choose(tester, 'ability-0-action', '按我的要求写');
      expect(find.text('带上最近 14 天记过的'), findsOneWidget);
      expect(tester.widget<CheckboxListTile>(find.byType(CheckboxListTile)).value, isTrue);
    });

    testWidgets('插件包里的语言认不出来：按界面的语言，存得上', (tester) async {
      final http = await open(tester, packageOf(PurposeKind.log, change: {'language': 'fr'}), needsFix: true);
      for (var i = 0; i < 4; i++) {
        await tapText(tester, '下一步');
      }
      await tapText(tester, '保存');
      expect(sentOf(http)['language'], 'zh');
    });

    testWidgets('读不出来的旧插件：后端不锁，这里也不锁，才改得好', (tester) async {
      final package = packageOf(PurposeKind.log, change: {
        'record': {'fields': [{'key': 'f1', 'label': '杯数', 'type': 'number', 'unit': '杯'}]},
      });
      await open(tester, package, hasRecords: true, needsFix: true);
      await tapText(tester, '杯数');
      expect(tester.widget<DropdownButton<RecipeFieldType>>(find.byKey(const ValueKey('field-0-type'))).onChanged, isNotNull);
    });

    testWidgets('取不到这个插件：说明原因，能重试', (tester) async {
      var broken = true;
      final http = await pumpBuilder(
        tester, pluginId: 'u-abc12345',
        statusOf: (path) => broken && path == '/plugins/mine/u-abc12345' ? 500 : 200,
        answer: (method, path) => path != '/plugins/mine/u-abc12345' ? null : broken
            ? {'message': '服务器开小差了'}
            : {'id': 'u-abc12345', 'package': packageOf(PurposeKind.log), 'needsFix': false, 'hasRecords': false},
      );
      expect(find.text('服务器开小差了'), findsOneWidget);
      broken = false;
      await tapText(tester, '重试');
      expect(textOf(tester, '名字'), '喝水记录');
      expect(http.requests.where((r) => r.path == '/plugins/mine/u-abc12345'), hasLength(2));
    });
  });
}
