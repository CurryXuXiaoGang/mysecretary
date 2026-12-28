import 'support/fake_http.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/pages/login/forgot_password_page.dart';
import 'package:mysecretary/pages/login/login_page.dart';
import 'package:mysecretary/pages/login/register_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

const _user = AppUser(
  id: '1',
  timezone: 'Asia/Shanghai',
  voiceReplyEnabled: true,
  nightSummaryTime: '21:00:00',
  morningGreetingTime: '07:00:00',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
);

DioException _apiError(int status, Map<String, dynamic> body) {
  final options = RequestOptions(path: '/auth/x');
  return DioException(
    requestOptions: options,
    type: DioExceptionType.badResponse,
    response: Response(requestOptions: options, statusCode: status, data: body),
  );
}

class FakeAuthNotifier extends AuthNotifier {
  final calls = <String>[];
  bool loginSucceeds = true;
  String? termsVersion;
  Object? sendCodeError;
  Object? resetError;

  @override
  Future<bool> login(String email, String password, {String? code}) async {
    calls.add('login:$email:$password');
    if (!loginSucceeds) {
      state = const AuthState(error: '邮箱或密码错误');
      return false;
    }
    state = const AuthState(user: _user);
    return false;
  }

  @override
  Future<bool> register(String email, String code, String password, String nickname, String termsVersion) async {
    calls.add('register:$email:$code:$password:$nickname');
    this.termsVersion = termsVersion;
    state = AuthState(user: _user.copyWith(needsOnboarding: true));
    return true;
  }

  @override
  Future<int> sendCode(String email, String purpose) async {
    calls.add('sendCode:$email:$purpose');
    if (sendCodeError != null) throw sendCodeError!;
    return 60;
  }

  @override
  Future<void> resetPassword(String email, String code, String newPassword) async {
    calls.add('reset:$email:$code:$newPassword');
    if (resetError != null) throw resetError!;
  }
}

Widget _pages(FakeAuthNotifier auth, {String initial = '/login', Locale locale = testZh}) {
  final router = GoRouter(
    initialLocation: initial,
    routes: [
      GoRoute(path: '/login', builder: (_, __) => const LoginPage()),
      GoRoute(path: '/register', builder: (_, __) => const RegisterPage()),
      GoRoute(path: '/forgot-password', builder: (_, __) => const ForgotPasswordPage()),
      GoRoute(path: '/chat', builder: (_, __) => const Scaffold(body: Text('CHAT PAGE'))),
      GoRoute(path: '/onboarding', builder: (_, __) => const Scaffold(body: Text('ONBOARDING PAGE'))),
    ],
  );
  return ProviderScope(
    overrides: [authProvider.overrideWith((ref) => auth)],
    child: testMaterialAppRouter(routerConfig: router, locale: locale),
  );
}

void _tallScreen(WidgetTester tester) {
  tester.view.physicalSize = const Size(800, 1800);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
}

VoidCallback? _onPressed(WidgetTester tester, String key) {
  final finder = find.byKey(Key(key));
  final widget = tester.widget(finder);
  if (widget is ElevatedButton) return widget.onPressed;
  if (widget is TextButton) return widget.onPressed;
  // SendCodeButton 是自定义 widget，真正的按钮在它里面
  return tester.widget<TextButton>(find.descendant(of: finder, matching: find.byType(TextButton))).onPressed;
}

Future<void> _enter(WidgetTester tester, String key, String text) async {
  await tester.enterText(find.byKey(Key(key)), text);
  await tester.pump();
}

