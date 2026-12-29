import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/services/analytics/usage.dart';
import 'package:mysecretary/services/analytics/usage_events.dart';
import 'package:mysecretary/services/analytics/usage_setup.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';

/// 真的登录状态、真的请求层，只有网络是假的
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;
  late ProviderContainer container;
  late SharedPreferences prefs;
  late String me; // 令牌现在对应哪个账号
  late bool usageStats;
  late Map<String, int> status;
  var sessionExpired = 0;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({'access_token': 'access-1', 'refresh_token': 'refresh-1'});
    prefs = await SharedPreferences.getInstance();
    TestMode.active = false;
    me = '1';
    usageStats = true;
    status = {};
    sessionExpired = 0;
    http = FakeHttp()
      ..statusOf = ((o) => status[o.path] ?? 200)
      ..bodyOf = (o) {
        final test = o.headers['X-Test-Account'] == '1' || o.path == '/test-account/switch';
        final user = {'id': test ? '99' : me, 'timezone': 'Asia/Shanghai', 'isTestAccount': test, 'usageStats': usageStats};
        if (o.path == '/users/me/settings') usageStats = (o.data as Map)['usageStats'] as bool? ?? usageStats;
        return switch (o.path) {
          '/users/me' => user,
          '/test-account/switch' => {'user': user},
          '/auth/login' => {'accessToken': 'access-$me', 'refreshToken': 'refresh-$me'},
          '/chat/messages' => <Object>[],
          _ => <String, Object>{},
        };
      };
    ApiService().init(httpClientAdapter: http, onSessionExpired: () => sessionExpired++);
    container = ProviderContainer(overrides: [
      billingApiProvider.overrideWithValue(FakeBillingApi()),
      authProvider.overrideWith((ref) => AuthNotifier(onSignedOut: () async {})),
    ]);
  });
  tearDown(() {
    Usage.tracker?.dispose();
    Usage.tracker = null;
    container.dispose();
    TestMode.active = false;
  });

  Future<void> start() async {
    await startUsage('android');
    followUsageAccount(container);
  }

  AuthNotifier auth() => container.read(authProvider.notifier);
  Future<List<String>> stored(String account) async {
    await pumpEventQueue();
    return [
      for (final s in prefs.getStringList('usage_queue_$account') ?? <String>[]) (jsonDecode(s) as Map)['name'] as String,
    ];
  }
  Iterable<RequestOptions> uploads() => http.requests.where((r) => r.path == '/events');
  List<String> uploaded(RequestOptions r) =>
      [for (final e in (jsonDecode(r.data as String) as Map)['events'] as List) (e as Map)['name'] as String];
  void copy() => Usage.record(UsageEvent.textCopied, {'what': 'message'});

  test('调试版：不记界面事件，业务请求只带 X-Usage: off', () async {
    await startUsage(null);
    followUsageAccount(container);
    await auth().checkAuth();
    copy();
    expect(Usage.tracker, isNull);
    expect(await stored('1'), isEmpty);
    final headers = http.requests.first.headers;
    expect(headers['X-Usage'], 'off');
    expect(headers.keys.where((k) => RegExp('session|platform|version', caseSensitive: false).hasMatch(k)), isEmpty);
  });

  test('发布版：业务请求带会话和平台，不带 X-Usage', () async {
    await start();
    await auth().checkAuth();
    final headers = http.requests.first.headers;
    expect(headers['X-Session-Id'], Usage.tracker!.headers['X-Session-Id']);
    expect(headers['X-Client-Platform'], 'android');
    expect(headers.containsKey('X-Usage'), isFalse);
  });

  test('启动时登录着：「打开」记到这个账号', () async {
    await start();
    Usage.tracker!.opened();
    await auth().checkAuth();
    expect(await stored('1'), ['app_open']);
  });

  test('退出登录：剩下的用自己的令牌发掉再清空，下一个登录的人不会带上', () async {
    await start();
    await auth().checkAuth();
    copy();
    await auth().logout();
    await pumpEventQueue();
    expect(uploaded(uploads().single), ['text_copied', 'signed_out']);
    expect(uploads().single.headers['Authorization'], 'Bearer access-1');
    expect(await stored('1'), isEmpty);

    me = '2';
    expect(await auth().login('b@example.com', 'x'), isTrue);
    Usage.record(UsageEvent.replySpoken);
    await Usage.tracker!.send();
    expect(uploaded(uploads().last), ['reply_spoken']);
    expect(uploads().last.headers['Authorization'], 'Bearer access-2');
  });

  test('在测试账户里退出登录：本机所有账号没发出的都清掉', () async {
    await start();
    await auth().checkAuth();
    copy();
    Usage.tracker!.permission('microphone', true);
    expect(await auth().switchToTestAccount(), isTrue);
    expect(await stored('1'), isNotEmpty);
    await auth().logout();
    expect(await stored('1'), isEmpty);
    expect(prefs.getKeys().where((k) => k.startsWith('usage_')), isEmpty);
  });

  test('续期被拒（账号可能已在别处注销）：本机记录和权限结果都清掉，重新登录照常记', () async {
    ApiService().init(httpClientAdapter: http, onSessionExpired: () => auth().sessionExpired());
    await start();
    await auth().checkAuth();
    copy();
    Usage.tracker!.permission('microphone', true);
    expect(await stored('1'), ['text_copied', 'permission_result']);
    expect(prefs.getStringList('usage_permissions_1'), isNotNull);

    status['/users/me'] = 401;
    status['/auth/refresh'] = 401;
    await auth().refreshProfile();
    await pumpEventQueue();
    expect(container.read(authProvider).isLoggedIn, isFalse);
    expect(prefs.getKeys().where((k) => k.startsWith('usage_')), isEmpty);
    copy(); // 登录页上的不记
    expect(await stored('1'), isEmpty);

    status.clear();
    expect(await auth().login('a@example.com', 'x'), isTrue);
    Usage.tracker!.permission('microphone', true);
    copy();
    expect(await stored('1'), ['permission_result', 'text_copied']);
  });

  test('续期时服务端出错：不算失效，记录留着', () async {
    ApiService().init(httpClientAdapter: http, onSessionExpired: () => auth().sessionExpired());
    await start();
    await auth().checkAuth();
    copy();
    status['/users/me'] = 401;
    status['/auth/refresh'] = 500;
    await auth().refreshProfile();
    expect(container.read(authProvider).isLoggedIn, isTrue);
    expect(await stored('1'), ['text_copied']);
  });

  test('关掉开关：马上不记、清掉没发的；改别的设置不会又打开', () async {
    await start();
    await auth().checkAuth();
    copy();
    await auth().updateSettings({'usageStats': false});
    expect(container.read(authProvider).user!.usageStats, isFalse);
    expect(await stored('1'), isEmpty);

    final seen = <bool>[];
    container.listen(authProvider, (_, next) => seen.add(next.user!.usageStats));
    await auth().updateSettings({'voiceReplyEnabled': false});
    expect(seen, isNotEmpty);
    expect(seen, everyElement(isFalse), reason: '保存途中也不能短暂变回打开');
    copy();
    expect(await stored('1'), isEmpty);

    await auth().updateSettings({'usageStats': true});
    copy();
    expect(await stored('1'), ['text_copied']);
  });

  test('进测试账户：不记；切回来继续记，自己之前的还在', () async {
    await start();
    await auth().checkAuth();
    copy();
    expect(await auth().switchToTestAccount(), isTrue);
    copy();
    expect(await stored('99'), isEmpty);
    expect(await stored('1'), ['text_copied']);
    expect(await auth().switchBack(), isTrue);
    copy();
    expect(await stored('1'), ['text_copied', 'text_copied']);
  });

  test('上报时令牌过期：不续期、不把用户带回登录页，记录留着', () async {
    await start();
    await auth().checkAuth();
    copy();
    status['/events'] = 401;
    status['/auth/refresh'] = 401;
    await Usage.tracker!.send();
    expect(http.requests.where((r) => r.path == '/auth/refresh'), isEmpty);
    expect(sessionExpired, 0);
    expect(container.read(authProvider).isLoggedIn, isTrue);
    expect(await stored('1'), ['text_copied']);
  });

  test('聊天请求带在哪里说的和是不是语音', () async {
    await ApiService().sendMessage('你好').drain<void>();
    expect(http.requests.last.data, {'content': '你好', 'inputType': 1, 'entry': 'chat'});
    await ApiService().sendMessage('你好', inputType: 2, entry: 'task_inline').drain<void>();
    expect(http.requests.last.data, {'content': '你好', 'inputType': 2, 'entry': 'task_inline'});
  });

  test('资料里没有开关（旧后端）按打开算', () {
    AppUser user(Map<String, dynamic> extra) => AppUser.fromJson({'id': '1', ...extra});
    expect(user({}).usageStats, isTrue);
    expect(user({'usageStats': false}).copyWith(nickname: 'a').usageStats, isFalse);
  });
}
