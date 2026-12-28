import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/login/login_page.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _codeField = Key('login_mfa_code');
const _hint = '请输入验证器里的 6 位验证码';
// 服务端给旧版 App 的提示，新版不该照搬
const _oldAppMessage = '请把验证器里的 6 位验证码直接接在密码后面';

const _profile = {
  'id': '1',
  'timezone': 'Asia/Shanghai',
  'language': 'zh',
  'voiceReplyEnabled': true,
  'nightSummaryTime': '21:00:00',
  'morningGreetingTime': '07:00:00',
  'sleepStartTime': '23:00',
  'sleepEndTime': '07:00',
  'workStartTime': '09:00',
  'workEndTime': '18:00',
};

void main() {
  late FakeHttp http;
  // 按顺序给登录接口的回复
  late List<(int, Map<String, dynamic>)> replies;

  const required = (401, {'statusCode': 401, 'message': _oldAppMessage, 'mfaRequired': true});
  const ok = (200, {'accessToken': 'a', 'refreshToken': 'r'});

  setUp(() {
    // 登录成功后要问手机时区；测试环境没有这个通道，不接就一直等
    TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('com.example.mysecretary/speech'), (_) async => 'Asia/Shanghai');
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    var status = 200;
    Map<String, dynamic> body = {};
    http = FakeHttp()
      ..bodyOf = (o) {
        if (o.path.endsWith('/auth/login')) {
          (status, body) = replies.removeAt(0);
          return body;
        }
        status = 200;
        return _profile;
      }
      ..statusOf = (_) => status;
    ApiService().init(httpClientAdapter: http);
  });

  List<Object?> loginBodies() =>
      [for (final r in http.requests) if (r.path.endsWith('/auth/login')) r.data];

  Future<void> open(WidgetTester tester) async {
    tester.view.physicalSize = const Size(800, 1800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(initialLocation: '/login', routes: [
      GoRoute(path: '/login', builder: (_, __) => const LoginPage()),
      GoRoute(path: '/chat', builder: (_, __) => const Scaffold(body: Text('CHAT PAGE'))),
    ]);
    await tester.pumpWidget(ProviderScope(child: testMaterialAppRouter(routerConfig: router)));
  }

  Future<void> enter(WidgetTester tester, Key key, String text) async {
    await tester.enterText(find.byKey(key), text);
    await tester.pump();
  }

  Future<void> submit(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('login_submit')));
    await tester.pumpAndSettle();
  }

  Future<void> signIn(WidgetTester tester) async {
    await enter(tester, const Key('login_email'), 'alice@example.com');
    await enter(tester, const Key('login_password'), 'Passw0rd1');
    await submit(tester);
  }

  TextEditingController codeController(WidgetTester tester) =>
      tester.widget<TextField>(find.byKey(_codeField)).controller!;

  testWidgets('mfaRequired shows the code box, and the code is sent with the next submit', (tester) async {
    replies = [required, ok];
    await open(tester);
    expect(find.byKey(_codeField), findsNothing);

    await signIn(tester);
    expect(find.byKey(_codeField), findsOneWidget);
    expect(find.text(_hint), findsOneWidget);
    expect(find.text(_oldAppMessage), findsNothing);

    await enter(tester, _codeField, '123 4567');
    expect(codeController(tester).text, '123456');
    await submit(tester);

    expect(loginBodies(), [
      {'email': 'alice@example.com', 'password': 'Passw0rd1'},
      {'email': 'alice@example.com', 'password': 'Passw0rd1', 'code': '123456'},
    ]);
    expect(find.text('CHAT PAGE'), findsOneWidget);
  });

  testWidgets('a rejected code shows the server message and typing replaces it', (tester) async {
    replies = [
      required,
      (401, {'statusCode': 401, 'message': '验证码错误或已用过', 'mfaRequired': true}),
    ];
    await open(tester);
    await signIn(tester);
    await enter(tester, _codeField, '000000');
    await submit(tester);

    expect(find.text('验证码错误或已用过'), findsOneWidget);
    expect(codeController(tester).text, '000000');
    expect(codeController(tester).selection, const TextSelection(baseOffset: 0, extentOffset: 6));
  });

  testWidgets('a short code is not sent', (tester) async {
    replies = [required];
    await open(tester);
    await signIn(tester);
    await enter(tester, _codeField, '123');
    await submit(tester);

    expect(loginBodies(), hasLength(1));
    expect(find.text(_hint), findsWidgets);
  });

  testWidgets('changing the email puts the code box away and drops the code', (tester) async {
    replies = [required, ok];
    await open(tester);
    await signIn(tester);
    await enter(tester, _codeField, '123456');
    await enter(tester, const Key('login_email'), 'bob@example.com');
    expect(find.byKey(_codeField), findsNothing);

    await submit(tester);
    expect(loginBodies().last, {'email': 'bob@example.com', 'password': 'Passw0rd1'});
  });

  testWidgets('a plain 401 never shows the code box, whatever the message says', (tester) async {
    replies = [
      (401, {'statusCode': 401, 'message': '请输入两步验证码'}),
    ];
    await open(tester);
    await signIn(tester);

    expect(find.text('请输入两步验证码'), findsOneWidget);
    expect(find.byKey(_codeField), findsNothing);
  });

  for (final (seconds, wait) in [
    (40, '（约 40 秒后可重试）'),
    (61, '（约 2 分钟后可重试）'),
    (18000, '（约 5 小时后可重试）'),
    (3601, '（约 1 小时 1 分钟后可重试）'),
  ]) {
    testWidgets('a 429 says how long to wait: $seconds s', (tester) async {
      replies = [
        required,
        (429, {'statusCode': 429, 'message': '验证码错误次数过多', 'retryAfterSeconds': seconds}),
      ];
      await open(tester);
      await signIn(tester);
      await enter(tester, _codeField, '123456');
      await submit(tester);

      expect(find.text('验证码错误次数过多$wait'), findsOneWidget);
      expect(codeController(tester).text, '123456');
    });
  }
}
