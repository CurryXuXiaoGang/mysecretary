import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/login/login_page.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:mysecretary/widgets/main_scaffold.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

class _LoggedOutAuth extends AuthNotifier {}

class _RecordingAuth extends LoggedInAuth {
  final settingsCalls = <Map<String, dynamic>>[];

  @override
  Future<void> updateSettings(Map<String, dynamic> settings) async => settingsCalls.add(settings);
}

GoRouter _router(String path, Widget page) =>
    GoRouter(initialLocation: path, routes: [GoRoute(path: path, builder: (_, __) => page)]);

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
  });
  tearDown(() => AppLanguage.current = 'zh');

  testWidgets('登录页切换语言：已填的邮箱保留，入口显示当前语言的自称', (tester) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((ref) => _LoggedOutAuth()), testLanguageOverride],
      child: testReactiveApp(routerConfig: _router('/login', const LoginPage()), theme: AppTheme.light),
    ));
    await tester.enterText(find.byKey(const Key('login_email')), 'a@example.com');

    await tester.tap(find.byKey(const Key('login_language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language_option_en')));
    await tester.pumpAndSettle();

    expect(AppLanguage.current, 'en');
    expect(find.text('a@example.com'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('login_language')), matching: find.text('English')), findsOneWidget);
  });

  testWidgets('选项的自称不随当前语言变化', (tester) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((ref) => _LoggedOutAuth()), testLanguageOverride],
      child: testReactiveApp(routerConfig: _router('/login', const LoginPage()), theme: AppTheme.light),
    ));
    await tester.tap(find.byKey(const Key('login_language')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language_option_en')));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('login_language')));
    await tester.pumpAndSettle();

    expect(find.text('简体中文'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('language_option_en')), matching: find.text('English')), findsOneWidget);
    expect(find.text('Choose language'), findsOneWidget);
  });

  testWidgets('"我的"页切换语言：同步到服务端', (tester) async {
    final auth = _RecordingAuth();
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => auth),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform(), permissions: FakeReminderPermissions(), supported: false)),
      ],
      child: testReactiveApp(routerConfig: _router('/settings', const SettingsPage()), theme: AppTheme.light),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('语言'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('language_option_en')));
    await tester.pumpAndSettle();

    expect(auth.settingsCalls, contains(equals({'accountLanguage': 'en'})));
    expect(find.text('Language'), findsOneWidget);
  });

  testWidgets('切换语言后底部标签立即变化，页面位置不变', (tester) async {
    final router = GoRouter(initialLocation: '/chat', routes: [
      ShellRoute(
        builder: (_, __, child) => MainScaffold(child: child),
        routes: [GoRoute(path: '/chat', builder: (_, __) => const SizedBox())],
      ),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [testLanguageOverride],
      child: testReactiveApp(routerConfig: router, theme: AppTheme.light),
    ));
    expect(find.text('聊天'), findsOneWidget);
    expect(find.text('日历'), findsOneWidget);
    expect(find.text('我的'), findsOneWidget);

    final container = ProviderScope.containerOf(tester.element(find.byType(MainScaffold)));
    await container.read(languageProvider.notifier).choose('en');
    await tester.pumpAndSettle();

    expect(find.text('Chat'), findsOneWidget);
    expect(find.text('Calendar'), findsOneWidget);
    expect(find.text('Me'), findsOneWidget);
    expect(router.routeInformationProvider.value.uri.path, '/chat');
  });
}
