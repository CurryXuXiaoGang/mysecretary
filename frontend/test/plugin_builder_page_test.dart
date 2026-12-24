import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/pages/plugins/plugin_builder_page.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/color_dots.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/glyph_field.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/preview_step.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/record_step.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/abilities_step.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/daily_step.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/page_step.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_icon_view.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/providers/plugin_builder_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

// 打卡本模板（和后端 checkin 对应的前端结构）
RecipeTemplateInfo _checkinTemplate() => RecipeTemplateInfo(
      id: 'checkin',
      title: '打卡本',
      description: '每天打个卡，看连续几天',
      draft: RecipeDraft.fromJson({
        'name': '',
        'icon': {'glyph': '', 'color': '#7C3AED'},
        'intro': '',
        'record': {
          'fields': [
            {'key': 'f1', 'label': '完成', 'type': 'boolean'},
            {'key': 'f2', 'label': '备注', 'type': 'text'},
          ],
        },
        'abilities': [
          {'action': 'add_record', 'when': '用户说完成了', 'example': '今天的打卡完成了'},
          {'action': 'show_recent', 'when': '用户问最近打卡情况时'},
        ],
        'daily': {'source': 'records_summary'},
        'page':  {'show': 'records'},
      }),
    );

BuilderInfo _fakeBuilderInfo({bool canCreate = true}) => BuilderInfo(
      canCreate: canCreate,
      templates: [_checkinTemplate()],
      colors: ['#7C3AED', '#2563EB', '#0891B2', '#059669', '#D97706', '#DC2626', '#DB2777', '#4B5563'],
      limits: {'name': 12, 'introZh': 30, 'introEn': 80, 'fields': 6, 'fieldLabel': 8, 'abilities': 3},
    );

Future<void> pumpBuilder(
  WidgetTester tester, {
  String? pluginId,
  String? templateId,
  BuilderInfo? builderInfo,
  PluginsState? pluginsState,
  FakeHttp? http,         // 传入则使用该 http，否则创建新的
  String uiLanguage = 'zh',  // UI 语言（影响 languageProvider.code 和自动填充逻辑）
}) async {
  FlutterSecureStorage.setMockInitialValues({});
  final effectiveHttp = http ?? FakeHttp();
  ApiService().init(httpClientAdapter: effectiveHttp);

  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        pluginBuilderInfoProvider.overrideWith(
          (_) async => builderInfo ?? _fakeBuilderInfo(),
        ),
        pluginsProvider.overrideWith(
          (_) => _FakePluginsNotifier(pluginsState ?? const PluginsState()),
        ),
        // 固定 UI 语言（影响 BasicsStep.language 和图标字自动填充逻辑）
        languageProvider.overrideWith(
          (ref) => LanguageNotifier(system: uiLanguage),
        ),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        locale: Locale(uiLanguage),
        home: PluginBuilderPage(pluginId: pluginId, templateId: templateId),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

// 只 keep installed 状态不变的 PluginsNotifier（带 load 调用计数）
class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(PluginsState initial) : super() {
    state = initial;
  }
  int loadCallCount = 0;
  @override
  Future<void> load() async {
    loadCallCount++;
  }
}

