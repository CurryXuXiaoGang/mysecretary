import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/pages/plugins/plugin_builder_page.dart';
import 'package:mysecretary/pages/plugins/widgets/builder/glyph_field.dart';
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
  FakeHttp? http,  // 传入则使用该 http，否则创建新的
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
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: PluginBuilderPage(pluginId: pluginId, templateId: templateId),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

// 只 keep installed 状态不变的 PluginsNotifier
class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(PluginsState initial) : super() {
    state = initial;
  }
  @override
  Future<void> load() async {}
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

    testWidgets('选打卡本后点"下一步"进入步骤 2/7（基本信息）', (tester) async {
      await pumpBuilder(tester);
      await tester.tap(find.text('打卡本'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('下一步'));
      await tester.pumpAndSettle();
      // 步骤 1（基本信息）：AppBar 计数变为 2/7，名字字段出现
      expect(find.text('2/7'),  findsOneWidget);
      expect(find.text('名字'), findsOneWidget);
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
  });
}
