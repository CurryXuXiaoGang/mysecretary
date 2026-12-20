import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/plugins/plugin_page.dart';
import 'package:mysecretary/providers/plugin_page_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

void main() {
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  // 页面说明书的典型 JSON
  Map<String, dynamic> pageJson({String title = '测试插件', List<Map<String, dynamic>> blocks = const []}) =>
      {'title': title, 'blocks': blocks};

  Future<void> pumpPluginPage(WidgetTester tester, String pluginId, {Locale locale = testZh}) async {
    await tester.pumpWidget(
      ProviderScope(
        child: testMaterialApp(
          theme: AppTheme.light,
          home: PluginPageScreen(pluginId: pluginId),
          locale: locale,
        ),
      ),
    );
  }

  group('加载状态', () {
    testWidgets('加载中显示进度指示器', (tester) async {
      http.body = pageJson(title: '每日AI新闻');

      await pumpPluginPage(tester, 'ai-news');
      await tester.pump(); // 第一帧：load() 已发出但还未 await 结束

      expect(find.byType(CircularProgressIndicator), findsOneWidget);

      // 排干 Dio 拦截器链的 pending timer，避免 test framework 断言失败
      await tester.pumpAndSettle();
    });

    testWidgets('加载成功显示页面积木', (tester) async {
      http.body = pageJson(title: '每日AI新闻', blocks: [
        {'type': 'text', 'text': '今日内容'},
      ]);

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      expect(find.text('今日内容'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsNothing);
    });
  });

  group('加载失败', () {
    testWidgets('英文界面：加载失败时按钮为 Retry', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      http.statusOf = (_) => 403;
      http.body = {'message': '请先安装这个插件'};
      await pumpPluginPage(tester, 'ai-news', locale: testEn);
      await tester.pumpAndSettle();
      expect(find.text('Retry'), findsOneWidget);
    });

    testWidgets('失败时显示错误文字和重试按钮', (tester) async {
      http.statusOf = (_) => 403;
      http.body = {'message': '请先安装这个插件'};

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      expect(find.text('请先安装这个插件'), findsOneWidget);
      expect(find.text('重试'), findsOneWidget);
    });

    testWidgets('点击重试重新发请求', (tester) async {
      http.statusOf = (_) => 403;
      http.body = {'message': '请先安装这个插件'};

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      // 修改 FakeHttp 让下一次请求成功
      http.statusOf = (_) => 200;
      http.body = pageJson(title: '成功页面', blocks: [
        {'type': 'text', 'text': '已重试成功'},
      ]);

      await tester.tap(find.text('重试'));
      await tester.pumpAndSettle();

      expect(find.text('已重试成功'), findsOneWidget);
      expect(find.text('重试'), findsNothing);
    });
  });

  group('动作 busy 保护', () {
    test('busy 中 runAction 直接返回 null 且不多发请求', () async {
      http.body = pageJson(title: '测试', blocks: []);
      final notifier = PluginPageNotifier('ai-news');

      // Dio v5 拦截器链需要多个事件循环才能完成，循环等待直到 load() 返回
      for (var i = 0; i < 20 && notifier.state.loading; i++) {
        await Future<void>.delayed(Duration.zero);
      }
      expect(notifier.state.page, isNotNull);
      expect(notifier.state.busy, isFalse);

      // 触发第一个 runAction，不 await，此时 busy 立即变为 true
      http.body = {'page': null, 'toast': '完成'};
      final first = notifier.runAction(PluginAction(id: 'do_something'));
      expect(notifier.state.busy, isTrue, reason: 'busy 应在 await 之前同步置 true');

      // 此时再触发第二个 runAction，应立即返回 null
      final second = notifier.runAction(PluginAction(id: 'do_something'));
      expect(await second, isNull, reason: 'busy 中的 runAction 应直接返回 null');

      await first;
      // 第一个动作完成后 busy 应为 false
      expect(notifier.state.busy, isFalse);
      // 只有 1 次 load + 1 次 action，不多于 2 条
      expect(http.requests.where((r) => r.path.contains('/actions')).length, 1);
    });
  });

  group('Toast 显示', () {
    testWidgets('动作返回 toast 时显示底部提示条', (tester) async {
      http.bodyOf = (options) {
        if (options.path.contains('/actions')) {
          return {'page': null, 'toast': '操作成功，已为你生成摘要'};
        }
        return pageJson(title: '测试', blocks: [
          {'type': 'buttons', 'buttons': [
            {'label': '触发', 'style': 'primary', 'action': {'id': 'generate'}},
          ]},
        ]);
      };

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      await tester.tap(find.text('触发'));
      await tester.pumpAndSettle();

      expect(find.text('操作成功，已为你生成摘要'), findsOneWidget);
    });
  });

  group('app:open_detail 本地导航', () {
    testWidgets('点击 app:open_detail 按钮导航至详情页，不发动作请求', (tester) async {
      http.body = pageJson(title: '测试', blocks: [
        {'type': 'buttons', 'buttons': [
          {'label': '打开详情', 'style': 'primary', 'action': {'id': 'app:open_detail'}},
        ]},
      ]);

      final router = GoRouter(routes: [
        GoRoute(path: '/', builder: (_, __) => const PluginPageScreen(pluginId: 'ai-news')),
        GoRoute(
          path: '/plugins/:id',
          builder: (_, state) => Text('detail-${state.pathParameters['id']}'),
        ),
      ]);

      await tester.pumpWidget(ProviderScope(
        child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('打开详情'));
      await tester.pumpAndSettle();

      expect(find.text('detail-ai-news'), findsOneWidget);
      // 没有向服务端发 action 请求
      expect(http.requests.where((r) => r.path.contains('/actions')).length, 0);
    });
  });

  group('输入框提交带文字', () {
    testWidgets('输入框提交时把文字带入 action 请求体', (tester) async {
      http.bodyOf = (options) {
        if (options.path.contains('/actions')) {
          return {'page': null, 'toast': '提交成功'};
        }
        return pageJson(title: '测试', blocks: [
          {'type': 'input', 'placeholder': '请输入', 'multiline': false, 'submitLabel': '发送', 'action': {'id': 'send_text'}},
        ]);
      };

      await pumpPluginPage(tester, 'ai-news');
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), '你好世界');
      await tester.tap(find.text('发送'));
      await tester.pumpAndSettle();

      final actionReq = http.requests.firstWhere((r) => r.path.contains('/actions'));
      expect((actionReq.data as Map<String, dynamic>)['text'], '你好世界');
      expect(find.text('提交成功'), findsOneWidget);
    });
  });
}
