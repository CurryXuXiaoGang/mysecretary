import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

class _Auth extends AuthNotifier {
  _Auth(AppUser user) : super(onSignedOut: () async {}) {
    state = AuthState(user: user);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;
  late bool saved;

  Map<String, dynamic> profile({bool test = false}) =>
      {'id': '1', 'nickname': 'Tester', 'timezone': 'Asia/Shanghai', 'isTestAccount': test, 'usageStats': saved};

  Future<void> pumpSettings(WidgetTester tester, {bool test = false, Locale locale = testZh}) async {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    saved = true;
    http = FakeHttp()
      ..bodyOf = (o) {
        if (o.path == '/users/me/settings') saved = (o.data as Map)['usageStats'] as bool;
        return o.path == '/plugins' ? <Object>[] : profile();
      };
    ApiService().init(httpClientAdapter: http);
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => _Auth(AppUser.fromJson(profile(test: test)))),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform())),
      ],
      child: testMaterialApp(theme: AppTheme.light, home: const SettingsPage(), locale: locale),
    ));
    await tester.pumpAndSettle();
  }

  Finder tile(String title) => find.widgetWithText(SwitchListTile, title);
  bool on(WidgetTester tester) => tester.widget<SwitchListTile>(tile('使用数据统计')).value;

  testWidgets('在「系统」组最后，任务提醒下面，带说明，默认打开', (tester) async {
    await pumpSettings(tester);
    expect(find.descendant(of: tile('使用数据统计'), matching: find.text('记录用了哪些功能，不记内容')), findsOneWidget);
    expect(on(tester), isTrue);
    final y = tester.getTopLeft(tile('使用数据统计')).dy;
    expect(y, greaterThan(tester.getTopLeft(tile('任务提醒')).dy));
    expect(y, lessThan(tester.getTopLeft(find.text('关于')).dy));
  });

  testWidgets('点一下关掉并保存到账号，再点打开', (tester) async {
    await pumpSettings(tester);
    for (final value in [false, true]) {
      await tester.tap(tile('使用数据统计'));
      await tester.pumpAndSettle();
      expect(http.requests.lastWhere((r) => r.path == '/users/me/settings').data, {'usageStats': value});
      expect(on(tester), value);
    }
  });

  testWidgets('没保存上：开关不动，说明原因', (tester) async {
    await pumpSettings(tester);
    http.statusOf = (o) => o.path == '/users/me/settings' ? 500 : 200;
    http.bodyOf = (_) => {'message': '服务器开小差了'};
    await tester.tap(tile('使用数据统计'));
    await tester.pumpAndSettle();
    expect(on(tester), isTrue);
    expect(find.text('服务器开小差了'), findsOneWidget);
  });

  testWidgets('测试账户下不显示', (tester) async {
    await pumpSettings(tester, test: true);
    expect(tile('使用数据统计'), findsNothing);
    expect(find.text('测试账户不写系统日历、不发通知'), findsOneWidget);
  });

  testWidgets('英文文案', (tester) async {
    await pumpSettings(tester, locale: testEn);
    expect(tile('Usage statistics'), findsOneWidget);
    expect(find.text('Records which features you use, never what you write'), findsOneWidget);
  });
}
