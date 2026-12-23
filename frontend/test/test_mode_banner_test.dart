import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:mysecretary/widgets/test_mode_banner.dart';
import 'support/auth_fakes.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
  });

  Future<void> pumpApp(WidgetTester tester, FakeAccountAuth auth, {Locale locale = testZh}) async {
    final router = GoRouter(
      initialLocation: '/billing',
      routes: [
        GoRoute(path: '/chat', builder: (_, __) => const Scaffold(body: Text('Chat page'))),
        GoRoute(path: '/billing', builder: (_, __) => const Scaffold(body: Text('Billing page'))),
      ],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((ref) => auth)],
      child: testMaterialAppRouter(
        theme: AppTheme.light,
        routerConfig: router,
        locale: locale,
        builder: (context, child) => TestModeBanner(router: router, child: child ?? const SizedBox.shrink()),
      ),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('测试模式：ShellRoute 之外的二级页（充值页）也有横条，横条在页面内容上面', (tester) async {
    await pumpApp(tester, FakeAccountAuth(testAccountUser(isTest: true)));

    expect(find.text('测试账户 · 每天 04:00 自动清空'), findsOneWidget);
    expect(find.text('切回我的账户'), findsOneWidget);
    expect(find.text('Billing page'), findsOneWidget);
    expect(tester.getTopLeft(find.text('测试账户 · 每天 04:00 自动清空')).dy, lessThan(tester.getTopLeft(find.text('Billing page')).dy));
  });

  testWidgets('普通模式：没有横条，页面照常显示', (tester) async {
    await pumpApp(tester, FakeAccountAuth(testAccountUser(canUse: true)));

    expect(find.text('测试账户 · 每天 04:00 自动清空'), findsNothing);
    expect(find.text('Billing page'), findsOneWidget);
  });

  testWidgets('点「切回我的账户」：调用切回，并回到聊天页', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(isTest: true));
    await pumpApp(tester, auth);

    await tester.tap(find.text('切回我的账户'));
    await tester.pumpAndSettle();

    expect(auth.backCalls, 1);
    expect(find.text('Chat page'), findsOneWidget);
  });

  testWidgets('没有可切回的令牌（切回返回 false）：退出登录，免得困在测试账户里', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(isTest: true), switchBackResult: false);
    await pumpApp(tester, auth);

    await tester.tap(find.text('切回我的账户'));
    await tester.pumpAndSettle();

    expect(auth.backCalls, 1);
    expect(auth.logoutCalls, 1);
  });

  testWidgets('英文渲染：横条没有汉字', (tester) async {
    await pumpApp(tester, FakeAccountAuth(testAccountUser(isTest: true)), locale: testEn);

    expect(find.text('Test account · cleared daily at 04:00'), findsOneWidget);
    expectNoCjk(tester);
  });
}
