import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';

// 假服务端：按路径和请求头里的令牌决定回什么，并记下所有请求
class FakeServer implements HttpClientAdapter {
  final requests = <RequestOptions>[];
  // 哪些访问令牌算「已过期」
  final expiredAccessTokens = <String>{'old-access'};
  // /auth/refresh 的回复；返回 null 表示回 401
  Map<String, dynamic>? Function(String refreshToken) onRefresh = (_) => {'accessToken': 'new-access', 'refreshToken': 'new-refresh'};

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    requests.add(options);
    ResponseBody json(int status, Object body) => ResponseBody.fromString(
          jsonEncode(body),
          status,
          headers: {Headers.contentTypeHeader: ['application/json']},
        );
    if (options.path.endsWith('/auth/refresh')) {
      final sent = (options.data as Map)['refreshToken'] as String;
      final reply = onRefresh(sent);
      return reply == null ? json(401, {'message': 'refresh token 已过期，请重新登录'}) : json(200, reply);
    }
    final auth = options.headers['Authorization'] as String?;
    if (auth == null || expiredAccessTokens.contains(auth.replaceFirst('Bearer ', ''))) {
      return json(401, {'message': 'Unauthorized'});
    }
    return json(200, {'id': '1'});
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeServer server;
  var sessionExpiredCalls = 0;
  const storage = FlutterSecureStorage();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'old-access', 'refresh_token': 'old-refresh'});
    server = FakeServer();
    sessionExpiredCalls = 0;
    ApiService().init(httpClientAdapter: server, onSessionExpired: () => sessionExpiredCalls++);
  });

  Future<void> callProtectedApi() => ApiService().getMe();

  test('刷新成功后把新的访问令牌和新的刷新令牌都保存下来，并用新访问令牌重试原请求', () async {
    await callProtectedApi();

    expect(await storage.read(key: 'access_token'), 'new-access');
    expect(await storage.read(key: 'refresh_token'), 'new-refresh');
    final retried = server.requests.where((r) => r.path.endsWith('/users/me')).last;
    expect(retried.headers['Authorization'], 'Bearer new-access');
  });

  test('下一次刷新用的是上一次换回来的新刷新令牌（活跃用户不会被固定的 30 天卡死）', () async {
    final sentRefreshTokens = <String>[];
    server.onRefresh = (sent) {
      sentRefreshTokens.add(sent);
      return {'accessToken': 'access-${sentRefreshTokens.length}', 'refreshToken': 'refresh-${sentRefreshTokens.length}'};
    };

    await callProtectedApi();
    server.expiredAccessTokens.add('access-1');
    await callProtectedApi();

    expect(sentRefreshTokens, ['old-refresh', 'refresh-1']);
    expect(await storage.read(key: 'refresh_token'), 'refresh-2');
  });

  test('响应里没有刷新令牌时不会把本地已有的刷新令牌删掉', () async {
    server.onRefresh = (_) => {'accessToken': 'new-access'};

    await callProtectedApi();

    expect(await storage.read(key: 'access_token'), 'new-access');
    expect(await storage.read(key: 'refresh_token'), 'old-refresh');
  });

  test('刷新令牌被后端拒绝（401）时清掉本地令牌并通知会话失效', () async {
    server.onRefresh = (_) => null;

    await expectLater(callProtectedApi(), throwsA(isA<DioException>()));

    expect(await storage.read(key: 'access_token'), isNull);
    expect(await storage.read(key: 'refresh_token'), isNull);
    expect(sessionExpiredCalls, 1);
  });
}
