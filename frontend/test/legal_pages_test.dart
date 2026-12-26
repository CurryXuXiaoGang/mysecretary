import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/legal/legal_page.dart';
import 'package:mysecretary/pages/legal/legal_reconfirm_page.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
// ignore: depend_on_referenced_packages 只在测试里撑起网页控件，随 webview_flutter 一起装
import 'package:webview_flutter_platform_interface/webview_flutter_platform_interface.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

// 协议页用到网页控件；测试里只要能建出来，内容加载走不到它
class _FakeWebViewPlatform extends WebViewPlatform {
  @override
  PlatformWebViewController createPlatformWebViewController(PlatformWebViewControllerCreationParams params) =>
      _FakeController(params);

  @override
  PlatformWebViewWidget createPlatformWebViewWidget(PlatformWebViewWidgetCreationParams params) => _FakeWidget(params);

  @override
  PlatformNavigationDelegate createPlatformNavigationDelegate(PlatformNavigationDelegateCreationParams params) =>
      _FakeDelegate(params);
}

class _FakeController extends PlatformWebViewController {
  _FakeController(super.params) : super.implementation();
  @override
  Future<void> setJavaScriptMode(JavaScriptMode mode) async {}
  @override
  Future<void> setBackgroundColor(Color color) async {}
  @override
  Future<void> setPlatformNavigationDelegate(PlatformNavigationDelegate handler) async {}
}

class _FakeWidget extends PlatformWebViewWidget {
  _FakeWidget(super.params) : super.implementation();
  @override
  Widget build(BuildContext context) => const SizedBox.shrink();
}

class _FakeDelegate extends PlatformNavigationDelegate {
  _FakeDelegate(super.params) : super.implementation();
  @override
  Future<void> setOnPageFinished(PageEventCallback onPageFinished) async {}
  @override
  Future<void> setOnWebResourceError(WebResourceErrorCallback onWebResourceError) async {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    WebViewPlatform.instance = _FakeWebViewPlatform();
    http = FakeHttp()..body = {'termsVersion': 'v2', 'privacyVersion': 'v2', 'success': true};
    ApiService().init(httpClientAdapter: http);
  });

  Future<void> pump(WidgetTester tester, Widget page, {Locale locale = testZh}) async {
    final router = GoRouter(initialLocation: '/page', routes: [
      GoRoute(path: '/page', builder: (_, __) => page),
      GoRoute(path: '/chat', builder: (_, __) => const Scaffold(body: Text('Chat page'))),
    ]);
    await tester.pumpWidget(testMaterialAppRouter(theme: AppTheme.light, routerConfig: router, locale: locale));
    await tester.pumpAndSettle();
  }

  testWidgets('重新确认页：没勾选时按钮置灰、点了不发请求', (tester) async {
    await pump(tester, const LegalReconfirmPage());
    final button = find.widgetWithText(ElevatedButton, '确认并继续');
    expect(tester.widget<ElevatedButton>(button).onPressed, isNull);
    expect(tester.widget<Opacity>(find.ancestor(of: button, matching: find.byType(Opacity)).first).opacity, 0.5);

    await tester.tap(button, warnIfMissed: false);
    await tester.pumpAndSettle();

    expect(http.requests, isEmpty);
    expect(find.text('Chat page'), findsNothing);
  });

  testWidgets('重新确认页：勾选后确认，向登录服务记同意并进聊天页', (tester) async {
    await pump(tester, const LegalReconfirmPage());
    await tester.tap(find.byType(Checkbox));
    await tester.pump();
    await tester.tap(find.widgetWithText(ElevatedButton, '确认并继续'));
    await tester.pumpAndSettle();

    final agree = http.requests.last;
    expect(agree.uri.toString(), 'https://curryxu.com/api/legal/agree');
    expect(agree.data, {'version': 'v2'});
    expect(agree.headers['Authorization'], 'Bearer a');
    expect(find.text('Chat page'), findsOneWidget);
  });

  for (final (locale, failed, retry) in [
    (testZh, '加载失败，请检查网络连接', '重试'),
    (testEn, "Couldn't load. Check your connection.", 'Retry'),
  ]) {
    testWidgets('协议页取不到内容：提示和重试跟随界面语言 $retry', (tester) async {
      http.statusOf = (_) => 500;
      await pump(tester, const LegalPage(type: LegalType.terms), locale: locale);

      expect(find.text(failed), findsOneWidget);
      expect(find.text(retry), findsOneWidget);

      await tester.tap(find.text(retry));
      await tester.pumpAndSettle();
      expect(http.requests.where((r) => r.path == '/legal/terms'), hasLength(2));
    });
  }
}
