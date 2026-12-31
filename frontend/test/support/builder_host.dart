import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/plugins/plugin_builder_page.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'builder_fixtures.dart';
import 'fake_http.dart';
import 'l10n_host.dart';
import 'reminder_fakes.dart';

class FakePlugins extends PluginsNotifier {
  int loads = 0;
  @override
  Future<void> load() async => loads++;
}

/// 打开新建（pluginId 为空）或编辑插件页。真的走路由和接口，只有网络是假的：
/// GET /plugins/builder 用 test/fixtures 里后端的真实返回，其余请求由 answer 给
Future<FakeHttp> pumpBuilder(
  WidgetTester tester, {
  String? pluginId,
  String language = 'zh',
  Object? Function(String method, String path)? answer,
  int Function(String path)? statusOf,
  Map<String, dynamic>? builder,
  FakePlugins? plugins,
  ThemeData? theme,
  FakeReminderPermissions? permissions,
}) async {
  FlutterSecureStorage.setMockInitialValues({});
  final http = FakeHttp();
  http.bodyOf = (options) {
    final given = answer?.call(options.method, options.path);
    if (given != null) return given;
    return switch (options.path) {
      '/plugins/builder' => builder ?? builderJson(language),
      '/plugins/mine/preview' => {'scenes': <Object>[]},
      _ => <String, dynamic>{},
    };
  };
  http.statusOf = (options) => statusOf?.call(options.path) ?? 200;
  ApiService().init(httpClientAdapter: http);
  final router = GoRouter(
    initialLocation: '/plugins',
    routes: [
      GoRoute(
        path: '/plugins',
        builder: (context, _) => Scaffold(
          body: TextButton(
            onPressed: () => context.push(pluginId == null ? '/plugins/new' : '/plugins/$pluginId/edit'),
            child: const Text('OPEN'),
          ),
        ),
      ),
      GoRoute(path: '/plugins/new', builder: (_, __) => const PluginBuilderPage()),
      GoRoute(path: '/plugins/:id/edit', builder: (_, s) => PluginBuilderPage(pluginId: s.pathParameters['id'])),
      GoRoute(path: '/plugins/:id', builder: (_, s) => Scaffold(body: Text('DETAIL ${s.pathParameters['id']}'))),
    ],
  );
  await tester.pumpWidget(ProviderScope(
    overrides: [
      languageProvider.overrideWith((ref) => LanguageNotifier(system: language)),
      pluginsProvider.overrideWith((ref) => plugins ?? FakePlugins()),
      taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform(), permissions: permissions)),
    ],
    child: testMaterialAppRouter(theme: theme ?? AppTheme.light, routerConfig: router, locale: Locale(language)),
  ));
  await tester.pumpAndSettle();
  await tester.tap(find.text('OPEN'));
  await tester.pumpAndSettle();
  return http;
}

/// 标签下面的输入框，比如"名字"
Finder inputOf(String label) => find.byKey(ValueKey('input-$label'));

String textOf(WidgetTester tester, String label) => tester.widget<TextField>(inputOf(label)).controller!.text;

Future<void> type(WidgetTester tester, String label, String text) async {
  await tester.ensureVisible(inputOf(label));
  await tester.enterText(inputOf(label), text);
  await tester.pumpAndSettle();
}

/// 从下拉菜单里选一项
Future<void> choose(WidgetTester tester, String key, String item) async {
  await tester.ensureVisible(find.byKey(ValueKey(key)));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(ValueKey(key)));
  await tester.pumpAndSettle();
  final target = find.text(item, skipOffstage: false).last;
  await tester.ensureVisible(target); // 选项多的菜单要滚一下
  await tester.pumpAndSettle();
  await tester.tap(target);
  await tester.pumpAndSettle();
}

Future<void> tapText(WidgetTester tester, String text) async {
  final target = find.text(text).last;
  await tester.ensureVisible(target);
  await tester.pumpAndSettle();
  await tester.tap(target);
  await tester.pumpAndSettle();
}

/// 按钮能不能点
bool enabled(WidgetTester tester, String label) => tester
    .widget<ButtonStyleButton>(find.ancestor(of: find.text(label), matching: find.bySubtype<ButtonStyleButton>()).last)
    .enabled;

/// 键盘弹起来，占掉下面这么高；0 是收起来
Future<void> keyboard(WidgetTester tester, double height) async {
  tester.view.viewInsets = FakeViewPadding(bottom: height);
  await tester.pumpAndSettle();
}

/// 正在写的那一行整个露着，没有被底栏和键盘挡住
void expectWritingVisible(WidgetTester tester) {
  final focused = find.byWidgetPredicate((w) => w is EditableText && w.focusNode.hasFocus);
  final line = tester.state<EditableTextState>(focused).renderEditable;
  final caret = MatrixUtils.transformRect(line.getTransformTo(null), line.getLocalRectForCaret(line.selection!.extent));
  final page = tester.getRect(find.byType(SingleChildScrollView));
  expect([caret.top >= page.top, caret.bottom <= page.bottom], [true, true], reason: '光标 $caret，露着的一块 $page');
}
