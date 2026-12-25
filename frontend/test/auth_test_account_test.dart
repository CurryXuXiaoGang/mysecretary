import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';

Map<String, dynamic> profile({required bool isTest}) => {
      'id': isTest ? '99' : '1',
      'nickname': isTest ? '测试账户' : '小明',
      'timezone': 'Asia/Shanghai',
      'language': 'zh',
      'voiceReplyEnabled': true,
      'nightSummaryTime': '21:00:00',
      'morningGreetingTime': '07:00:00',
      'sleepStartTime': '23:00',
      'sleepEndTime': '07:00',
      'workStartTime': '09:00',
      'workEndTime': '18:00',
      'isTestAccount': isTest,
      'canUseTestAccount': !isTest,
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const storage = FlutterSecureStorage();
  late FakeHttp http;
  late ProviderContainer container;
  var failSwitch = false;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({'access_token': 'own-access', 'refresh_token': 'own-refresh'});
    TestMode.active = false;
    failSwitch = false;
    http = FakeHttp()
      ..statusOf = ((o) => failSwitch && o.path.endsWith('/test-account/switch') ? 403 : 200)
      ..bodyOf = (o) {
        if (o.path.endsWith('/test-account/switch')) {
          return {'user': profile(isTest: true)};
        }
        if (o.path.endsWith('/users/me')) return profile(isTest: o.headers['X-Test-Account'] == '1');
        if (o.path.endsWith('/chat/messages')) return <dynamic>[];
        return {'success': true};
      };
    ApiService().init(httpClientAdapter: http);
    container = ProviderContainer(overrides: [billingApiProvider.overrideWithValue(FakeBillingApi())]);
  });
  tearDown(() {
    container.dispose();
    TestMode.active = false;
  });

  AuthNotifier auth() => container.read(authProvider.notifier);
  List<Object> userScoped() => [
        container.read(chatProvider.notifier),
        container.read(calendarProvider.notifier),
        container.read(billingProvider.notifier),
        container.read(pluginsProvider.notifier),
      ];
  void expectAllRecreated(List<Object> before, List<Object> after) {
    for (var i = 0; i < before.length; i++) {
      expect(identical(before[i], after[i]), isFalse, reason: '用户相关的 Provider #$i 没有重新创建');
    }
  }
  List<String> requested() => http.requests.map((r) => '${r.method} ${r.path}').toList();

  test('切换到测试账户：记下测试模式、令牌不变，用户相关状态重新创建', () async {
    final before = userScoped();

    expect(await auth().switchToTestAccount(), isTrue);
    await pumpEventQueue();

    expect(container.read(authProvider).user?.isTestAccount, isTrue);
    expect(TestMode.active, isTrue);
    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await ApiService().isTestMode(), isTrue);
    expectAllRecreated(before, userScoped());
  });

  test('切换失败（服务端 403）：不进测试模式、状态不动', () async {
    failSwitch = true;
    final before = userScoped();

    expect(await auth().switchToTestAccount(), isFalse);

    expect(TestMode.active, isFalse);
    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await ApiService().isTestMode(), isFalse);
    for (var i = 0; i < before.length; i++) {
      expect(identical(before[i], userScoped()[i]), isTrue);
    }
  });

  test('切回我的账户：去掉记号，退出测试模式，加载的是我的资料', () async {
    await auth().switchToTestAccount();
    await pumpEventQueue();
    final before = userScoped();

    expect(await auth().switchBack(), isTrue);
    await pumpEventQueue();

    expect(TestMode.active, isFalse);
    expect(container.read(authProvider).user?.nickname, '小明');
    expect(await ApiService().isTestMode(), isFalse);
    expectAllRecreated(before, userScoped());
  });

  test('不在测试模式时切回返回 false，状态不动', () async {
    expect(await auth().switchBack(), isFalse);
    expect(TestMode.active, isFalse);
    expect(await storage.read(key: 'access_token'), 'own-access');
  });

  test('清空测试数据：调用接口、重新取资料、用户相关状态重新创建（含聊天）', () async {
    await auth().switchToTestAccount();
    await pumpEventQueue();
    http.requests.clear();
    final before = userScoped();

    await auth().resetTestData();
    await pumpEventQueue();

    expect(requested(), containsAll(['POST /test-account/reset', 'GET /users/me']));
    expectAllRecreated(before, userScoped());
  });

  test('聊天里的清空工具成功之后：聊天已经刷新过，不再重建聊天，其余重新创建', () async {
    await auth().switchToTestAccount();
    await pumpEventQueue();
    final before = userScoped();

    await auth().afterTestDataReset();
    await pumpEventQueue();

    final after = userScoped();
    expect(identical(before[0], after[0]), isTrue, reason: '聊天不该被重建');
    for (var i = 1; i < before.length; i++) {
      expect(identical(before[i], after[i]), isFalse);
    }
  });

  test('测试会话失效（ApiService 已把我的令牌换回来）：退出测试模式，重新加载我的资料', () async {
    TestMode.active = true;

    auth().testSessionLost();
    await pumpEventQueue();

    expect(TestMode.active, isFalse);
    expect(container.read(authProvider).user?.nickname, '小明');
  });

  test('启动时本机记着测试模式：恢复登录态后仍在测试账户', () async {
    await storage.write(key: 'test_mode', value: '1');

    await auth().checkAuth();

    expect(TestMode.active, isTrue);
    expect(container.read(authProvider).user?.isTestAccount, isTrue);
  });

  test('退出登录会关掉测试模式', () async {
    TestMode.active = true;
    await auth().logout();
    expect(TestMode.active, isFalse);
  });

  // 追加：切换动作不动通知（onSignedOut 不被调用）
  test('切换和切回不调用 onSignedOut，logout 才调用', () async {
    var cleared = 0;
    final notifier = AuthNotifier(
      onSignedOut: () async { cleared++; },
      onAccountChanged: (_) {},
    );
    // 切换到测试账户
    await notifier.switchToTestAccount();
    await pumpEventQueue();
    expect(cleared, 0);
    // 切回我的账户
    await notifier.switchBack();
    await pumpEventQueue();
    expect(cleared, 0);
    // 退出登录
    await notifier.logout();
    expect(cleared, 1);
  });
}