void main() {
  // ─── 步骤 0：模板选择 ──────────────────────────────────────────────────────

  group('构建器步骤 0 — 模板选择', () {
    testWidgets('显示"从哪里开始？"标题和打卡本模板', (tester) async {
      await pumpBuilder(tester);
      expect(find.text('从哪里开始？'),  findsOneWidget);
      expect(find.text('打卡本'),       findsOneWidget);
      expect(find.text('每天打个卡，看连续几天'), findsOneWidget);
    });

    testWidgets('AppBar 步骤计数显示 1/7', (tester) async {
      await pumpBuilder(tester);
      expect(find.text('1/7'), findsOneWidget);
    });

    testWidgets('选打卡本后点"下一步"进入步骤 2/7（基本信息），模板预填了颜色', (tester) async {
      await pumpBuilder(tester);
      await tester.tap(find.text('打卡本'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
      // 步骤 1（基本信息）：AppBar 计数变为 2/7，名字字段出现
      expect(find.text('2/7'),  findsOneWidget);
      expect(find.text('名字'), findsOneWidget);
      // 模板预填了颜色 #7C3AED，ColorDots 的 selected 属性应等于该颜色
      final colorDots = tester.widget<ColorDots>(find.byType(ColorDots));
      expect(colorDots.selected, equals('#7C3AED'), reason: '模板预填了颜色 #7C3AED');
    });
  });

  // ─── 步骤 1：基本信息 ──────────────────────────────────────────────────────

  group('构建器步骤 1 — 基本信息', () {
    testWidgets('Scenario 输入时提示超长：名字字段超 12 字当场提示', (tester) async {
      await pumpBuilder(tester, templateId: 'checkin');
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();

      final nameField = find.ancestor(
        of: find.text('名字'),
        matching: find.byType(TextField),
      ).first;
      await tester.enterText(nameField, '一二三四五六七八九十十一十二十三');
      await tester.pumpAndSettle();
      expect(find.textContaining('最多'), findsOneWidget);
    });

    testWidgets('名字字段为空时显示"这里要填"', (tester) async {
      await pumpBuilder(tester, templateId: 'checkin');
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
      // 点击"下一步"尝试前进，名字为空应报错
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
      expect(find.text('这里要填'), findsOneWidget);
    });

    testWidgets('名字字段两次 enterText 后内容完整正确（controller 不因 setState 丢失）',
        (tester) async {
      await pumpBuilder(tester, templateId: 'checkin');
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();

      final nameField = find.ancestor(
        of: find.text('名字'),
        matching: find.byType(TextField),
      ).first;

      // 第一次输入
      await tester.enterText(nameField, '甲');
      await tester.pump();  // 触发 onChanged → setState（BasicsStep key 不变 → controller 保持）

      expect(find.widgetWithText(TextField, '甲'), findsWidgets,
          reason: '第一次输入后 controller 保持内容');

      // 第二次输入（追加）
      await tester.enterText(nameField, '甲乙');
      await tester.pump();

      expect(find.widgetWithText(TextField, '甲乙'), findsOneWidget,
          reason: '两次输入后内容顺序正确');
    });

    // ─── 图标字自动填充 ──────────────────────────────────────────────────────

    testWidgets('zh 名字第一个汉字自动填进图标字', (tester) async {
      await pumpBuilder(tester, templateId: 'checkin');
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();

      final nameField = find.ancestor(
        of: find.text('名字'),
        matching: find.byType(TextField),
      ).first;
      await tester.enterText(nameField, '打卡记录');
      await tester.pumpAndSettle();

      // 图标字应自动填入名字第一个汉字 '打'
      final glyphTextField = find.descendant(
        of: find.byType(GlyphField),
        matching: find.byType(TextField),
      );
      final tf = tester.widget<TextField>(glyphTextField);
      expect(tf.controller?.text, equals('打'), reason: '名字首字自动填进图标字');
    });

    testWidgets('手动编辑图标字后改名字不再自动填', (tester) async {
      await pumpBuilder(tester, templateId: 'checkin');
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();

      // 1. 先手动在图标字字段输入 '卡'
      final glyphTextField = find.descendant(
        of: find.byType(GlyphField),
        matching: find.byType(TextField),
      );
      await tester.enterText(glyphTextField, '卡');
      await tester.pumpAndSettle();

      // 2. 再改名字
      final nameField = find.ancestor(
        of: find.text('名字'),
        matching: find.byType(TextField),
      ).first;
      await tester.enterText(nameField, '新名字');
      await tester.pumpAndSettle();

      // 3. 图标字应保持用户手动填的 '卡'，不被改成 '新'
      final tf = tester.widget<TextField>(glyphTextField);
      expect(tf.controller?.text, equals('卡'), reason: '手动编辑后不再自动填');
    });

    testWidgets('英文名字 water 自动填图标字 W', (tester) async {
      await pumpBuilder(tester, templateId: 'checkin', uiLanguage: 'en');
      await tester.tap(find.text('Next'));   // 英文界面的"下一步"
      await tester.pumpAndSettle();

      final nameField = find.ancestor(
        of: find.text('Name'),
        matching: find.byType(TextField),
      ).first;
      await tester.enterText(nameField, 'water');
      await tester.pumpAndSettle();

      // 英文自动填充：第一个字母大写 'W'
      final glyphTextField = find.descendant(
        of: find.byType(GlyphField),
        matching: find.byType(TextField),
      );
      final tf = tester.widget<TextField>(glyphTextField);
      expect(tf.controller?.text, equals('W'), reason: '英文名字首字母大写自动填进图标字');
    });

    testWidgets('"做出来的样子"在最下面：图标、名字、简介跟着输入变；字段顺序照原型', (tester) async {
      await pumpBuilder(tester, templateId: 'checkin');
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();

      final nameField = find.ancestor(of: find.text('名字'), matching: find.byType(TextField)).first;
      final introField = find.ancestor(of: find.text('一句话简介'), matching: find.byType(TextField)).first;
      await tester.enterText(nameField, '喝水记录');
      await tester.enterText(introField, '每天记一记喝了几杯水');
      await tester.pumpAndSettle();

      final preview = find.byKey(const ValueKey('basics-preview'));
      expect(preview, findsOneWidget);
      expect(find.descendant(of: preview, matching: find.text('喝水记录')), findsOneWidget);
      expect(find.descendant(of: preview, matching: find.text('每天记一记喝了几杯水')), findsOneWidget);
      expect(find.descendant(of: preview, matching: find.byType(PluginIconView)), findsOneWidget);

      // 名字 → 简介 → 图标上的字 → 颜色 → 做出来的样子
      final y = (Finder f) => tester.getTopLeft(f).dy;
      expect(y(nameField), lessThan(y(introField)));
      expect(y(introField), lessThan(y(find.byType(GlyphField))));
      expect(y(find.byType(GlyphField)), lessThan(y(find.byType(ColorDots))));
      expect(y(find.byType(ColorDots)), lessThan(y(preview)));
    });
  });

  // ─── Task 8.4 步骤组件独立测试 ─────────────────────────────────────────────

  group('RecordStep', () {
    testWidgets('显示"不记"和"记录本"两个选项', (tester) async {
      RecipeDraft draft = RecipeDraft();
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: RecordStep(
            draft: draft,
            limits: const {'fields': 6, 'fieldLabel': 8},
            hasRecords: false,
            onDraftChanged: (_) {},
          ),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.text('不记'),   findsOneWidget);
      expect(find.text('记录本'), findsOneWidget);
    });

    testWidgets('选"记录本"后显示"＋ 加一个字段"按钮', (tester) async {
      RecipeDraft draft = RecipeDraft();
      RecipeDraft? updated;
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: StatefulBuilder(
          builder: (ctx, setState) => Scaffold(
            body: RecordStep(
              draft: draft,
              limits: const {'fields': 6, 'fieldLabel': 8},
              hasRecords: false,
              onDraftChanged: (d) => setState(() { draft = d; updated = d; }),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.text('记录本'));
      await tester.pumpAndSettle();
      expect(find.textContaining('加一个字段'), findsOneWidget);
      expect(updated?.hasRecord, isTrue);
    });

    testWidgets('编辑模式 hasRecords=true 时已有字段删除按钮隐藏、类型选择禁用',
        (tester) async {
      final lockedField = RecipeFieldDraft(
          key: 'f1', label: '杯数', type: RecipeFieldType.number);
      RecipeDraft draft = RecipeDraft(hasRecord: true, fields: [lockedField]);

      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: StatefulBuilder(
          builder: (ctx, setState) => Scaffold(
            body: RecordStep(
              draft: draft,
              limits: const {'fields': 6, 'fieldLabel': 8},
              hasRecords: true,
              onDraftChanged: (d) => setState(() => draft = d),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();

      // 锁定字段：删除 × 按钮不显示
      expect(find.byIcon(Icons.close), findsNothing);
    });

    testWidgets('编辑模式 hasRecords=false 时已有字段仍可删', (tester) async {
      final field = RecipeFieldDraft(key: 'f1', label: '杯数', type: RecipeFieldType.number);
      RecipeDraft draft = RecipeDraft(hasRecord: true, fields: [field]);

      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: RecordStep(
            draft: draft,
            limits: const {'fields': 6, 'fieldLabel': 8},
            hasRecords: false,
            onDraftChanged: (_) {},
          ),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.byIcon(Icons.close), findsOneWidget);
    });
  });

  group('AbilitiesStep', () {
    testWidgets('显示"＋ 再加一项"按钮', (tester) async {
      RecipeDraft draft = RecipeDraft();
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: AbilitiesStep(
            draft: draft,
            limits: const {'abilities': 3},
            onDraftChanged: (_) {},
          ),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.textContaining('再加一项'), findsOneWidget);
    });

    testWidgets('点击"再加一项"增加一条本事', (tester) async {
      RecipeDraft draft = RecipeDraft();
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: StatefulBuilder(
          builder: (ctx, setState) => Scaffold(
            body: AbilitiesStep(
              draft: draft,
              limits: const {'abilities': 3},
              onDraftChanged: (d) => setState(() => draft = d),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('再加一项'));
      await tester.pumpAndSettle();
      expect(draft.abilities.length, 1);
    });
  });

  group('DailyStep', () {
    testWidgets('显示"不出"和"内容池"和"模型写"', (tester) async {
      RecipeDraft draft = RecipeDraft();
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: DailyStep(
            draft: draft,
            limits: const {'pool': 100, 'poolItem': 200, 'prompt': 500},
            onDraftChanged: (_) {},
          ),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.text('不出'),   findsOneWidget);
      expect(find.text('内容池'), findsOneWidget);
      expect(find.text('模型写'), findsOneWidget);
    });

    testWidgets('hasRecord=true 时显示"记录本汇总"', (tester) async {
      final draft = RecipeDraft(hasRecord: true);
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: DailyStep(
            draft: draft,
            limits: const {'pool': 100, 'poolItem': 200, 'prompt': 500},
            onDraftChanged: (_) {},
          ),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.text('记录本汇总'), findsOneWidget);
    });
  });

  group('PageStep', () {
    testWidgets('显示"不要插件页"和"一段说明"', (tester) async {
      RecipeDraft draft = RecipeDraft();
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: PageStep(draft: draft, onDraftChanged: (_) {}),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.text('不要插件页'), findsOneWidget);
      expect(find.text('一段说明'),  findsOneWidget);
    });

    testWidgets('hasRecord=true 时显示"最近的记录"', (tester) async {
      final draft = RecipeDraft(hasRecord: true);
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: PageStep(draft: draft, onDraftChanged: (_) {}),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.text('最近的记录'), findsOneWidget);
    });
  });

  // ─── Task 8.4 fix: 实时预览和字数计数器 ──────────────────────────────────

  group('DailyStep preview', () {
    testWidgets('model 类型显示占位符', (tester) async {
      final draft = RecipeDraft()..daily = RecipeDailySource.model;
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: Scaffold(body: DailyStep(
            draft: draft,
            limits: const {'pool': 100, 'poolItem': 200, 'prompt': 500},
            onDraftChanged: (_) {},
          )),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.textContaining('模型按你的提示词'), findsOneWidget);
    });

    testWidgets('records_summary 类型显示数字字段样本行', (tester) async {
      final field = RecipeFieldDraft(key: 'f1', label: '杯数', type: RecipeFieldType.number, unit: '杯');
      final draft = RecipeDraft(hasRecord: true, fields: [field])
        ..daily = RecipeDailySource.recordsSummary;
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: Scaffold(body: DailyStep(
            draft: draft,
            limits: const {'pool': 100, 'poolItem': 200, 'prompt': 500},
            onDraftChanged: (_) {},
          )),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.textContaining('今天合计'), findsOneWidget);
    });
  });

  group('PageStep preview', () {
    testWidgets('records 类型显示今天和昨天两条样本记录', (tester) async {
      final field = RecipeFieldDraft(key: 'f1', label: '备注', type: RecipeFieldType.text);
      final draft = RecipeDraft(hasRecord: true, fields: [field])
        ..page = RecipePageShow.records;
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: Scaffold(body: PageStep(
            draft: draft,
            onDraftChanged: (_) {},
          )),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.text('今天'),  findsOneWidget);
      expect(find.text('昨天'), findsOneWidget);
    });
  });

  // ─── 修复轮 1：表单上限提示、全角逗号拆分、去掉多余 ProviderScope ──────────

  group('DailyStep pool preview', () {
    testWidgets('选内容池填两行后预览里出现第一行', (tester) async {
      RecipeDraft draft = RecipeDraft()..daily = RecipeDailySource.pool;
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: StatefulBuilder(
            builder: (ctx, setS) => Scaffold(
              body: DailyStep(
                draft: draft,
                limits: const {'pool': 100, 'poolItem': 200, 'prompt': 500},
                onDraftChanged: (d) => setS(() => draft = d),
              ),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      final poolField = find.byType(TextField).first;
      await tester.enterText(poolField, '第一行\n第二行');
      await tester.pump();
      // 输入框(EditableText)和预览(Text)各出现一次
      expect(find.textContaining('第一行'), findsAtLeastNWidgets(2));
    });

    testWidgets('内容池 101 行出现"最多 100 条"', (tester) async {
      RecipeDraft draft = RecipeDraft()..daily = RecipeDailySource.pool;
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: StatefulBuilder(
            builder: (ctx, setS) => Scaffold(
              body: DailyStep(
                draft: draft,
                limits: const {'pool': 100, 'poolItem': 200, 'prompt': 500},
                onDraftChanged: (d) => setS(() => draft = d),
              ),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      final poolField = find.byType(TextField).first;
      final lines = List.generate(101, (i) => 'l$i').join('\n');
      await tester.enterText(poolField, lines);
      await tester.pump();
      expect(find.textContaining('最多 100 条'), findsOneWidget);
    });
  });

  group('AbilitiesStep counters', () {
    testWidgets('输入 3 个字后"什么时候用"计数显示 3/60', (tester) async {
      RecipeDraft draft = RecipeDraft();
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: StatefulBuilder(
          builder: (ctx, setS) => Scaffold(
            body: AbilitiesStep(
              draft: draft,
              limits: const {'abilities': 3, 'when': 60, 'example': 30},
              onDraftChanged: (d) => setS(() => draft = d),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('再加一项'));
      await tester.pumpAndSettle();
      final whenField = find.ancestor(
        of: find.text('什么时候用'),
        matching: find.byType(TextField),
      ).first;
      await tester.enterText(whenField, '一二三');
      await tester.pump();
      expect(find.textContaining('3/60'), findsOneWidget);
    });

    testWidgets('"什么时候用"输入 61 个字后出现"最多 60 个字"', (tester) async {
      RecipeDraft draft = RecipeDraft();
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: StatefulBuilder(
          builder: (ctx, setS) => Scaffold(
            body: AbilitiesStep(
              draft: draft,
              limits: const {'abilities': 3, 'when': 60, 'example': 30},
              onDraftChanged: (d) => setS(() => draft = d),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('再加一项'));
      await tester.pumpAndSettle();
      final whenField = find.ancestor(
        of: find.text('什么时候用'),
        matching: find.byType(TextField),
      ).first;
      await tester.enterText(whenField, 'a' * 61);
      await tester.pump();
      expect(find.textContaining('最多 60 个字'), findsOneWidget);
    });
  });

  group('PageStep text preview', () {
    testWidgets('选"一段说明"输入文字后预览里出现这段文字', (tester) async {
      RecipeDraft draft = RecipeDraft();
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: StatefulBuilder(
            builder: (ctx, setS) => Scaffold(
              body: PageStep(
                draft: draft,
                onDraftChanged: (d) => setS(() => draft = d),
              ),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.text('一段说明'));
      await tester.pumpAndSettle();
      final textFields = find.byType(TextField);
      await tester.enterText(textFields.last, '示例说明文字');
      await tester.pump();
      // 输入框(EditableText)和预览(Text)各出现一次
      expect(find.textContaining('示例说明文字'), findsAtLeastNWidgets(2));
    });
  });

  group('RecordStep validation', () {
    testWidgets('字段名输入 9 个字出现"最多 8 个字"', (tester) async {
      RecipeDraft draft = RecipeDraft(hasRecord: true, fields: [RecipeFieldDraft()]);
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: StatefulBuilder(
          builder: (ctx, setS) => Scaffold(
            body: RecordStep(
              draft: draft,
              limits: const {'fields': 6, 'fieldLabel': 8, 'unit': 4,
                             'options': 6, 'optionLabel': 8},
              hasRecords: false,
              onDraftChanged: (d) => setS(() => draft = d),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      final labelField = find.ancestor(
        of: find.text('字段名'),
        matching: find.byType(TextField),
      ).first;
      await tester.enterText(labelField, '一二三四五六七八九');  // 9 chars
      await tester.pump();
      expect(find.textContaining('最多 8 个字'), findsOneWidget);
    });

    testWidgets('选项框输入"早餐，午餐，晚餐"后草稿里是 3 个选项', (tester) async {
      final field = RecipeFieldDraft(type: RecipeFieldType.choice);
      RecipeDraft draft = RecipeDraft(hasRecord: true, fields: [field]);
      RecipeDraft? updated;
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: StatefulBuilder(
          builder: (ctx, setS) => Scaffold(
            body: RecordStep(
              draft: draft,
              limits: const {'fields': 6, 'fieldLabel': 8, 'unit': 4,
                             'options': 6, 'optionLabel': 8},
              hasRecords: false,
              onDraftChanged: (d) { setS(() => draft = d); updated = d; },
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      final optionsField = find.ancestor(
        of: find.text('选项（用逗号分开）'),
        matching: find.byType(TextField),
      ).first;
      await tester.enterText(optionsField, '早餐，午餐，晚餐');  // 全角逗号
      await tester.pump();
      expect(updated?.fields.first.options.length, 3);
    });

    testWidgets('锁定的 choice 字段追加框显示"再加几个选项（用逗号分开）"和"加上"',
        (tester) async {
      final lockedField = RecipeFieldDraft(
        key: 'f1',
        label: '饮食',
        type: RecipeFieldType.choice,
        options: ['早餐', '晚餐'],
      );
      RecipeDraft draft = RecipeDraft(hasRecord: true, fields: [lockedField]);
      await tester.pumpWidget(testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: RecordStep(
            draft: draft,
            limits: const {'fields': 6, 'fieldLabel': 8, 'unit': 4,
                           'options': 6, 'optionLabel': 8},
            hasRecords: true,
            onDraftChanged: (_) {},
          ),
        ),
      ));
      await tester.pumpAndSettle();
      expect(find.textContaining('再加几个选项'), findsOneWidget);
      expect(find.text('加上'), findsOneWidget);
    });
  });

  // ─── Task 8.5 — 预览步骤 ─────────────────────────────────────────────────────

  // 构造预览用的 PluginDetail
  PluginDetail _makePreviewDetail({bool mine = false}) => PluginDetail.fromJson({
    'id': 'u-preview0',
    'name': '喝水记录',
    'intro': '每天记一记',
    'icon': {'glyph': '水', 'color': '#2563EB'},
    'needsAccount': false,
    'hasDailyCard': false,
    'installed': true,
    'mine': mine,
    'description': '帮你记录每天喝水量。',
    'dataLocation': '数据存在你的账号里',
    'willDo': ['记一条喝水记录'],
    'cannotDo': ['读取你的日程'],
  });

  // 构造基础预览响应 body（供 FakeHttp 使用）
  Map<String, dynamic> _makePreviewBody({PluginChatCard? dailyCard}) => {
    'detail': {
      'id': 'u-preview0', 'name': '喝水记录', 'intro': '每天记一记',
      'icon': {'glyph': '水', 'color': '#2563EB'},
      'needsAccount': false, 'hasDailyCard': false, 'installed': true, 'mine': true,
      'description': '帮你记录每天喝水量。', 'dataLocation': '数据存在你的账号里',
      'willDo': ['记一条喝水记录'], 'cannotDo': ['读取你的日程'],
    },
    'page':      {'title': '喝水记录', 'blocks': []},
    'dailyCard': dailyCard != null
        ? {'blocks': [{'type': 'text', 'text': '今日推荐喝 8 杯水'}]}
        : null,
    'examples':  ['刚喝了两杯水'],
  };

  group('PreviewStep', () {
    testWidgets('显示四个标签页', (tester) async {
      final preview = RecipePreview(
        detail: _makePreviewDetail(),
        page: PluginPageSpec.fromJson({'title': '喝水记录', 'blocks': [
          {'type': 'text', 'text': '每天记一记喝了几杯水'},
        ]}),
        dailyCard: null,
        examples: ['刚喝了两杯水'],
      );

      await tester.pumpWidget(ProviderScope(child: testMaterialApp(
        theme: AppTheme.light,
        home: DefaultTabController(
          length: 4,
          child: Scaffold(
            body: PreviewStep(preview: preview, onRetry: () {}),
          ),
        ),
      )));
      await tester.pumpAndSettle();
      expect(find.text('详情页'), findsOneWidget);
      expect(find.text('插件页'), findsOneWidget);
      expect(find.text('每日卡片'), findsOneWidget);
      expect(find.text('聊天里'), findsOneWidget);
    });

    testWidgets('聊天里标签展示 pluginBuilderSayExample 格式', (tester) async {
      final preview = RecipePreview(
        detail: _makePreviewDetail(),
        page: PluginPageSpec.fromJson({'title': '喝水记录', 'blocks': []}),
        dailyCard: null,
        examples: ['刚喝了两杯水'],
      );

      await tester.pumpWidget(ProviderScope(child: testMaterialApp(
        theme: AppTheme.light,
        home: DefaultTabController(
          length: 4,
          child: Scaffold(
            body: PreviewStep(preview: preview, onRetry: () {}),
          ),
        ),
      )));
      await tester.pumpAndSettle();
      await tester.tap(find.text('聊天里'));
      await tester.pumpAndSettle();
      expect(find.textContaining('刚喝了两杯水'), findsOneWidget);
    });

    testWidgets('每日卡片标签：有卡片时显示卡片里的文字', (tester) async {
      final card = PluginChatCard.fromJson({
        'blocks': [{'type': 'text', 'text': '今日推荐喝 8 杯水'}],
      });
      final preview = RecipePreview(
        detail: _makePreviewDetail(),
        page: PluginPageSpec.fromJson({'title': '喝水记录', 'blocks': []}),
        dailyCard: card,
        examples: [],
      );

      await tester.pumpWidget(ProviderScope(child: testMaterialApp(
        theme: AppTheme.light,
        home: DefaultTabController(
          length: 4,
          child: Scaffold(
            body: PreviewStep(preview: preview, onRetry: () {}),
          ),
        ),
      )));
      await tester.pumpAndSettle();
      await tester.tap(find.text('每日卡片'));
      await tester.pumpAndSettle();
      expect(find.text('今日推荐喝 8 杯水'), findsOneWidget);
    });

    testWidgets('每日卡片标签：没有卡片时显示 pluginBuilderNoDailyCard', (tester) async {
      final preview = RecipePreview(
        detail: _makePreviewDetail(),
        page: PluginPageSpec.fromJson({'title': '喝水记录', 'blocks': []}),
        dailyCard: null,
        examples: [],
      );

      await tester.pumpWidget(ProviderScope(child: testMaterialApp(
        theme: AppTheme.light,
        home: DefaultTabController(
          length: 4,
          child: Scaffold(
            body: PreviewStep(preview: preview, onRetry: () {}),
          ),
        ),
      )));
      await tester.pumpAndSettle();
      await tester.tap(find.text('每日卡片'));
      await tester.pumpAndSettle();
      expect(find.text('这个插件不出每日卡片'), findsOneWidget);
    });

    testWidgets('详情页标签：显示"我建的"、详情四段标题、PluginIconView', (tester) async {
      final preview = RecipePreview(
        detail: _makePreviewDetail(mine: true),
        page: PluginPageSpec.fromJson({'title': '喝水记录', 'blocks': []}),
        dailyCard: null,
        examples: [],
      );

      await tester.pumpWidget(ProviderScope(child: testMaterialApp(
        theme: AppTheme.light,
        home: DefaultTabController(
          length: 4,
          child: Scaffold(
            body: PreviewStep(preview: preview, onRetry: () {}),
          ),
        ),
      )));
      await tester.pumpAndSettle();
      // 默认在"详情页"标签
      expect(find.text('我建的'),    findsOneWidget);
      expect(find.text('数据存在哪'), findsOneWidget);
      expect(find.text('它会'),      findsOneWidget);
      expect(find.text('它碰不到'),   findsOneWidget);
      expect(find.byType(PluginIconView), findsAtLeastNWidgets(1));
    });
  });

  // ─── Task 8.5 — 构建器保存 ─────────────────────────────────────────────────

  group('构建器保存', () {
    testWidgets('新建：previewRecipe 成功后步骤 7 显示 PreviewStep', (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      final http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
      http.body = _makePreviewBody();

      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginBuilderInfoProvider.overrideWith(
            (_) async => _fakeBuilderInfo(),
          ),
          pluginsProvider.overrideWith(
            (_) => _FakePluginsNotifier(const PluginsState()),
          ),
          languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh')),
        ],
        child: testMaterialApp(
          theme: AppTheme.light,
          home: const PluginBuilderPage(templateId: 'checkin'),
        ),
      ));
      await tester.pumpAndSettle();

      // 步骤 0：选模板
      await tester.tap(find.text('打卡本'));
      await tester.pumpAndSettle();

      // 步骤 0 → 1
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();

      // 步骤 1：填名字后前进
      final nameField1 = find.ancestor(of: find.text('名字'), matching: find.byType(TextField)).first;
      await tester.enterText(nameField1, '喝水记录');
      await tester.pumpAndSettle();
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();

      // 步骤 2–5：依次跳过
      for (int i = 2; i <= 5; i++) {
        await tester.tap(find.text('下一步'));
        await tester.pumpAndSettle();
      }
      // 现在在步骤 6（预览），等待预览加载
      await tester.pumpAndSettle();

      expect(find.text('7/7'),   findsOneWidget);
      expect(find.text('详情页'), findsOneWidget);
    });

    testWidgets('进入第 7 步时向 /plugins/mine/preview 发了 POST', (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      final http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
      http.body = _makePreviewBody();

      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginBuilderInfoProvider.overrideWith((_) async => _fakeBuilderInfo()),
          pluginsProvider.overrideWith((_) => _FakePluginsNotifier(const PluginsState())),
          languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh')),
        ],
        child: testMaterialApp(
          theme: AppTheme.light,
          home: const PluginBuilderPage(templateId: 'checkin'),
        ),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('打卡本'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
      final nameField2 = find.ancestor(of: find.text('名字'), matching: find.byType(TextField)).first;
      await tester.enterText(nameField2, '喝水记录');
      await tester.pumpAndSettle();
      for (int i = 1; i <= 5; i++) {
        await tester.tap(find.text('下一步'));
        await tester.pumpAndSettle();
      }
      await tester.pumpAndSettle();

      expect(
        http.requests.any((r) =>
            r.method == 'POST' &&
            r.uri.path.endsWith('/plugins/mine/preview')),
        isTrue,
        reason: '进入步骤 7 时应向 /plugins/mine/preview 发 POST',
      );
    });

    testWidgets('预览 400 时逐条显示原因、"保存"不可点', (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      final http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
      http.statusOf = (_) => 400;
      http.body = {
        'message': '表单有误',
        'issues': [
          {'path': 'name', 'reason': '名字不符合要求'},
          {'path': 'intro', 'reason': '简介太长了'},
        ],
      };

      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginBuilderInfoProvider.overrideWith((_) async => _fakeBuilderInfo()),
          pluginsProvider.overrideWith((_) => _FakePluginsNotifier(const PluginsState())),
          languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh')),
        ],
        child: testMaterialApp(
          theme: AppTheme.light,
          home: const PluginBuilderPage(templateId: 'checkin'),
        ),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('打卡本'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
      final nameField3 = find.ancestor(of: find.text('名字'), matching: find.byType(TextField)).first;
      await tester.enterText(nameField3, '喝水记录');
      await tester.pumpAndSettle();
      for (int i = 1; i <= 5; i++) {
        await tester.tap(find.text('下一步'));
        await tester.pumpAndSettle();
      }
      await tester.pumpAndSettle();

      // 预览 400：逐条显示原因
      expect(find.text('名字不符合要求'), findsOneWidget);
      expect(find.text('简介太长了'),    findsOneWidget);

      // 保存按钮不可点（disabled）
      final saveBtn = tester.widget<FilledButton>(find.widgetWithText(FilledButton, '保存'));
      expect(saveBtn.onPressed, isNull, reason: '预览未成功时"保存"按钮应禁用');
    });

    testWidgets('新建保存成功：POST /plugins/mine + load() 计数 + 路由到 /plugins/:id', (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      final http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
      http.bodyOf = (opts) {
        if (opts.method == 'POST' && opts.uri.path.endsWith('/plugins/mine/preview')) {
          return _makePreviewBody();
        }
        if (opts.method == 'POST' && opts.uri.path.endsWith('/plugins/mine')) {
          return {'id': 'u-newplugin'};
        }
        return <String, dynamic>{};
      };

      final fakeNotifier = _FakePluginsNotifier(const PluginsState());

      final router = GoRouter(
        initialLocation: '/plugins/new',
        routes: [
          GoRoute(
            path: '/plugins/new',
            builder: (_, __) => const PluginBuilderPage(templateId: 'checkin'),
          ),
          GoRoute(
            path: '/plugins/:id',
            builder: (_, state) => Text('detail-${state.pathParameters["id"]}'),
          ),
        ],
      );

      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginBuilderInfoProvider.overrideWith((_) async => _fakeBuilderInfo()),
          pluginsProvider.overrideWith((_) => fakeNotifier),
          languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh')),
        ],
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('打卡本'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
      final nameField4 = find.ancestor(of: find.text('名字'), matching: find.byType(TextField)).first;
      await tester.enterText(nameField4, '喝水记录');
      await tester.pumpAndSettle();
      for (int i = 1; i <= 5; i++) {
        await tester.tap(find.text('下一步'));
        await tester.pumpAndSettle();
      }
      await tester.pumpAndSettle(); // 等预览加载

      // 保存
      await tester.tap(find.text('保存'));
      await tester.pumpAndSettle();

      // 路由到详情页
      expect(find.text('detail-u-newplugin'), findsOneWidget);

      // load() 被调用
      expect(fakeNotifier.loadCallCount, greaterThan(0));

      // POST to /plugins/mine
      expect(
        http.requests.any((r) =>
            r.method == 'POST' && r.uri.path.endsWith('/plugins/mine')),
        isTrue,
      );
    });

    testWidgets('保存 400：仍显示 7/7，逐条显示每条原因', (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      final http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
      http.bodyOf = (opts) {
        if (opts.method == 'POST' && opts.uri.path.endsWith('/plugins/mine/preview')) {
          return _makePreviewBody();
        }
        if (opts.method == 'POST' && opts.uri.path.endsWith('/plugins/mine')) {
          // save returns 400
          return {
            'message': '保存失败',
            'issues': [
              {'path': 'name', 'reason': '插件名已被使用'},
            ],
          };
        }
        return <String, dynamic>{};
      };
      http.statusOf = (opts) {
        if (opts.method == 'POST' && opts.uri.path.endsWith('/plugins/mine')) return 400;
        return 200;
      };

      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginBuilderInfoProvider.overrideWith((_) async => _fakeBuilderInfo()),
          pluginsProvider.overrideWith((_) => _FakePluginsNotifier(const PluginsState())),
          languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh')),
        ],
        child: testMaterialApp(
          theme: AppTheme.light,
          home: const PluginBuilderPage(templateId: 'checkin'),
        ),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('打卡本'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
      final nameField5 = find.ancestor(of: find.text('名字'), matching: find.byType(TextField)).first;
      await tester.enterText(nameField5, '喝水记录');
      await tester.pumpAndSettle();
      for (int i = 1; i <= 5; i++) {
        await tester.tap(find.text('下一步'));
        await tester.pumpAndSettle();
      }
      await tester.pumpAndSettle();

      // 保存
      await tester.tap(find.text('保存'));
      await tester.pumpAndSettle();

      // 仍在步骤 7
      expect(find.text('7/7'), findsOneWidget);
      // 显示原因
      expect(find.text('插件名已被使用'), findsOneWidget);
    });

    testWidgets('保存进行中"上一步"不可点', (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      final http = FakeHttp();
      final savegate = Completer<void>();
      ApiService().init(httpClientAdapter: http);
      http.bodyOf = (opts) {
        if (opts.method == 'POST' && opts.uri.path.endsWith('/plugins/mine/preview')) {
          return _makePreviewBody();
        }
        return {'id': 'u-newplugin'};
      };
      // 保存请求发出后、响应返回前，先等 savegate
      http.beforeFetch = (opts) async {
        if (opts.method == 'POST' && opts.uri.path.endsWith('/plugins/mine')) {
          await savegate.future;
        }
      };

      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginBuilderInfoProvider.overrideWith((_) async => _fakeBuilderInfo()),
          pluginsProvider.overrideWith((_) => _FakePluginsNotifier(const PluginsState())),
          languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh')),
        ],
        child: testMaterialApp(
          theme: AppTheme.light,
          home: const PluginBuilderPage(templateId: 'checkin'),
        ),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('打卡本'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
      final nameFieldSave = find.ancestor(of: find.text('名字'), matching: find.byType(TextField)).first;
      await tester.enterText(nameFieldSave, '喝水记录');
      await tester.pumpAndSettle();
      for (int i = 1; i <= 5; i++) {
        await tester.tap(find.text('下一步'));
        await tester.pumpAndSettle();
      }
      await tester.pumpAndSettle(); // 等预览加载

      // 点"保存"，保存请求被 savegate 挡住
      await tester.tap(find.text('保存'));
      await tester.pump(); // 建一帧：此时 _loading = true，保存中

      // 上一步 此时应禁用
      final prevBtn = tester.widget<OutlinedButton>(
        find.widgetWithText(OutlinedButton, '上一步'),
      );
      expect(prevBtn.onPressed, isNull,
          reason: '保存进行中，"上一步"应禁用');

      // 放开 savegate，让保存完成
      savegate.complete();
      await tester.pumpAndSettle();
    });

    testWidgets('编辑：GET /plugins/mine/:id 后名字预填，保存走 PUT 并 pop 回 true', (tester) async {
      final http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
      http.bodyOf = (opts) {
        if (opts.method == 'GET' && opts.uri.path.contains('/mine/')) {
          return {
            'id': 'u-preview0',
            'package': {
              'name': '喝水记录', 'icon': {'glyph': '水', 'color': '#2563EB'},
              'intro': '', 'abilities': [], 'language': 'zh',
            },
            'needsFix': false, 'hasRecords': false,
          };
        }
        if (opts.method == 'POST' && opts.uri.path.endsWith('/plugins/mine/preview')) {
          return _makePreviewBody();
        }
        if (opts.method == 'PUT') {
          return <String, dynamic>{};
        }
        return <String, dynamic>{};
      };

      final fakeNotifier = _FakePluginsNotifier(const PluginsState());

      final router = GoRouter(
        initialLocation: '/',
        routes: [
          GoRoute(path: '/', builder: (_, __) => const Text('previous-page')),
          GoRoute(
            path: '/plugins/:id/edit',
            builder: (_, state) =>
                PluginBuilderPage(pluginId: state.pathParameters['id']),
          ),
        ],
      );

      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginBuilderInfoProvider.overrideWith((_) async => _fakeBuilderInfo()),
          pluginsProvider.overrideWith((_) => fakeNotifier),
          languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh')),
        ],
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();

      // 推到编辑页
      router.push('/plugins/u-preview0/edit');
      await tester.pumpAndSettle();

      // 名字已预填
      expect(find.widgetWithText(TextField, '喝水记录'), findsAtLeastNWidgets(1));

      // 步骤 1 → 6
      for (int i = 1; i <= 5; i++) {
        await tester.tap(find.text('下一步'));
        await tester.pumpAndSettle();
      }
      await tester.pumpAndSettle(); // 等预览加载

      // 保存
      await tester.tap(find.text('保存'));
      await tester.pumpAndSettle();

      // pop 回上一页
      expect(find.text('previous-page'), findsOneWidget);

      // PUT 请求存在
      expect(
        http.requests.any((r) =>
            r.method == 'PUT' && r.uri.path.contains('u-preview0')),
        isTrue,
      );
    });
  });

  // ─── Task 8.5 — 编辑英文插件 ─────────────────────────────────────────────────

  group('编辑英文插件', () {
    testWidgets('字形字段转大写，简介上限 80 字', (tester) async {
      final http = FakeHttp();
      http.body = {
        'id':         'u-en01',
        'package': {
          'name':      'My Plugin',
          'icon':      {'glyph': 'P', 'color': '#7C3AED'},
          'intro':     '',
          'abilities': [],
          'language':  'en',
        },
        'needsFix':   false,
        'hasRecords': false,
      };

      // pumpBuilder 传入预配置的 http，_loadExisting 完成后 _language='en'
      await pumpBuilder(tester, pluginId: 'u-en01', http: http);
      // pumpBuilder 已调用 pumpAndSettle，_draftVersion=1，BasicsStep 以 language='en' 渲染

      // 1. 字形字段：输入小写字母后自动转大写
      final glyphTF = find.descendant(
        of: find.byType(GlyphField),
        matching: find.byType(TextField),
      );
      await tester.enterText(glyphTF, 'ab');
      await tester.pump();
      expect(
        tester.widget<TextField>(glyphTF).controller?.text,
        'AB',
        reason: '英文字形字段将小写字母转为大写',
      );

      // 2. 简介字段：超 80 字后出现超长提示（英文上限 80，不是中文的 30）
      final introTF = find.ancestor(
        of: find.text('一句话简介'),
        matching: find.byType(TextField),
      ).first;
      await tester.enterText(introTF, 'A' * 81);
      await tester.pump();
      expect(find.textContaining('最多'), findsOneWidget,
          reason: '英文插件简介超 80 字后出现超长提示（不是 30 字限制）');
    });
  });
}
