import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/plugin.dart';
import 'package:mysecretary/pages/plugins/plugin_detail_page.dart';
import 'package:mysecretary/pages/plugins/plugin_list_page.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/task_reminder_scheduler.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/providers/plugin_builder_provider.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

// ——— 测试用的假 PluginsNotifier ———

class _FakePluginsNotifier extends PluginsNotifier {
  _FakePluginsNotifier(this._plugins) : super();

  final List<PluginSummary> _plugins;
  bool installCalled = false;
  String? installedId;
  Object? installError;
  PluginsState get now => state;
  void emit(PluginsState next) => state = next;

  @override
  Future<void> load() async {
    // 覆盖基类的自动加载：直接设置测试数据
    state = PluginsState(plugins: _plugins);
  }

  @override
  Future<void> install(String id) async {
    if (installError != null) throw installError!;
    installCalled = true;
    installedId = id;
    state = PluginsState(
      plugins: state.plugins
          .map((p) => p.id == id ? p.copyWith(installed: true) : p)
          .toList(),
    );
  }

  @override
  Future<void> uninstall(String id) async {
    state = PluginsState(
      plugins: state.plugins
          .map((p) => p.id == id ? p.copyWith(installed: false) : p)
          .toList(),
    );
  }
}

// ——— 测试夹具 ———

final _testIcon = PluginIcon.fromJson({'glyph': '📰', 'color': '#F59E0B'});

PluginSummary makePluginSummary({
  String id = 'ai-news',
  String name = '每日AI新闻',
  String intro = '每天精选 AI 资讯',
  bool needsAccount = false,
  bool installed = false,
  String kind = 'plugin',
  bool mine = false,
  bool needsFix = false,
  bool hasPlan = false,
}) =>
    PluginSummary(
      id: id,
      name: name,
      intro: intro,
      icon: _testIcon,
      needsAccount: needsAccount,
      hasDailyCard: true,
      installed: installed,
      kind: kind,
      mine: mine,
      needsFix: needsFix,
      hasPlan: hasPlan,
    );

Map<String, dynamic> makeDetailJson({
  bool installed = false,
  String kind = 'plugin',
  bool mine = false,
  bool needsFix = false,
  bool hasPlan = false,
  String? planStart,
}) =>
    {
      'id': 'ai-news',
      'name': '每日AI新闻',
      'intro': '每天精选 AI 资讯',
      'icon': {'glyph': '📰', 'color': '#F59E0B'},
      'needsAccount': false,
      'hasDailyCard': true,
      'installed': installed,
      'kind': kind,
      'mine': mine,
      'needsFix': needsFix,
      'hasPlan': hasPlan,
      'planStart': planStart,
      'description': '每天用 AI 为你精选最新的人工智能资讯。',
      'dataLocation': '摘要存在你的账号里，原文在各新闻网站上。',
      'willDo': ['查看今日 AI 新闻'],
      'cannotDo': ['访问你的任务', '读取聊天记录'],
    };

