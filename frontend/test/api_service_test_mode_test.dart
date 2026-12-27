import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_error.dart';
import 'package:mysecretary/services/api_service.dart';

class _Server implements HttpClientAdapter {
  final requests = <RequestOptions>[];
  final expired = <String>{};
  bool refreshRejected = false;
  bool switchRejected = false;
  // 测试账户名单里已经没有我了
  bool testForbidden = false;
  int deleteStatus = 200;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    requests.add(options);
    ResponseBody json(int status, Object body) => ResponseBody.fromString(
          jsonEncode(body),
          status,
          headers: {Headers.contentTypeHeader: ['application/json']},
        );
    if (options.path.endsWith('/auth/refresh')) {
      return refreshRejected ? json(401, {'message': '过期'}) : json(200, {'accessToken': 'new-access', 'refreshToken': 'new-refresh'});
    }
    if (options.path.endsWith('/auth/logout')) return json(200, {'success': true});
    if (options.path.endsWith('/auth/account/delete')) return json(deleteStatus, {'success': true});
    if (options.path.endsWith('/test-account/switch') && switchRejected) return json(403, {'message': '不在名单内'});
    if (testForbidden && options.headers['X-Test-Account'] != null) {
      return json(403, {'message': '没有权限', 'code': 'test_account_forbidden'});
    }
    if (options.path.endsWith('/page')) return json(403, {'message': '请先安装这个插件'});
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

  test('测试模式只记个号：请求带 X-Test-Account，令牌不换；登录服务的请求不带', () async {
    await ApiService().enterTestMode();
    await ApiService().getMe();
    await ApiService().deleteAccount();

    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(server.requests.first.headers['X-Test-Account'], '1');
    expect(server.requests.first.headers['Authorization'], 'Bearer own-access');
    expect(server.requests.last.headers.containsKey('X-Test-Account'), isFalse);
  });

  test('leaveTestMode 去掉记号；本来不在测试模式返回 false', () async {
    expect(await ApiService().leaveTestMode(), isFalse);
    await ApiService().enterTestMode();
    expect(await ApiService().leaveTestMode(), isTrue);
    await ApiService().getMe();
    expect(server.requests.last.headers.containsKey('X-Test-Account'), isFalse);
  });

  test('被移出名单（403 带专门的代码）：回到我的账户并通知界面，令牌保留', () async {
    await ApiService().enterTestMode();
    server.testForbidden = true;

    await expectLater(ApiService().getMe(), throwsA(isA<DioException>()));

    expect(await ApiService().isTestMode(), isFalse);
    expect(await storage.read(key: 'access_token'), 'own-access');
    expect(testSessionLostCalls, 1);
    expect(sessionExpiredCalls, 0);
  });

  test('测试模式下打开没安装的插件（别的 403）：照常报错，仍在测试账户', () async {
    await ApiService().enterTestMode();

    await expectLater(
      ApiService().getPluginPage('ai-news'),
      throwsA(predicate((Object e) => errorMessageOf(e) == '请先安装这个插件')),
    );

    expect(await ApiService().isTestMode(), isTrue);
    expect(testSessionLostCalls, 0);
  });

  test('切换失败：不记号、令牌不变', () async {
    server.switchRejected = true;

    await expectLater(ApiService().switchToTestAccount(), throwsA(isA<DioException>()));

    expect(await ApiService().isTestMode(), isFalse);
    expect(await storage.read(key: 'access_token'), 'own-access');
  });

  test('续期被拒：清掉本机并通知会话过期', () async {
    await ApiService().enterTestMode();
    server.expired.add('own-access');
    server.refreshRejected = true;

    await expectLater(ApiService().getMe(), throwsA(isA<DioException>()));

    expect(await storage.read(key: 'access_token'), isNull);
    expect(await ApiService().isTestMode(), isFalse);
    expect(sessionExpiredCalls, 1);
  });

  test('续期成功后仍是 401：原样抛出，不反复续期', () async {
    server.expired.addAll(['own-access', 'new-access']);

    await expectLater(ApiService().getMe(), throwsA(isA<DioException>()));

    expect(server.requests.where((r) => r.path.endsWith('/auth/refresh')), hasLength(1));
    expect(sessionExpiredCalls, 0);
  });

  test('退出：让登录服务作废刷新令牌，并清掉本机', () async {
    await ApiService().logout();

    expect(server.requests.single.uri.toString(), 'https://curryxu.com/api/auth/logout');
    expect((server.requests.single.data as Map)['refreshToken'], 'own-refresh');
    expect(await storage.read(key: 'access_token'), isNull);
  });

  test('注销用刷新令牌认证；登录已失效返回 false', () async {
    expect(await ApiService().deleteAccount(), isTrue);
    expect((server.requests.last.data as Map)['refreshToken'], 'own-refresh');
    expect(server.requests.last.headers.containsKey('Authorization'), isFalse);

    server.deleteStatus = 401;
    expect(await ApiService().deleteAccount(), isFalse);
  });

  test('以前版本另存过「我的」令牌：升级后整套丢掉重新登录', () async {
    FlutterSecureStorage.setMockInitialValues(
        {'access_token': 'maybe-test', 'refresh_token': 'x', 'owner_refresh_token': 'y'});

    expect(await ApiService().hasValidToken(), isFalse);
    expect(await storage.read(key: 'access_token'), isNull);
  });
}
