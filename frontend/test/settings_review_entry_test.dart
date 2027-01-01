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
  testWidgets('「我的」页点数卡片下面有「日程」分组和「目标与复盘」，点击进入 /review', (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final router = GoRouter(
      initialLocation: '/settings',
      routes: [
        GoRoute(path: '/settings', builder: (_, __) => const SettingsPage()),
        GoRoute(path: '/review', builder: (_, __) => const Scaffold(body: Text('复盘页占位'))),
      ],
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => _LoggedInAuth()),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();

    double top(String text) => tester.getTopLeft(find.text(text)).dy;
    expect(find.text('定目标，看完成情况'), findsOneWidget);
    expect([top('充值'), top('日程'), top('目标与复盘'), top('助手设置')], orderedEquals([top('充值'), top('日程'), top('目标与复盘'), top('助手设置')]..sort()));

    await tester.tap(find.text('目标与复盘'));
    await tester.pumpAndSettle();
    expect(find.text('复盘页占位'), findsOneWidget);
  });
}
