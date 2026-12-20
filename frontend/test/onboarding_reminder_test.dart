import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/onboarding/onboarding_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

void main() {
  late FakeReminderPlatform platform;
  late FakeReminderPermissions permissions;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    platform = FakeReminderPlatform();
    permissions = FakeReminderPermissions()
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.granted;
  });

  Future<void> pumpToPermissionStep(WidgetTester tester, {bool supported = true, Locale locale = testZh}) async {
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(initialLocation: '/onboarding', routes: [
      GoRoute(path: '/onboarding', builder: (_, __) => const OnboardingPage()),
      GoRoute(path: '/chat', builder: (_, __) => const Scaffold(body: Text('聊天页占位'))),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => LoggedInAuth()),
        taskReminderSchedulerProvider
            .overrideWithValue(makeScheduler(platform, permissions: permissions, supported: supported)),
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router, locale: locale),
    ));
    await tester.pumpAndSettle();
    for (var i = 0; i < 3; i++) {
      await tester.tap(find.text(locale == testEn ? 'Next' : '下一步'));
      await tester.pumpAndSettle();
    }
  }

  testWidgets('点「开启任务提醒」并在系统弹窗里允许：按钮变为已开启，开关自动打开', (tester) async {
    await pumpToPermissionStep(tester);
    expect(find.text('开启任务提醒'), findsOneWidget);

    await tester.tap(find.byKey(const Key('enable-reminder')));
    await tester.pumpAndSettle();

    expect(find.text('已开启 ✓'), findsOneWidget);
    expect(await const ReminderPreference().isEnabled(), isTrue);
  });

  testWidgets('在系统弹窗里拒绝：提示未授予，开关保持关闭', (tester) async {
    permissions.requestResult = NotificationAccess.denied;
    await pumpToPermissionStep(tester);

    await tester.tap(find.byKey(const Key('enable-reminder')));
    await tester.pumpAndSettle();

    expect(find.text('未授予通知权限，任务提醒未开启'), findsOneWidget);
    expect(find.text('开启任务提醒'), findsOneWidget);
    expect(await const ReminderPreference().isEnabled(), isFalse);
  });

  testWidgets('跳过授权也能完成引导，开关保持关闭', (tester) async {
    await pumpToPermissionStep(tester);

    await tester.tap(find.text('完成设置'));
    await tester.pumpAndSettle();

    expect(find.text('聊天页占位'), findsOneWidget);
    expect(await const ReminderPreference().isEnabled(), isFalse);
    expect(permissions.requestCalls, 0);
  });

  testWidgets('精确闹钟不可用：卡片上多一句说明和跳转按钮', (tester) async {
    platform.exactAvailable = false;
    await pumpToPermissionStep(tester);

    await tester.tap(find.byKey(const Key('enable-reminder')));
    await tester.pumpAndSettle();

    expect(find.text('精确提醒未开启，通知可能晚几分钟'), findsOneWidget);
    await tester.tap(find.text('去开启精确提醒'));
    await tester.pumpAndSettle();
    expect(permissions.openExactAlarmSettingsCalls, 1);
  });

  testWidgets('不支持的平台（iOS）：不渲染任务提醒卡片', (tester) async {
    await pumpToPermissionStep(tester, supported: false);

    expect(find.text('任务提醒'), findsNothing);
    expect(find.byKey(const Key('enable-reminder')), findsNothing);
  });

  testWidgets('英文界面下引导页（权限步骤）没有汉字', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await pumpToPermissionStep(tester, locale: testEn);
    expectNoCjk(tester);
    expect(find.text('Task reminders'), findsOneWidget);
  });
}
