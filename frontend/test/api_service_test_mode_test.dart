import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';

class _Server implements HttpClientAdapter {
  final expired = <String>{};
  bool refreshRejected = false;
  bool switchRejected = false;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    ResponseBody json(int status, Object body) => ResponseBody.fromString(
          jsonEncode(body),
          status,
          headers: {Headers.contentTypeHeader: ['application/json']},
        );
    if (options.path.endsWith('/auth/refresh')) {
      return refreshRejected ? json(401, {'message': '过期'}) : json(200, {'accessToken': 'new-access', 'refreshToken': 'new-refresh'});
    }
    if (options.path.endsWith('/test-account/switch') && switchRejected) {
      return json(403, {'message': '不在名单内'});
    }
    final auth = options.headers['Authorization'] as String?;
    if (auth == null || expired.contains(auth.replaceFirst('Bearer ', ''))) return json(401, {'message': 'Unauthorized'});
    return json(200, {'id': '1'});
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const storage = FlutterSecureStorage();
  late _Server server;
  var sessionExpiredCalls = 0;
  var testSessionLostCalls = 0;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'own-access', 'refresh_token': 'own-refresh'});
    server = _Server();
    sessionExpiredCalls = 0;
    testSessionLostCalls = 0;
    ApiService().init(
      httpClientAdapter: server,
      onSessionExpired: () => sessionExpiredCalls++,
      onTestSessionLost: () => testSessionLostCalls++,
    );
  });

  test('enterTestMode：我的令牌另存一份，当前令牌换成测试令牌', () async {
    await ApiService().enterTestMode('test-access', 'test-refresh');

    expect(await storage.read(key: 'access_token'), 'test-access');
    expect(await storage.read(key: 'refresh_token'), 'test-refresh');
    expect(await storage.read(key: 'owner_access_token'), 'own-access');
    expect(await storage.read(key: 'owner_refresh_token'), 'own-refresh');
    expect(await ApiService().hasOwnerTokens(), isTrue);
  });

  test('leaveTestMode：把我的令牌换回来，另存的副本删掉；再调一次返回 false', () async {
    await ApiService().enterTestMode('test-access', 'test-refresh');

    expect(await ApiService().leaveTestMode(), isTrue);

    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await storage.read(key: 'refresh_token'), 'own-refresh');
    expect(await storage.read(key: 'owner_access_token'), isNull);
    expect(await storage.read(key: 'owner_refresh_token'), isNull);
    expect(await ApiService().hasOwnerTokens(), isFalse);
    expect(await ApiService().leaveTestMode(), isFalse);
  });

  test('没有另存的令牌时 leaveTestMode 什么也不改', () async {
    expect(await ApiService().leaveTestMode(), isFalse);

    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await storage.read(key: 'refresh_token'), 'own-refresh');
  });

  test('测试模式里刷新被拒：换回我的令牌、通知界面回到我的账户，不当作退出登录', () async {
    await ApiService().enterTestMode('test-access', 'test-refresh');
    server.expired.add('test-access');
    server.refreshRejected = true;

    await expectLater(ApiService().getMe(), throwsA(isA<DioException>()));

    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await storage.read(key: 'refresh_token'), 'own-refresh');
    expect(await storage.read(key: 'owner_refresh_token'), isNull);
    expect(testSessionLostCalls, 1);
    expect(sessionExpiredCalls, 0);
  });

  // 切换失败：本地令牌 SHALL 保持不变，不写任何 owner_* 键
  // 注：switchToTestAccount() 只做 POST，不修改本地令牌；本测试是回归保护，
  //     初始实现下天然通过（RED 阶段无法自然产生失败），已用临时断言反转证明可失败，见报告。
  test('切换失败：服务端 403 时 access_token 和 refresh_token 保持不变，无 owner_* 键', () async {
    server.switchRejected = true;

    await expectLater(ApiService().switchToTestAccount(), throwsA(isA<DioException>()));

    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(await storage.read(key: 'refresh_token'), 'own-refresh');
    expect(await storage.read(key: 'owner_access_token'), isNull);
    expect(await storage.read(key: 'owner_refresh_token'), isNull);
  });

  test('普通账户刷新被拒：照旧清空令牌并通知会话过期', () async {
    server.expired.add('own-access');
    server.refreshRejected = true;

    await expectLater(ApiService().getMe(), throwsA(isA<DioException>()));

    expect(await storage.read(key: 'access_token'), isNull);
    expect(sessionExpiredCalls, 1);
    expect(testSessionLostCalls, 0);
  });
}
