import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/task_reminder/reminder_preference.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({ReminderPreference.key: true});
    FlutterSecureStorage.setMockInitialValues({});
  });

  test('退出登录后清除全部任务通知，登录态置空', () async {
    var cleared = 0;
    final auth = AuthNotifier(onSignedOut: () async {
      cleared++;
    });

    await auth.logout();

    expect(cleared, 1);
    expect(auth.state.isLoggedIn, isFalse);
  });

  // 在别处退出、注销以后：续期被拒才知道。[renewal] 是续期时登录服务怎么回
  Future<FakeReminderPlatform> callAfterTokenExpired({required int renewal}) async {
    final platform = FakeReminderPlatform();
    final scheduler = makeScheduler(platform);
    await scheduler.reschedule([makeTask(id: 'a'), makeTask(id: 'b', startTime: '16:00')]);
    await scheduler.syncPlugins([
      remindingPlugin('daily'),
      remindingPlugin('weekly', days: [1]),
    ]);
    platform.fire(platform.pending.keys.first);
    platform.fire(platform.repeating.keys.first);
    expect(platform.repeating.values.map((r) => r.weekly).toSet(), {true, false});

    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    final auth = AuthNotifier(onSignedOut: scheduler.clearAll);
    final http = FakeHttp()..statusOf = (options) => options.path.endsWith('/auth/refresh') ? renewal : 401;
    ApiService().init(httpClientAdapter: http, onSessionExpired: auth.sessionExpired);
    addTearDown(() => ApiService().init(httpClientAdapter: FakeHttp()));

    await expectLater(ApiService().getMe(), throwsA(anything));
    await scheduler.syncPlugins(); // 等排着队的清除做完
    return platform;
  }

  test('续期被拒（在别处退出或注销）：任务通知、每天和每周的插件提醒、已弹出的都清掉', () async {
    final platform = await callAfterTokenExpired(renewal: 401);

    expect(platform.pending, isEmpty);
    expect(platform.repeating, isEmpty);
    expect(platform.shown, isEmpty);
  });

  test('续期时服务端出错：登录还在，通知都留着', () async {
    final platform = await callAfterTokenExpired(renewal: 503);

    expect(platform.pending, hasLength(1));
    expect(platform.repeating, hasLength(2));
    expect(platform.shown, hasLength(2));
  });

  test('接上真实调度器：退出登录后任务和插件待发的、已弹出的都被清掉', () async {
    final platform = FakeReminderPlatform();
    final scheduler = makeScheduler(platform);
    await scheduler.reschedule([makeTask(id: 'a'), makeTask(id: 'b', startTime: '16:00')]);
    await scheduler.syncPlugins([remindingPlugin('u-1')]);
    platform.fire(platform.pending.keys.first);
    platform.fire(platform.repeating.keys.single);
    expect(platform.pending, hasLength(1));
    expect(platform.repeating, hasLength(1));
    expect(platform.shown, hasLength(2));

    await AuthNotifier(onSignedOut: scheduler.clearAll).logout();

    expect(platform.pending, isEmpty);
    expect(platform.repeating, isEmpty);
    expect(platform.shown, isEmpty);
  });

  Future<void> pumpSettings(WidgetTester tester, List<int> cleared, int deleteStatus) async {
    final http = FakeHttp()..statusOf = (options) => options.path.endsWith('/auth/account/delete') ? deleteStatus : 200;
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    ApiService().init(httpClientAdapter: http);
    addTearDown(() => ApiService().init(httpClientAdapter: FakeHttp()));
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(initialLocation: '/settings', routes: [
      GoRoute(path: '/settings', builder: (_, __) => const SettingsPage()),
      GoRoute(path: '/login', builder: (_, __) => const Scaffold(body: Text('登录页占位'))),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => LoggedInAuth(onSignedOut: () async => cleared.add(1))),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();
    await tester.tap(find.text('注销账户'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('确认注销'));
    await tester.pumpAndSettle();
  }

  testWidgets('注销账号成功：清除通知并回到登录页', (tester) async {
    final cleared = <int>[];
    await pumpSettings(tester, cleared, 200);

    expect(cleared, [1]);
    expect(find.text('登录页占位'), findsOneWidget);
  });

  testWidgets('注销账号失败：账号还在，不清除通知', (tester) async {
    final cleared = <int>[];
    await pumpSettings(tester, cleared, 500);

    expect(cleared, isEmpty);
    expect(find.text('注销失败，请稍后重试'), findsOneWidget);
  });
}
