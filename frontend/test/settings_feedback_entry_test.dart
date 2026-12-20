import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/l10n_host.dart';

class _LoggedInAuth extends AuthNotifier {
  _LoggedInAuth() {
    state = const AuthState(
      user: AppUser(
        id: '1',
        nickname: '小明',
        timezone: 'Asia/Shanghai',
        voiceReplyEnabled: true,
        nightSummaryTime: '21:00:00',
        morningGreetingTime: '07:00:00',
        sleepStartTime: '23:00',
        sleepEndTime: '07:00',
        workStartTime: '09:00',
        workEndTime: '18:00',
      ),
    );
  }
}

void main() {
  testWidgets('「我的」页「关于」块里有「意见反馈」，点击进入 /feedback', (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final router = GoRouter(
      initialLocation: '/settings',
      routes: [
        GoRoute(path: '/settings', builder: (_, __) => const SettingsPage()),
        GoRoute(path: '/feedback', builder: (_, __) => const Scaffold(body: Text('反馈页占位'))),
      ],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => _LoggedInAuth()),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();

    final section = tester.getTopLeft(find.text('关于')).dy;
    final entry = tester.getTopLeft(find.text('意见反馈')).dy;
    final aboutUs = tester.getTopLeft(find.text('关于我们')).dy;
    expect(section < entry && entry < aboutUs, isTrue, reason: '「意见反馈」在「关于」块里，排在「关于我们」前面');

    await tester.tap(find.text('意见反馈'));
    await tester.pumpAndSettle();
    expect(find.text('反馈页占位'), findsOneWidget);
  });
}