void main() {
  group('LoginPage', () {
    testWidgets('offers email + password sign-in only: no WeChat and no auto-login', (tester) async {
      _tallScreen(tester);
      await tester.pumpWidget(_pages(FakeAuthNotifier()));

      expect(find.byKey(const Key('login_email')), findsOneWidget);
      expect(find.byKey(const Key('login_password')), findsOneWidget);
      expect(find.text('注册新账号'), findsOneWidget);
      expect(find.text('忘记密码？'), findsOneWidget);
      expect(find.textContaining('微信'), findsNothing);
      expect(find.textContaining('自动登录'), findsNothing);
      expect(find.textContaining('测试'), findsNothing);
    });

    testWidgets('tapping login with a bad email or an empty password shows why and sends nothing', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth));
      expect(_onPressed(tester, 'login_submit'), isNotNull);

      await tester.tap(find.byKey(const Key('login_submit')));
      await tester.pump();
      expect(find.text('请输入正确的邮箱地址'), findsOneWidget);

      await _enter(tester, 'login_email', 'alice@example.com');
      await tester.tap(find.byKey(const Key('login_submit')));
      await tester.pump();
      expect(find.text('请输入密码'), findsOneWidget);
      expect(auth.calls, isEmpty);

      await _enter(tester, 'login_password', 'Passw0rd1');
      await tester.tap(find.byKey(const Key('login_submit')));
      await tester.pumpAndSettle();
      expect(auth.calls, ['login:alice@example.com:Passw0rd1']);
    });

    testWidgets('successful login sends the trimmed email and goes to /chat', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth));

      await _enter(tester, 'login_email', '  alice@example.com ');
      await _enter(tester, 'login_password', 'Passw0rd1');
      await tester.tap(find.byKey(const Key('login_submit')));
      await tester.pumpAndSettle();

      expect(auth.calls, ['login:alice@example.com:Passw0rd1']);
      expect(find.text('CHAT PAGE'), findsOneWidget);
    });

    testWidgets('failed login stays on the page and shows the server message', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier()..loginSucceeds = false;
      await tester.pumpWidget(_pages(auth));

      await _enter(tester, 'login_email', 'alice@example.com');
      await _enter(tester, 'login_password', 'wrong-Pass1');
      await tester.tap(find.byKey(const Key('login_submit')));
      await tester.pumpAndSettle();

      expect(find.text('邮箱或密码错误'), findsOneWidget);
      expect(find.byKey(const Key('login_submit')), findsOneWidget);
      expect(find.text('CHAT PAGE'), findsNothing);
    });

    testWidgets('links lead to the register and forgot-password pages', (tester) async {
      _tallScreen(tester);
      await tester.pumpWidget(_pages(FakeAuthNotifier()));

      await tester.tap(find.byKey(const Key('go_register')));
      await tester.pumpAndSettle();
      expect(find.text('注册账号'), findsOneWidget);

      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('go_forgot_password')));
      await tester.pumpAndSettle();
      expect(find.text('重置密码'), findsWidgets);
    });
  });

  group('RegisterPage', () {
    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
      SharedPreferences.setMockInitialValues({});
      ApiService().init(httpClientAdapter: FakeHttp()..body = const {'termsVersion': 'v1', 'privacyVersion': 'v1'});
    });
    testWidgets('without the agreement ticked, get-code and register stay tappable but only show a prompt', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/register'));

      await _enter(tester, 'register_email', 'alice@example.com');
      await _enter(tester, 'register_code', '123456');
      await _enter(tester, 'register_password', 'Passw0rd1');
      expect(_onPressed(tester, 'register_send_code'), isNotNull);
      expect(_onPressed(tester, 'register_submit'), isNotNull);

      await tester.tap(find.byKey(const Key('register_send_code')));
      await tester.pump();
      expect(find.text('请先勾选同意《用户协议》和《隐私政策》'), findsOneWidget);

      await tester.tap(find.byKey(const Key('register_submit')));
      await tester.pump();
      expect(find.text('请先勾选同意《用户协议》和《隐私政策》'), findsOneWidget);
      expect(auth.calls, isEmpty, reason: 'no request may be sent before the agreement is ticked');

      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('register_send_code')));
      await tester.pump();
      expect(auth.calls, ['sendCode:alice@example.com:register']);
    });

    testWidgets('get-code on the register page asks for a valid email once the agreement is ticked', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/register'));

      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('register_send_code')));
      await tester.pump();

      expect(find.text('请先输入正确的邮箱地址'), findsOneWidget);
      expect(auth.calls, isEmpty);
    });

    testWidgets('sending a code calls the register purpose and starts a 60 second countdown', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/register'));

      await _enter(tester, 'register_email', 'alice@example.com');
      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('register_send_code')));
      await tester.pump();

      expect(auth.calls, ['sendCode:alice@example.com:register']);
      expect(find.text('60s 后重发'), findsOneWidget);
      expect(_onPressed(tester, 'register_send_code'), isNull);

      await tester.pump(const Duration(seconds: 1));
      expect(find.text('59s 后重发'), findsOneWidget);

      await tester.pump(const Duration(seconds: 59));
      expect(find.text('获取验证码'), findsOneWidget);
      expect(_onPressed(tester, 'register_send_code'), isNotNull);
    });

    testWidgets('a 429 from the server starts the countdown from the seconds it reports', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier()
        ..sendCodeError = _apiError(429, {
          'statusCode': 429,
          'message': '发送太频繁，请 40 秒后再试',
          'retryAfterSeconds': 40,
        });
      await tester.pumpWidget(_pages(auth, initial: '/register'));

      await _enter(tester, 'register_email', 'alice@example.com');
      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('register_send_code')));
      await tester.pump();

      expect(find.text('40s 后重发'), findsOneWidget);
      expect(find.text('发送太频繁，请 40 秒后再试'), findsOneWidget);
      await tester.pump(const Duration(seconds: 40));
    });

    testWidgets('shows the password rule, and a weak password is rejected with the reason when submitting', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/register'));
      expect(find.text('8–64 位，需同时包含字母和数字'), findsOneWidget);

      await _enter(tester, 'register_email', 'alice@example.com');
      await _enter(tester, 'register_code', '123456');
      await _enter(tester, 'register_nickname', '小明');
      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();

      await _enter(tester, 'register_password', 'abc1234');
      expect(find.text('密码至少需要 8 位'), findsWidgets);
      await tester.tap(find.byKey(const Key('register_submit')));
      await tester.pump();
      expect(find.text('密码至少需要 8 位'), findsWidgets);

      await _enter(tester, 'register_password', 'abcdefghij');
      await tester.tap(find.byKey(const Key('register_submit')));
      await tester.pump();
      expect(find.text('密码需要同时包含字母和数字'), findsWidgets);
      expect(auth.calls, isEmpty);
    });

    testWidgets('a code that is not 6 digits is rejected with a prompt', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/register'));

      await _enter(tester, 'register_email', 'alice@example.com');
      await _enter(tester, 'register_code', '123');
      await _enter(tester, 'register_password', 'Passw0rd1');
      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('register_submit')));
      await tester.pump();

      expect(find.text('请输入邮箱收到的 6 位验证码'), findsOneWidget);
      expect(auth.calls, isEmpty);
    });

    testWidgets('submitting registers and goes to onboarding for a new account', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/register'));

      await _enter(tester, 'register_email', 'alice@example.com');
      await _enter(tester, 'register_code', '123456');
      await _enter(tester, 'register_nickname', '小明');
      await _enter(tester, 'register_password', 'Passw0rd1');
      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('register_submit')));
      await tester.pumpAndSettle();

      expect(auth.calls, ['register:alice@example.com:123456:Passw0rd1:小明']);
      expect(auth.termsVersion, 'v1');
      expect(find.text('ONBOARDING PAGE'), findsOneWidget);
    });

    testWidgets('empty or too-long nickname is rejected with a prompt and sends nothing', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/register'));
      await _enter(tester, 'register_email', 'alice@example.com');
      await _enter(tester, 'register_code', '123456');
      await _enter(tester, 'register_password', 'Passw0rd1');
      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();

      await _enter(tester, 'register_nickname', '   ');
      await tester.tap(find.byKey(const Key('register_submit')));
      await tester.pump();
      expect(find.text('请输入昵称'), findsOneWidget);

      await _enter(tester, 'register_nickname', 'x' * 21);
      await tester.tap(find.byKey(const Key('register_submit')));
      await tester.pump();
      expect(find.text('昵称最多 20 个字符'), findsOneWidget);
      expect(auth.calls, isEmpty);
    });

    testWidgets('get-code does not ask for a nickname', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/register'));
      await _enter(tester, 'register_email', 'alice@example.com');
      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();

      await tester.tap(find.byKey(const Key('register_send_code')));
      await tester.pump();

      expect(auth.calls, ['sendCode:alice@example.com:register']);
      expect(find.text('请输入昵称'), findsNothing);
      await tester.pump(const Duration(seconds: 60));
    });

    testWidgets('the nickname handed to register is trimmed', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/register'));
      await _enter(tester, 'register_email', 'alice@example.com');
      await _enter(tester, 'register_code', '123456');
      await _enter(tester, 'register_nickname', '  小明 ');
      await _enter(tester, 'register_password', 'Passw0rd1');
      await tester.tap(find.byKey(const Key('register_agree')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('register_submit')));
      await tester.pumpAndSettle();

      expect(auth.calls, ['register:alice@example.com:123456:Passw0rd1:小明']);
    });
  });

  group('ForgotPasswordPage', () {
    testWidgets('sends a reset code, resets the password, and returns to login', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/forgot-password'));

      await _enter(tester, 'forgot_email', 'alice@example.com');
      await tester.tap(find.byKey(const Key('forgot_send_code')));
      await tester.pump();
      expect(auth.calls, ['sendCode:alice@example.com:reset_password']);

      await _enter(tester, 'forgot_code', '654321');
      await _enter(tester, 'forgot_password', 'NewPassw0rd2');
      await tester.tap(find.byKey(const Key('forgot_submit')));
      await tester.pumpAndSettle();

      expect(auth.calls.last, 'reset:alice@example.com:654321:NewPassw0rd2');
      expect(find.byKey(const Key('login_submit')), findsOneWidget);
      expect(find.text('密码已重置，请用新密码登录'), findsOneWidget);
    });

    testWidgets('stays on the page and shows the server message when the code is wrong', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier()..resetError = _apiError(400, {'message': '验证码错误或已过期'});
      await tester.pumpWidget(_pages(auth, initial: '/forgot-password'));

      await _enter(tester, 'forgot_email', 'alice@example.com');
      await _enter(tester, 'forgot_code', '000000');
      await _enter(tester, 'forgot_password', 'NewPassw0rd2');
      await tester.tap(find.byKey(const Key('forgot_submit')));
      await tester.pumpAndSettle();

      expect(find.text('验证码错误或已过期'), findsOneWidget);
      expect(find.byKey(const Key('forgot_submit')), findsOneWidget);
    });
  });

  group('ForgotPasswordPage prompts', () {
    testWidgets('get-code and reset stay tappable, and tell the user what is missing instead of doing nothing', (tester) async {
      _tallScreen(tester);
      final auth = FakeAuthNotifier();
      await tester.pumpWidget(_pages(auth, initial: '/forgot-password'));
      expect(_onPressed(tester, 'forgot_send_code'), isNotNull);
      expect(_onPressed(tester, 'forgot_submit'), isNotNull);

      await tester.tap(find.byKey(const Key('forgot_send_code')));
      await tester.pump();
      expect(find.text('请先输入注册时使用的邮箱'), findsOneWidget);

      await tester.tap(find.byKey(const Key('forgot_submit')));
      await tester.pump();
      expect(find.text('请输入正确的邮箱地址'), findsOneWidget);
      expect(auth.calls, isEmpty);
    });
  });

  group('英文界面无汉字', () {
    for (final path in ['/login', '/register', '/forgot-password']) {
      testWidgets('英文界面下 $path 没有汉字', (tester) async {
        AppLanguage.current = 'en';
        addTearDown(() => AppLanguage.current = 'zh');
        _tallScreen(tester);
        await tester.pumpWidget(_pages(FakeAuthNotifier(), initial: path, locale: testEn));
        await tester.pump();
        expectNoCjk(tester);
      });
    }
  });

  group('router guard in the real app', () {
    Widget app(FakeAuthNotifier auth) => ProviderScope(
          overrides: [authProvider.overrideWith((ref) => auth), testLanguageOverride],
          child: const MySecretaryApp(),
        );

    testWidgets('logged-out users are sent to /login from the default /chat route', (tester) async {
      _tallScreen(tester);
      await tester.pumpWidget(app(FakeAuthNotifier()));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('login_submit')), findsOneWidget);
    });

    testWidgets('a logged-in user is sent to /login as soon as the session expires, without any navigation', (tester) async {
      SharedPreferences.setMockInitialValues({});
      _tallScreen(tester);
      final auth = FakeAuthNotifier()..state = const AuthState(user: _user);
      await tester.pumpWidget(ProviderScope(
        overrides: [authProvider.overrideWith((ref) => auth), testLanguageOverride],
        child: const MySecretaryApp(initialLocation: '/about'),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('login_submit')), findsNothing);

      auth.sessionExpired();
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('login_submit')), findsOneWidget);
    });

    testWidgets('logged-out users can still open register and forgot-password', (tester) async {
      _tallScreen(tester);
      await tester.pumpWidget(app(FakeAuthNotifier()));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('go_register')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('register_submit')), findsOneWidget);

      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('go_forgot_password')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('forgot_submit')), findsOneWidget);
    });
  });
}
