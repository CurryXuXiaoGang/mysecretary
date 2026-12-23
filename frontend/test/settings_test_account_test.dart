import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Future<void> pumpSettings(
    WidgetTester tester,
    FakeAccountAuth auth, {
    bool hasOwnerTokens = true,
    Locale locale = testZh,
  }) async {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(
      initialLocation: '/settings',
      routes: [
        GoRoute(path: '/settings', builder: (_, __) => const SettingsPage()),
        GoRoute(path: '/chat', builder: (_, __) => const Scaffold(body: Text('Chat page'))),
      ],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => auth),
        ownerTokensProvider.overrideWith((ref) async => hasOwnerTokens),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform())),
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router, locale: locale),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('名单内的用户：有「切换到测试账户」，点击后调用切换并回到聊天页', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(canUse: true));
    await pumpSettings(tester, auth);

    expect(find.text('切换到测试账户'), findsOneWidget);
    expect(find.text('退出登录'), findsOneWidget);

    await tester.tap(find.text('切换到测试账户'));
    await tester.pumpAndSettle();

    expect(auth.switchCalls, 1);
    expect(find.text('Chat page'), findsOneWidget);
  });

  testWidgets('名单外的普通用户：页面上没有任何与测试账户有关的行', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser()));

    expect(find.text('切换到测试账户'), findsNothing);
    expect(find.text('切回我的账户'), findsNothing);
    expect(find.text('清空测试数据'), findsNothing);
    expect(find.text('退出登录'), findsOneWidget);
    expect(find.text('系统日历权限'), findsOneWidget);
    expect(find.text('任务提醒'), findsOneWidget);
  });

  testWidgets('测试模式：账户分组是「切回我的账户」和「清空测试数据」，没有退出和注销', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser(isTest: true)));

    expect(find.text('切回我的账户'), findsOneWidget);
    expect(find.text('清空测试数据'), findsOneWidget);
    expect(find.text('切换到测试账户'), findsNothing);
    expect(find.text('退出登录'), findsNothing);
    expect(find.text('注销账户'), findsNothing);
  });

  testWidgets('测试模式：没有「系统日历权限」和「任务提醒」，换成一行说明', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser(isTest: true)));

    expect(find.text('系统日历权限'), findsNothing);
    expect(find.text('任务提醒'), findsNothing);
    expect(find.text('测试账户不写系统日历、不发通知'), findsOneWidget);
    expect(find.text('语言'), findsOneWidget);
  });

  testWidgets('点「切回我的账户」：调用切回并回到聊天页', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(isTest: true));
    await pumpSettings(tester, auth);

    await tester.tap(find.text('切回我的账户'));
    await tester.pumpAndSettle();

    expect(auth.backCalls, 1);
    expect(find.text('Chat page'), findsOneWidget);
  });

  testWidgets('点「清空测试数据」：先弹确认，取消不发请求，确认才清空', (tester) async {
    final auth = FakeAccountAuth(testAccountUser(isTest: true));
    await pumpSettings(tester, auth);

    await tester.tap(find.text('清空测试数据'));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsOneWidget);
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('取消')));
    await tester.pumpAndSettle();
    expect(auth.resetCalls, 0);

    await tester.tap(find.text('清空测试数据'));
    await tester.pumpAndSettle();
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('清空')));
    await tester.pumpAndSettle();
    expect(auth.resetCalls, 1);
    expect(find.text('测试数据已清空'), findsOneWidget);
  });

  testWidgets('测试模式但本机没有另存的令牌：显示「退出登录」，不显示「切回我的账户」', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser(isTest: true)), hasOwnerTokens: false);

    expect(find.text('退出登录'), findsOneWidget);
    expect(find.text('切回我的账户'), findsNothing);
    expect(find.text('清空测试数据'), findsOneWidget);
  });

  testWidgets('英文渲染：测试模式下「我的」页没有汉字（昵称除外）', (tester) async {
    await pumpSettings(tester, FakeAccountAuth(testAccountUser(isTest: true, nickname: 'Tester')), locale: testEn);

    expect(find.text('Back to my account'), findsOneWidget);
    expect(find.text('Clear test data'), findsOneWidget);
    expectNoCjk(tester, allow: {'简体中文'});
  });
}
