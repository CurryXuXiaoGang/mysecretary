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

AppUser _user({String? nickname = '小明', String assistantName = '小白'}) => AppUser(
      id: '1',
      nickname: nickname,
      assistantName: assistantName,
      timezone: 'Asia/Shanghai',
      voiceReplyEnabled: true,
      nightSummaryTime: '21:00:00',
      morningGreetingTime: '07:00:00',
      sleepStartTime: '23:00',
      sleepEndTime: '07:00',
      workStartTime: '09:00',
      workEndTime: '18:00',
    );

class _FakeAuth extends AuthNotifier {
  _FakeAuth(AppUser user) : super(onSignedOut: () async {}) {
    state = AuthState(user: user);
  }

  final saved = <Map<String, dynamic>>[];
  bool failNext = false;

  @override
  Future<void> updateSettings(Map<String, dynamic> settings) async {
    if (failNext) throw Exception('network');
    saved.add(settings);
    state = state.copyWith(
      user: state.user!.copyWith(
        nickname: settings['nickname'] as String?,
        assistantName: settings['assistantName'] as String?,
      ),
    );
  }
}

Future<_FakeAuth> _pump(WidgetTester tester, AppUser user) async {
  SharedPreferences.setMockInitialValues({});
  tester.view.physicalSize = const Size(800, 3200);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
  final auth = _FakeAuth(user);
  final router = GoRouter(
    initialLocation: '/settings',
    routes: [GoRoute(path: '/settings', builder: (_, __) => const SettingsPage())],
  );
  await tester.pumpWidget(ProviderScope(
    overrides: [
      authProvider.overrideWith((ref) => auth),
      billingApiProvider.overrideWithValue(FakeBillingApi()),
    ],
    child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
  ));
  await tester.pumpAndSettle();
  return auth;
}

Future<void> _typeAndSave(WidgetTester tester, String text) async {
  await tester.enterText(find.byKey(const Key('name-field')), text);
  await tester.tap(find.byKey(const Key('name-save')));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('点顶部的昵称改名：调用设置接口，成功后顶部立即显示新昵称', (tester) async {
    final auth = await _pump(tester, _user());
    expect(find.text('小明'), findsOneWidget);

    await tester.tap(find.byKey(const Key('settings-nickname')));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byKey(const Key('name-field'))).controller!.text, '小明');
    await _typeAndSave(tester, '小红');

    expect(auth.saved, [{'nickname': '小红'}]);
    expect(find.text('小红'), findsOneWidget);
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('老账号没有昵称：顶部显示「用户」，点开输入框为空，保存后显示新昵称', (tester) async {
    final auth = await _pump(tester, _user(nickname: null));
    expect(find.text('用户'), findsOneWidget);

    await tester.tap(find.byKey(const Key('settings-nickname')));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byKey(const Key('name-field'))).controller!.text, '');
    await _typeAndSave(tester, '小花');

    expect(auth.saved, [{'nickname': '小花'}]);
    expect(find.text('小花'), findsOneWidget);
    expect(find.text('用户'), findsNothing);
  });

  testWidgets('助手设置里的「秘书名字」显示当前名字，点开改名', (tester) async {
    final auth = await _pump(tester, _user(assistantName: '小白'));
    expect(find.text('秘书名字'), findsOneWidget);
    expect(find.text('小白'), findsOneWidget);

    await tester.tap(find.text('秘书名字'));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byKey(const Key('name-field'))).controller!.text, '小白');
    await _typeAndSave(tester, '阿福');

    expect(auth.saved, [{'assistantName': '阿福'}]);
    expect(find.text('阿福'), findsOneWidget);
  });

  testWidgets('输入不合格时不发请求，提示「请输入名字」，输入框保持打开', (tester) async {
    final auth = await _pump(tester, _user());
    await tester.tap(find.byKey(const Key('settings-nickname')));
    await tester.pumpAndSettle();

    await _typeAndSave(tester, '   ');

    expect(auth.saved, isEmpty);
    expect(find.text('请输入名字'), findsOneWidget);
    expect(find.byKey(const Key('name-field')), findsOneWidget);
  });

  testWidgets('保存失败：提示失败，顶部保持原来的昵称，输入框仍然打开', (tester) async {
    final auth = await _pump(tester, _user());
    auth.failNext = true;
    await tester.tap(find.byKey(const Key('settings-nickname')));
    await tester.pumpAndSettle();

    await _typeAndSave(tester, '小红');

    expect(find.text('保存失败，请稍后重试'), findsOneWidget);
    expect(find.byKey(const Key('name-field')), findsOneWidget);
    expect(auth.state.user!.nickname, '小明');
  });
}