void main() {
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  Future<void> pumpList(
    WidgetTester tester,
    List<PluginSummary> plugins, {
    Locale locale = testZh,
    bool canCreate = false,
  }) async {
    final fake = _FakePluginsNotifier(plugins);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          pluginsProvider.overrideWith((_) => fake),
          pluginBuilderInfoProvider.overrideWith(
            (_) async => BuilderInfo(
              canCreate: canCreate,
              colors: [],
              limits: {},
            ),
          ),
        ],
        child: testMaterialApp(
          theme: AppTheme.light,
          home: const PluginListPage(),
          locale: locale,
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> pumpDetail(
    WidgetTester tester,
    List<PluginSummary> plugins, {
    Map<String, dynamic>? detailJson,
    _FakePluginsNotifier? fakeNotifier,
    Locale locale = testZh,
    bool canCreate = false,
    TaskReminderScheduler? scheduler,
    ThemeData? theme,
  }) async {
    http.body = detailJson ?? makeDetailJson();
    final fake = fakeNotifier ?? _FakePluginsNotifier(plugins);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          pluginsProvider.overrideWith((_) => fake),
          if (scheduler != null) taskReminderSchedulerProvider.overrideWithValue(scheduler),
          pluginBuilderInfoProvider.overrideWith(
            (_) async => BuilderInfo(
              canCreate: canCreate,
              colors: [],
              limits: {},
            ),
          ),
        ],
        child: testMaterialApp(
          theme: theme ?? AppTheme.light,
          home: const PluginDetailPage(pluginId: 'ai-news'),
          locale: locale,
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  // ——— PluginListPage ———

  group('PluginListPage', () {
    testWidgets('英文界面：列表页的固定文字是英文', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpList(tester, [makePluginSummary(installed: false), makePluginSummary(id: 'other', installed: true)], locale: testEn);
      expect(find.text('All plugins'), findsOneWidget);
      expect(find.text('Install'), findsOneWidget);
      expect(find.text('Installed'), findsOneWidget);
      expectNoCjk(tester, allow: {'每日AI新闻', '每天精选 AI 资讯'});
    });

    testWidgets('已经有列表时悄悄重取（比如从后台切回来）：不闪成转圈，没取到也还是原来的', (tester) async {
      await pumpList(tester, [makePluginSummary()]);
      final fake = ProviderScope.containerOf(tester.element(find.byType(PluginListPage))).read(pluginsProvider.notifier) as _FakePluginsNotifier;
      fake.emit(fake.now.copyWith(loading: true));
      await tester.pump();
      expect([find.text('每日AI新闻').evaluate().length, find.byType(CircularProgressIndicator).evaluate().length], [1, 0]);
      fake.emit(fake.now.copyWith(loading: false, error: '网络连接失败，请检查网络后重试'));
      await tester.pump();
      expect([find.text('每日AI新闻').evaluate().length, find.text('网络连接失败，请检查网络后重试').evaluate().length], [1, 0]);
    });

    testWidgets('显示插件名和简介', (tester) async {
      await pumpList(tester, [makePluginSummary()]);
      expect(find.text('每日AI新闻'), findsOneWidget);
      expect(find.text('每天精选 AI 资讯'), findsOneWidget);
    });

    testWidgets('已安装插件显示已安装图标和"已安装"文字', (tester) async {
      await pumpList(tester, [makePluginSummary(installed: true)]);
      // 通过颜色语义找到安装标记图标
      expect(find.byIcon(Icons.check_circle_outline), findsOneWidget);
      expect(find.text('已安装'), findsOneWidget);
    });

    testWidgets('未安装插件显示"安装"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(installed: false)]);
      expect(find.text('安装'), findsOneWidget);
    });

    testWidgets('needsAccount=true 时显示"需要连接账号"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(needsAccount: true)]);
      expect(find.text('需要连接账号'), findsOneWidget);
    });

    testWidgets('点击插件条目导航到详情页', (tester) async {
      final fake = _FakePluginsNotifier([makePluginSummary()]);
      http.body = makeDetailJson();
      final router = GoRouter(routes: [
        GoRoute(path: '/', builder: (_, __) => const PluginListPage()),
        GoRoute(
          path: '/plugins/:id',
          builder: (_, state) => Text('detail-${state.pathParameters['id']}'),
        ),
      ]);
      await tester.pumpWidget(ProviderScope(
        overrides: [pluginsProvider.overrideWith((_) => fake)],
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('每日AI新闻'));
      await tester.pumpAndSettle();

      expect(find.text('detail-ai-news'), findsOneWidget);
    });
  });

  // ——— PluginDetailPage ———

  group('PluginDetailPage', () {
    testWidgets('英文界面：详情页三块标题和按钮是英文', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpDetail(tester, [makePluginSummary(installed: false)], locale: testEn);
      expect(find.text('Where your data is stored'), findsOneWidget);
      expect(find.text('What it does'), findsOneWidget);
      expect(find.text("What it can't access"), findsOneWidget);
      expect(find.text('Install'), findsOneWidget);
    });

    testWidgets('显示插件说明和三块文案标题', (tester) async {
      await pumpDetail(tester, [makePluginSummary()]);

      expect(find.text('每天用 AI 为你精选最新的人工智能资讯。'), findsOneWidget);
      expect(find.text('数据存在哪'), findsOneWidget);
      expect(find.text('它会'), findsOneWidget);
      expect(find.text('它碰不到'), findsOneWidget);
      expect(find.text('摘要存在你的账号里，原文在各新闻网站上。'), findsOneWidget);
    });

    testWidgets('未安装时显示"安装"按钮，不显示"打开"和"卸载"', (tester) async {
      await pumpDetail(tester, [makePluginSummary(installed: false)]);

      expect(find.text('安装'), findsOneWidget);
      expect(find.text('打开'), findsNothing);
      expect(find.text('卸载'), findsNothing);
    });

    testWidgets('安装成功后按钮变为"打开"和"卸载"', (tester) async {
      final plugins = [makePluginSummary(installed: false)];
      final fake = _FakePluginsNotifier(plugins);
      await pumpDetail(tester, plugins, fakeNotifier: fake);

      await tester.tap(find.text('安装'));
      await tester.pumpAndSettle();

      expect(find.text('打开'), findsOneWidget);
      expect(find.text('卸载'), findsOneWidget);
      expect(find.text('安装'), findsNothing);
    });

    testWidgets('安装失败时显示 SnackBar 且按钮保持"安装"', (tester) async {
      final plugins = [makePluginSummary(installed: false)];
      final fake = _FakePluginsNotifier(plugins)
        ..installError = Exception('网络错误');
      await pumpDetail(tester, plugins, fakeNotifier: fake);

      await tester.tap(find.text('安装'));
      await tester.pumpAndSettle();

      expect(find.text('安装'), findsOneWidget);
      // SnackBar 包含错误提示文字
      expect(find.byType(SnackBar), findsOneWidget);
    });

    testWidgets('卸载确认对话框含警告文案，取消不调用卸载', (tester) async {
      final plugins = [makePluginSummary(installed: true)];
      await pumpDetail(tester, plugins,
          detailJson: makeDetailJson(installed: true));

      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();

      // 确认对话框
      expect(find.text('卸载后，这个插件为你保存的数据会被删除'), findsOneWidget);
      expect(find.textContaining('已经排好的任务'), findsNothing, reason: '没有练习计划的，还是原来那一句');

      // 取消
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();

      // 状态不变，仍然显示已安装按钮
      expect(find.text('打开'), findsOneWidget);
    });

    testWidgets('方案插件的卸载确认说明不会删除已经排好的任务', (tester) async {
      final plugins = [makePluginSummary(installed: true, kind: 'plan', name: '表达力 12 周')];
      await pumpDetail(tester, plugins,
          detailJson: makeDetailJson(installed: true, kind: 'plan'));

      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();

      expect(find.text('卸载后不会删除已经排好的任务，之后按普通目标继续排'), findsOneWidget);
      expect(find.text('卸载后，这个插件为你保存的数据会被删除'), findsNothing);
    });

    testWidgets('Scenario 卸载自建的计划：和拆解方案一句话，不说数据会删除；卸载以后能重新安装', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(name: '俯卧撑', installed: true, kind: 'plan', mine: true, hasPlan: true)],
        detailJson: makeDetailJson(installed: true, kind: 'plan', mine: true, hasPlan: true),
      );
      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();
      expect(find.text('卸载后不会删除已经排好的任务，之后按普通目标继续排'), findsOneWidget);
      expect(find.text('卸载后，这个插件为你保存的数据会被删除'), findsNothing);

      await tester.tap(find.text('卸载')); // 确认
      await tester.pumpAndSettle();
      expect(find.text('安装'), findsOneWidget);
    });

    testWidgets('又记东西又有计划的：卸载时两句都说，先说数据会删除', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(name: '体重记录', installed: true, kind: 'recipe', mine: true, hasPlan: true)],
        detailJson: makeDetailJson(installed: true, kind: 'recipe', mine: true, hasPlan: true),
      );
      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();
      final data = find.text('卸载后，这个插件为你保存的数据会被删除');
      final tasks = find.text('卸载后不会删除已经排好的任务，之后按普通目标继续排');
      expect([data.evaluate().length, tasks.evaluate().length], [1, 1]);
      expect(tester.getTopLeft(tasks).dy, greaterThan(tester.getBottomLeft(data).dy));
    });

    testWidgets('确认卸载后按钮变回"安装"', (tester) async {
      final plugins = [makePluginSummary(installed: true)];
      final fake = _FakePluginsNotifier(plugins);
      await pumpDetail(tester, plugins,
          detailJson: makeDetailJson(installed: true),
          fakeNotifier: fake);

      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('卸载')); // 对话框里的"卸载"确认
      await tester.pumpAndSettle();

      expect(find.text('安装'), findsOneWidget);
    });
  });

  // ——— 开始练 ———

  group('详情页的「开始练」', () {
    final start = find.widgetWithText(FilledButton, '开始练');
    final plan = makePluginSummary(name: '俯卧撑', installed: true, kind: 'plan', mine: true, hasPlan: true);
    Map<String, dynamic> json({bool installed = true, String? planStart = '开始练俯卧撑'}) =>
        makeDetailJson(installed: installed, kind: 'plan', mine: true, hasPlan: true, planStart: planStart);

    testWidgets('装着的自建计划：标题下面一整行主按钮，「打开」改成描边；页面上只有一个主按钮', (tester) async {
      await pumpDetail(tester, [plan], detailJson: json());
      expect(start, findsOneWidget);
      expect(find.byType(FilledButton), findsOneWidget);
      expect(find.widgetWithText(OutlinedButton, '打开'), findsOneWidget);
      final (button, open, intro) = (tester.getRect(start), tester.getRect(find.widgetWithText(OutlinedButton, '打开')), tester.getRect(find.text('每天精选 AI 资讯')));
      expect(button.top, greaterThan(intro.bottom));
      expect(button.bottom, lessThan(open.top));
      expect(button.width, tester.getSize(find.byType(PluginDetailPage)).width - 32, reason: '两边各留 16');
    });
    for (final (what, summary, detail) in [
      ('没装的', plan.copyWith(installed: false), json(installed: false)),
      ('没有开始那句话的（官方方案、旧后端）', plan, json(planStart: null)),
    ]) {
      testWidgets('$what：没有「开始练」，主按钮还是原来那个', (tester) async {
        await pumpDetail(tester, [summary], detailJson: detail);
        expect(find.text('开始练'), findsNothing);
        expect(find.byType(FilledButton), findsOneWidget);
        expect(find.widgetWithText(FilledButton, summary.installed ? '打开' : '安装'), findsOneWidget);
      });
    }
    testWidgets('正在问要不要卸载：先收起来；卸载以后没有了，装回来又有', (tester) async {
      await pumpDetail(tester, [plan], detailJson: json());
      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();
      expect(find.text('开始练'), findsNothing);
      await tester.tap(find.text('卸载')); // 确认
      await tester.pumpAndSettle();
      expect([find.text('开始练').evaluate().length, find.text('安装').evaluate().length], [0, 1]);
      await tester.tap(find.text('安装'));
      await tester.pumpAndSettle();
      expect(start, findsOneWidget);
    });
    testWidgets('英文：Start practicing；320 宽加最大字号放得下', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      tester.view.physicalSize = const Size(320, 640);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = 3;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await pumpDetail(tester, [plan], detailJson: json(planStart: 'Start push-ups'), locale: testEn);
      expect(find.widgetWithText(FilledButton, 'Start practicing'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  // ——— 方案标签 ———

  group('方案标签', () {
    testWidgets('列表页：kind=plan 时显示"方案"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(kind: 'plan', name: '表达力 12 周')]);
      expect(find.text('方案'), findsOneWidget);
      expect(find.text('表达力 12 周'), findsOneWidget);
    });

    testWidgets('列表页：kind=plugin 时不显示"方案"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(kind: 'plugin')]);
      expect(find.text('方案'), findsNothing);
    });

    testWidgets('详情页：kind=plan 时标题下方显示"方案"标签', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(kind: 'plan', name: '表达力 12 周')],
        detailJson: makeDetailJson(kind: 'plan'),
      );
      expect(find.text('方案'), findsOneWidget);
    });

    testWidgets('详情页：kind=plugin 时不显示"方案"标签', (tester) async {
      await pumpDetail(tester, [makePluginSummary(kind: 'plugin')]);
      expect(find.text('方案'), findsNothing);
    });

    testWidgets('英文界面：kind=plan 列表页显示 Plan 标签', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpList(
        tester,
        [makePluginSummary(kind: 'plan', name: 'Expression 12W')],
        locale: testEn,
      );
      expect(find.text('Plan'), findsOneWidget);
    });
  });

  // ——— 自建的计划 ———

  group('Scenario 自建的计划有两个标签', () {
    Rect tag(WidgetTester tester, String text) =>
        tester.getRect(find.ancestor(of: find.text(text), matching: find.byType(Container)).first);

    for (final (locale, mine, plan) in [(testZh, '我建的', '方案'), (testEn, 'Mine', 'Plan')]) {
      testWidgets('列表页："$mine"和"$plan"都写在名字下面，中间空开；只有一个标签的还在右边', (tester) async {
        await pumpList(
          tester,
          [
            makePluginSummary(id: 'u-abc', name: '俯卧撑', kind: 'plan', mine: true, hasPlan: true),
            makePluginSummary(id: 'u-def', name: '喝水记录', kind: 'recipe', mine: true),
          ],
          locale: locale,
        );
        expect(find.text(mine), findsNWidgets(2));
        expect(find.text(plan), findsOneWidget, reason: '不是只有计划的没有');
        final name = tester.getRect(find.text('俯卧撑'));
        expect(tag(tester, plan).left, greaterThan(tag(tester, mine).right));
        for (final text in [mine, plan]) {
          expect(tag(tester, text).top, greaterThanOrEqualTo(name.bottom), reason: text);
          expect(tag(tester, text).left, lessThan(name.right), reason: text);
        }
        final one = tester.getRect(find.text(mine).last);
        expect(one.left, greaterThan(tester.getRect(find.text('喝水记录')).right));
      });

      testWidgets('详情页：名字和简介下面，"$mine"和"$plan"在同一行，先后和列表页一样', (tester) async {
        await pumpDetail(
          tester,
          [makePluginSummary(kind: 'plan', mine: true, hasPlan: true)],
          detailJson: makeDetailJson(kind: 'plan', mine: true, hasPlan: true),
          locale: locale,
        );
        final intro = tester.getRect(find.text('每天精选 AI 资讯'));
        expect(tag(tester, mine).topLeft, intro.bottomLeft + const Offset(0, 4));
        expect(tag(tester, plan).topLeft, tag(tester, mine).topRight + const Offset(4, 0));
      });

      testWidgets('详情页：只有"$mine"、只有"$plan"的，样子和以前一样，紧跟在简介下面', (tester) async {
        for (final (text, kind, own) in [(mine, 'recipe', true), (plan, 'plan', false)]) {
          await pumpDetail(
            tester,
            [makePluginSummary(kind: kind, mine: own)],
            detailJson: makeDetailJson(kind: kind, mine: own),
            locale: locale,
          );
          expect(find.text(text), findsOneWidget);
          expect(tag(tester, text).topLeft, tester.getBottomLeft(find.text('每天精选 AI 资讯')) + const Offset(0, 4), reason: text);
          await tester.pumpWidget(const SizedBox());
        }
      });
    }

    testWidgets('详情页：放不下一行就换行，不溢出', (tester) async {
      tester.view
        ..physicalSize = const Size(320, 700)
        ..devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = 5;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearAllTestValues);
      await pumpDetail(
        tester,
        [makePluginSummary(kind: 'plan', mine: true, hasPlan: true)],
        detailJson: makeDetailJson(kind: 'plan', mine: true, hasPlan: true),
      );
      expect(tester.takeException(), isNull);
      expect(tag(tester, '方案').topLeft, tag(tester, '我建的').bottomLeft + const Offset(0, 4));
    });
  });

  for (final (width, scale) in [(320.0, 1.3), (360.0, 2.0)]) {
    testWidgets('自建的计划：${width.toInt()} 宽、$scale 倍字号，列表里名字还是一行，标签都在它下面', (tester) async {
      tester.view
        ..physicalSize = Size(width, 700)
        ..devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearAllTestValues);
      await pumpList(tester, [
        makePluginSummary(id: 'u-abc', name: '俯卧撑', intro: '一共 12 周，每周 3 次', kind: 'plan', mine: true, hasPlan: true, installed: true),
      ]);
      expect(tester.takeException(), isNull);
      final name = tester.getRect(find.text('俯卧撑'));
      expect(name.height, closeTo(15 * 1.5 * scale, 1));
      for (final text in ['我建的', '方案']) {
        expect(tester.getRect(find.text(text)).top, greaterThan(name.bottom), reason: text);
      }
    });
  }

  // ─── Task 8.2 — 列表页自建标签和新建按钮 ───────────────────────────────────

  group('列表页自建插件标签和新建按钮', () {
    testWidgets('canCreate=true 时 AppBar 显示"新建插件"', (tester) async {
      await pumpList(tester, [], canCreate: true);
      expect(find.text('新建插件'), findsOneWidget);
    });

    testWidgets('Scenario 不在白名单看不到入口：canCreate=false 时不显示"新建插件"', (tester) async {
      await pumpList(tester, [makePluginSummary()]);
      expect(find.text('新建插件'), findsNothing);
    });

    testWidgets('Scenario 列表里认出自建插件：mine=true 显示"我建的"标签', (tester) async {
      await pumpList(tester, [makePluginSummary(id: 'u-abc', mine: true)]);
      expect(find.text('我建的'), findsOneWidget);
    });

    testWidgets('needsFix=true 时"我建的"换成"需要修改"（线框 [F1] 编号 3）', (tester) async {
      await pumpList(
          tester, [makePluginSummary(id: 'u-abc', mine: true, needsFix: true)]);
      expect(find.text('需要修改'), findsOneWidget);
      expect(find.text('我建的'),    findsNothing);
    });

    testWidgets('needsFix 且不在白名单：点这一行出删除确认（读不出来的插件只能删）', (tester) async {
      await pumpList(
          tester, [makePluginSummary(id: 'u-abc', mine: true, needsFix: true)]);
      await tester.tap(find.text('需要修改'));
      await tester.pumpAndSettle();
      expect(find.text('删除后，这个插件和它记下的内容都会删除'), findsOneWidget);
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      expect(find.text('删除后，这个插件和它记下的内容都会删除'), findsNothing);
    });

    testWidgets('删掉了，只是随后没重取到列表：这一行也没有了，别的还在', (tester) async {
      var gone = false;
      Map<String, dynamic> row(String id, String name, {bool needsFix = false}) =>
          {'id': id, 'name': name, 'intro': '', 'icon': {'glyph': '水', 'color': '#2563EB'}, 'mine': true, 'installed': true, 'needsFix': needsFix};
      http
        ..statusOf = ((o) => o.path == '/plugins' && gone ? 503 : 200)
        ..bodyOf = (o) {
          if (o.method == 'DELETE') gone = true;
          return o.path == '/plugins' ? [row('u-1', '坏掉的', needsFix: true), row('u-2', '喝水记录')] : {'success': true};
        };
      await tester.pumpWidget(ProviderScope(
        overrides: [pluginBuilderInfoProvider.overrideWith((_) async => const BuilderInfo(canCreate: false, colors: [], limits: {}))],
        child: testMaterialApp(theme: AppTheme.light, home: const PluginListPage()),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.text('需要修改'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('删除'));
      await tester.pumpAndSettle();
      expect(gone, isTrue);
      expect([find.text('坏掉的').evaluate().length, find.text('喝水记录').evaluate().length], [0, 1]);
    });
  });

  // ─── Task 8.2 — 详情页自建标签和删除 ───────────────────────────────────────

  group('详情页自建插件标签和删除', () {
    testWidgets('mine=true 显示"我建的"标签', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(id: 'ai-news', installed: true, mine: true)],
        detailJson: makeDetailJson(installed: true, mine: true),
      );
      expect(find.text('我建的'), findsOneWidget);
    });

    testWidgets('mine=true 显示"删除"按钮', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(id: 'ai-news', installed: true, mine: true)],
        detailJson: makeDetailJson(installed: true, mine: true),
      );
      expect(find.text('删除'), findsOneWidget);
    });

    testWidgets('canCreate=true 且 mine=true 显示"编辑"按钮', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(id: 'ai-news', installed: true, mine: true)],
        detailJson: makeDetailJson(installed: true, mine: true),
        canCreate: true,
      );
      expect(find.text('编辑'), findsOneWidget);
      expect(find.text('删除'), findsOneWidget);
    });

    testWidgets('点击"删除"显示内联确认文字', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(id: 'ai-news', installed: true, mine: true)],
        detailJson: makeDetailJson(installed: true, mine: true),
      );
      await tester.tap(find.text('删除'));
      await tester.pumpAndSettle();
      expect(find.textContaining('删除后'), findsOneWidget);
    });

    testWidgets('Scenario 删掉练到一半的计划：确认时写明已经排好的练习还在、以后不再排新的；没点确认不会删', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(name: '俯卧撑', installed: true, kind: 'plan', mine: true, hasPlan: true)],
        detailJson: makeDetailJson(installed: true, kind: 'plan', mine: true, hasPlan: true),
      );
      final plugin = find.text('删除后，这个插件和它记下的内容都会删除');
      final practice = find.text('已经排好的练习还在日程里，以后不再排新的。都不要了，跟秘书说一声');
      await tester.tap(find.text('删除'));
      await tester.pumpAndSettle();
      expect([plugin.evaluate().length, practice.evaluate().length], [1, 1]);
      expect(tester.getTopLeft(practice).dy, greaterThan(tester.getBottomLeft(plugin).dy));
      expect(http.requests.where((r) => r.method == 'DELETE'), isEmpty);

      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      expect(practice, findsNothing);
      expect(http.requests.where((r) => r.method == 'DELETE'), isEmpty);
    });

    testWidgets('没有练习计划的：删除确认还是原来那一句', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(installed: true, kind: 'recipe', mine: true)],
        detailJson: makeDetailJson(installed: true, kind: 'recipe', mine: true),
      );
      await tester.tap(find.text('删除'));
      await tester.pumpAndSettle();
      expect(find.text('删除后，这个插件和它记下的内容都会删除'), findsOneWidget);
      expect(find.textContaining('已经排好的练习'), findsNothing);
    });

    testWidgets('点击"取消"隐藏确认块', (tester) async {
      await pumpDetail(
        tester,
        [makePluginSummary(id: 'ai-news', installed: true, mine: true)],
        detailJson: makeDetailJson(installed: true, mine: true),
      );
      await tester.tap(find.text('删除'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      expect(find.textContaining('删除后'), findsNothing);
      expect(find.text('删除'), findsOneWidget);
    });
  });

  group('详情页：到点在这台手机提醒我', () {
    const label = '到点在这台手机提醒我';
    late FakeReminderPlatform platform;
    late FakeReminderPermissions permissions;

    setUp(() {
      SharedPreferences.setMockInitialValues({});
      platform = FakeReminderPlatform();
      permissions = FakeReminderPermissions();
    });
    tearDown(() => TestMode.active = false);

    Map<String, dynamic> detailOf(PluginSummary plugin) {
      final r = plugin.reminder;
      return {
        ...makeDetailJson(installed: plugin.installed, mine: true),
        'reminder': r == null ? null : {'times': r.times, 'days': r.days, 'text': r.text, 'schedule': r.schedule},
      };
    }

    /// 打开体重插件的详情页；[plugins] 是取回来的列表，手机上已经按它排好
    Future<void> open(WidgetTester tester, {List<PluginSummary>? plugins, ThemeData? theme}) async {
      final list = plugins ?? [remindingPlugin('ai-news')];
      final scheduler = makeScheduler(platform, permissions: permissions);
      await scheduler.syncPlugins(list);
      final plugin = list.last;
      final r = plugin.reminder;
      final detail = {
        ...makeDetailJson(installed: plugin.installed, mine: true),
        'reminder': r == null ? null : {'times': r.times, 'days': r.days, 'text': r.text, 'schedule': r.schedule},
      };
      await pumpDetail(tester, list, detailJson: detail, scheduler: scheduler, theme: theme);
    }

    bool on(WidgetTester tester) => tester.widget<SwitchListTile>(find.byType(SwitchListTile)).value;

    testWidgets('Scenario 不想响了：写着哪几天几点，默认开着；关掉这台手机就不响，再打开恢复', (tester) async {
      await open(tester);
      expect(find.text(label), findsOneWidget);
      expect(find.text('每天 21:00'), findsOneWidget);
      expect(on(tester), isTrue);

      await tester.tap(find.byType(SwitchListTile));
      await tester.pumpAndSettle();
      expect([on(tester), platform.repeating.length], [false, 0]);

      await tester.tap(find.byType(SwitchListTile));
      await tester.pumpAndSettle();
      expect([on(tester), platform.repeating.length], [true, 1]);
      expect(http.requests.where((r) => r.method != 'GET'), isEmpty, reason: '只管这台手机，不告诉服务端');
    });

    testWidgets('没设提醒的、没装的插件没有这一行', (tester) async {
      for (final plugin in [makePluginSummary(installed: true), remindingPlugin('ai-news', installed: false)]) {
        await open(tester, plugins: [plugin]);
        expect(find.text(label), findsNothing);
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('Scenario 换了一台新手机：没给过权限，不自己弹窗，写明到点不会响，能去开启', (tester) async {
      permissions.access = NotificationAccess.denied;
      await open(tester);
      expect(permissions.requestCalls, 0);
      expect(find.text('没有通知权限，这台手机到点不会响'), findsOneWidget);

      await tester.tap(find.text('去开启'));
      await tester.pumpAndSettle();
      expect(find.text('没有通知权限，这台手机到点不会响'), findsNothing);
      expect(platform.repeating, hasLength(1), reason: '允许以后马上排上');
    });

    testWidgets('Scenario 放不下的插件说清楚：这台手机上的提醒满了', (tester) async {
      platform.pendingLimit = 64;
      final others = [for (var i = 0; i < 9; i++) remindingPlugin('u-$i', times: ['08:00', '12:00', '18:00', '22:00'])];
      await open(tester, plugins: [...others, remindingPlugin('ai-news', times: ['10:00'], days: [1, 2, 3, 4, 5])]);
      expect(find.text('这台手机上的提醒满了，这个不会响。少设几个别的就行'), findsOneWidget);

      await tester.tap(find.byType(SwitchListTile));
      await tester.pumpAndSettle();
      expect(find.textContaining('提醒满了'), findsNothing, reason: '自己关掉的，不用说满了');
    });

    testWidgets('测试账户里：写明不发通知，开关点不了', (tester) async {
      TestMode.active = true;
      permissions.access = NotificationAccess.denied;
      await open(tester);
      expect(find.text('测试账户不发通知'), findsOneWidget);
      expect(find.text('没有通知权限，这台手机到点不会响'), findsNothing);
      expect(tester.widget<SwitchListTile>(find.byType(SwitchListTile)).onChanged, isNull);
    });

    for (final brightness in Brightness.values) {
      testWidgets('${brightness.name}：320 宽、两倍字号也放得下', (tester) async {
        tester.view
          ..physicalSize = const Size(320, 568)
          ..devicePixelRatio = 1;
        tester.platformDispatcher.textScaleFactorTestValue = 2;
        addTearDown(tester.view.reset);
        addTearDown(tester.platformDispatcher.clearAllTestValues);
        permissions.access = NotificationAccess.denied;
        await open(tester, theme: brightness == Brightness.dark ? AppTheme.dark : AppTheme.light);
        expect(tester.takeException(), isNull);
      });
    }

    testWidgets('列表变了，「满了」跟着变：少了插件就排上，又放不下就说出来', (tester) async {
      platform.pendingLimit = 64;
      final others = [for (var i = 0; i < 9; i++) remindingPlugin('u-$i', times: ['08:00', '12:00', '18:00', '22:00'])];
      final mine = remindingPlugin('ai-news', times: ['10:00'], days: [1, 2, 3, 4, 5]);
      final full = [...others, mine];
      final fewer = [...others.take(5), mine];
      final scheduler = makeScheduler(platform, permissions: permissions);
      await scheduler.syncPlugins(full);
      final fake = _FakePluginsNotifier(full);
      await pumpDetail(tester, full, detailJson: detailOf(mine), fakeNotifier: fake, scheduler: scheduler);
      expect(find.text('这台手机上的提醒满了，这个不会响。少设几个别的就行'), findsOneWidget);
      expect(platform.repeating.values.any((r) => r.payload == 'plugin:ai-news'), isFalse);

      fake.state = PluginsState(plugins: fewer);
      await scheduler.syncPlugins(fewer);
      await tester.pumpAndSettle();
      expect(find.textContaining('提醒满了'), findsNothing);
      expect(platform.repeating.values.any((r) => r.payload == 'plugin:ai-news'), isTrue);

      fake.state = PluginsState(plugins: full);
      await scheduler.syncPlugins(full);
      await tester.pumpAndSettle();
      expect(find.text('这台手机上的提醒满了，这个不会响。少设几个别的就行'), findsOneWidget);
      expect(platform.repeating.values.any((r) => r.payload == 'plugin:ai-news'), isFalse);
    });

    testWidgets('状态还没查出来：开关点不了；查出来以后按这台手机关过的显示', (tester) async {
      final list = [remindingPlugin('ai-news')];
      final scheduler = makeScheduler(platform, permissions: permissions);
      await scheduler.syncPlugins(list);
      await scheduler.setPluginOn('ai-news', false);
      permissions.holdAccess();
      await pumpDetail(tester, list, detailJson: detailOf(list.first), scheduler: scheduler);
      expect(tester.widget<SwitchListTile>(find.byType(SwitchListTile)).onChanged, isNull);
      permissions.releaseAccess();
      await tester.pumpAndSettle();
      expect([on(tester), platform.repeating.length], [false, 0]);
      expect(tester.widget<SwitchListTile>(find.byType(SwitchListTile)).onChanged, isNotNull);
    });
  });

  // ─── Task 8.5 — 详情页导航（编辑返回 + 删除退栈）────────────────────────────

  group('详情页导航', () {
    /// 停在详情页，编辑页一打开就保存成功、返回
    GoRouter editRouter() => GoRouter(
          initialLocation: '/plugins/ai-news',
          routes: [
            GoRoute(
              path: '/plugins/:id',
              builder: (_, state) => PluginDetailPage(pluginId: state.pathParameters['id']!),
              routes: [
                GoRoute(
                  path: 'edit',
                  builder: (_, __) => Builder(builder: (ctx) {
                    WidgetsBinding.instance.addPostFrameCallback((_) {
                      if (ctx.mounted && ctx.canPop()) ctx.pop(true);
                    });
                    return const SizedBox();
                  }),
                ),
              ],
            ),
          ],
        );

    testWidgets('编辑页返回 true 后重新取了一次详情', (tester) async {
      final http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
      http.body = makeDetailJson(installed: true, mine: true, needsFix: false);

      final fake = _FakePluginsNotifier([
        makePluginSummary(id: 'ai-news', installed: true, mine: true),
      ]);

      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginsProvider.overrideWith((_) => fake),
          pluginBuilderInfoProvider.overrideWith(
            (_) async => BuilderInfo(canCreate: true, colors: [], limits: {}),
          ),
        ],
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: editRouter()),
      ));
      await tester.pumpAndSettle();

      // 点"编辑"，编辑页立即 pop(true)
      await tester.tap(find.text('编辑'));
      await tester.pumpAndSettle();

      // 应重新发了 GET /plugins/ai-news（第 2 次）
      final detailGets = http.requests.where(
        (r) => r.method == 'GET' && r.uri.path.endsWith('/plugins/ai-news'),
      );
      expect(detailGets.length, 2,
          reason: '编辑页返回 true 后应重新 load 详情');
    });

    testWidgets('保存后又取的详情来得晚，这时已经卸载了：还是「安装」，不变回「打开」「卸载」', (tester) async {
      var installed = true;
      Completer<void>? slowDetail;
      // 服务端收到请求时就按那时的情况答好了；送到可能很晚
      final http = FakeHttp()
        ..beforeFetch = (o) {
          if (o.method == 'DELETE') installed = false;
          final row = makeDetailJson(installed: installed, mine: true);
          o.extra['answer'] = o.path == '/plugins' ? [row] : row;
          return '${o.method} ${o.path}' == 'GET /plugins/ai-news' ? slowDetail?.future ?? Future<void>.value() : Future<void>.value();
        }
        ..bodyOf = (o) => o.extra['answer'] as Object;
      ApiService().init(httpClientAdapter: http);
      await tester.pumpWidget(ProviderScope(
        overrides: [
          testLanguageOverride,
          pluginBuilderInfoProvider.overrideWith((_) async => const BuilderInfo(canCreate: true, colors: [], limits: {})),
        ],
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: editRouter()),
      ));
      await tester.pumpAndSettle();

      final slow = slowDetail = Completer<void>();
      await tester.tap(find.text('编辑'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('卸载'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('卸载')); // 确认
      await tester.pumpAndSettle();
      expect(find.text('安装'), findsOneWidget);

      slow.complete();
      await tester.pumpAndSettle();
      expect(find.text('安装'), findsOneWidget);
      expect(find.text('打开'), findsNothing);
    });

    testWidgets('删除成功后退回上一页（栈里上一页还在），不是 go', (tester) async {
      final http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
      http.bodyOf = (opts) {
        if (opts.method == 'DELETE') return {'success': true};
        return makeDetailJson(installed: false, mine: true);
      };

      final fake = _FakePluginsNotifier([
        makePluginSummary(id: 'ai-news', mine: true),
      ]);

      final router = GoRouter(
        initialLocation: '/',
        routes: [
          GoRoute(path: '/', builder: (_, __) => const Text('上一页内容')),
          GoRoute(
            path: '/plugins/:id',
            builder: (_, state) =>
                PluginDetailPage(pluginId: state.pathParameters['id']!),
          ),
        ],
      );

      await tester.pumpWidget(ProviderScope(
        overrides: [
          pluginsProvider.overrideWith((_) => fake),
          pluginBuilderInfoProvider.overrideWith(
            (_) async => BuilderInfo(canCreate: false, colors: [], limits: {}),
          ),
        ],
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();

      // push 进详情页（栈里有"上一页"）
      router.push('/plugins/ai-news');
      await tester.pumpAndSettle();

      // 执行删除
      await tester.tap(find.text('删除'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('删除').last); // confirm
      await tester.pumpAndSettle();

      // 应退回上一页，而不是 go('/plugins')
      expect(find.text('上一页内容'), findsOneWidget,
          reason: '删除后应 pop 回上一页，不是 go');
      expect(find.text('每日AI新闻'), findsNothing);
    });
  });
}
