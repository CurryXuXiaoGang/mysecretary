import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/english_render.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

void main() {
  late FakeReminderPlatform platform;
  late FakeReminderPermissions permissions;

  setUp(() {
    platform = FakeReminderPlatform();
    permissions = FakeReminderPermissions();
  });

  Future<void> pumpSettings(
    WidgetTester tester, {
    Map<String, Object> prefs = const {},
    bool supported = true,
    Locale locale = testZh,
  }) async {
    SharedPreferences.setMockInitialValues(prefs);
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(
      initialLocation: '/settings',
      routes: [GoRoute(path: '/settings', builder: (_, __) => const SettingsPage())],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => LoggedInAuth()),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
        taskReminderSchedulerProvider
            .overrideWithValue(makeScheduler(platform, permissions: permissions, supported: supported)),
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router, locale: locale),
    ));
    await tester.pumpAndSettle();
  }

  Finder reminderTile() => find.widgetWithText(SwitchListTile, '任务提醒');
  bool reminderOn(WidgetTester tester) => tester.widget<SwitchListTile>(reminderTile()).value;

  testWidgets('打开开关并在系统弹窗里允许：开关打开，设置写进本设备', (tester) async {
    permissions
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.granted;
    await pumpSettings(tester);

    await tester.tap(reminderTile());
    await tester.pumpAndSettle();

    expect(reminderOn(tester), isTrue);
    expect(await const ReminderPreference().isEnabled(), isTrue);
  });

  testWidgets('用户在系统弹窗里拒绝：开关保持关闭并提示', (tester) async {
    permissions
      ..access = NotificationAccess.denied
      ..requestResult = NotificationAccess.denied;
    await pumpSettings(tester);

    await tester.tap(reminderTile());
    await tester.pumpAndSettle();

    expect(reminderOn(tester), isFalse);
    expect(find.text('未授予通知权限，任务提醒未开启'), findsOneWidget);
  });

  testWidgets('已选「不再询问」：不再弹系统窗口，给出说明并能跳转系统设置', (tester) async {
    permissions.access = NotificationAccess.permanentlyDenied;
    await pumpSettings(tester);

    await tester.tap(reminderTile());
    await tester.pumpAndSettle();

    expect(permissions.requestCalls, 0);
    expect(find.text('需要通知权限才能在任务开始时提醒你，请到系统设置里开启'), findsOneWidget);
    expect(reminderOn(tester), isFalse);
    await tester.tap(find.text('去设置'));
    await tester.pumpAndSettle();
    expect(permissions.openNotificationSettingsCalls, 1);
  });

  testWidgets('开关已开但通知权限后来被关：显示「通知权限已关闭」并能跳转', (tester) async {
    permissions.access = NotificationAccess.denied;
    await pumpSettings(tester, prefs: {ReminderPreference.key: true});

    expect(find.text('通知权限已关闭'), findsOneWidget);
    await tester.tap(find.text('去系统设置'));
    await tester.pumpAndSettle();
    expect(permissions.openNotificationSettingsCalls, 1);
  });

  testWidgets('精确闹钟不可用：显示提示和跳转，授予后回到前台提示消失', (tester) async {
    platform.exactAvailable = false;
    await pumpSettings(tester, prefs: {ReminderPreference.key: true});

    expect(find.text('精确提醒未开启，通知可能晚几分钟'), findsOneWidget);
    await tester.tap(find.text('去开启精确提醒'));
    await tester.pumpAndSettle();
    expect(permissions.openExactAlarmSettingsCalls, 1);

    platform.exactAvailable = true;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();

    expect(find.text('精确提醒未开启，通知可能晚几分钟'), findsNothing);
  });

  testWidgets('关闭开关：待发通知全部清除', (tester) async {
    await pumpSettings(tester, prefs: {ReminderPreference.key: true});
    platform.pending[99] = ScheduledReminder(id: 99, title: '开会', at: DateTime(2030), taskId: 'x', exact: true);

    await tester.tap(reminderTile());
    await tester.pumpAndSettle();

    expect(reminderOn(tester), isFalse);
    expect(platform.pending, isEmpty);
  });

  testWidgets('不支持的平台（iOS）：没有任务提醒这一行', (tester) async {
    await pumpSettings(tester, supported: false);

    expect(find.text('任务提醒'), findsNothing);
  });

  testWidgets('老用户（从未设置过开关）打开「我的」页：开关为关，不申请任何权限', (tester) async {
    permissions.access = NotificationAccess.denied;
    await pumpSettings(tester);

    expect(reminderOn(tester), isFalse);
    expect(permissions.requestCalls, 0);
  });

  testWidgets('英文界面下"我的"页没有汉字', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await pumpSettings(tester, locale: testEn);
    expectNoCjk(tester, allow: {testUser.nickname!, '简体中文'});
    expect(find.text('Account'), findsOneWidget);
    expect(find.text('Log out'), findsWidgets);
  });
}
