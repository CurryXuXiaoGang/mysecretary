import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';

Uint8List _sse(List<Map<String, dynamic>> events) =>
    utf8.encode([': \n\n', for (final e in events) 'data: ${jsonEncode(e)}\n\n'].join());

// 假服务端：令牌有效才处理聊天消息，回复由用例给
class _Server implements HttpClientAdapter {
  // 重发时 dio 用的是同一个请求对象，所以记下当时的请求头
  final sent = <({String path, Map<String, dynamic> headers})>[];
  int handled = 0; // 真正处理了几条聊天消息
  final expired = <String>{};
  bool refreshRejected = false;
  bool noCredits = false;
  bool testForbidden = false; // 测试账户名单里已经没有我了
  Future<void> Function()? onRefresh;
  Stream<Uint8List>? stalledError; // 下一次因令牌过期的 401：响应头到了，响应体一直不完
  Stream<Uint8List> reply = Stream.value(_sse([{'type': 'done'}]));

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    sent.add((path: options.path, headers: {...options.headers}));
    ResponseBody json(int status, Object body) => ResponseBody.fromString(
          jsonEncode(body),
          status,
          headers: {Headers.contentTypeHeader: ['application/json']},
        );
    if (options.path == '/auth/refresh') {
      await onRefresh?.call();
      return refreshRejected ? json(401, {'message': '过期'}) : json(200, {'accessToken': 'new-access', 'refreshToken': 'new-refresh'});
    }
    if (expired.contains(options.headers['Authorization'])) {
      final stalled = stalledError;
      stalledError = null;
      if (stalled != null) return ResponseBody(stalled, 401, headers: {Headers.contentTypeHeader: ['application/json']});
      return json(401, {'message': 'Unauthorized'});
    }
    if (noCredits) return json(402, {'code': 'INSUFFICIENT_CREDITS'});
    if (testForbidden && options.headers['X-Test-Account'] != null) {
      return json(403, {'message': '没有权限', 'code': 'test_account_forbidden'});
    }
    handled++;
    return ResponseBody(reply, 200, headers: {Headers.contentTypeHeader: ['text/event-stream']});
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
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

  Future<List<Map<String, dynamic>>> send() => ApiService().sendMessage('明天三点开会').toList();

  test('测试模式下发消息带 X-Test-Account', () async {
    await ApiService().enterTestMode();
    await send();
    expect(server.sent.single.headers['X-Test-Account'], '1');
  });

  test('平时发消息不带 X-Test-Account', () async {
    await send();
    expect(server.sent.single.headers.containsKey('X-Test-Account'), isFalse);
  });

  test('令牌过期：续期后重发，服务端只处理一次，回复照常收到', () async {
    server.expired.add('Bearer own-access');
    server.reply = Stream.value(_sse([{'type': 'text', 'content': '好的'}, {'type': 'done'}]));

    expect(await send(), [{'type': 'text', 'content': '好的'}, {'type': 'done'}]);

    expect(server.sent.map((r) => r.path), ['/chat/messages', '/auth/refresh', '/chat/messages']);
    expect(server.sent.last.headers['Authorization'], 'Bearer new-access');
    expect(server.handled, 1);
  });

  test('令牌过期、续期被拒：通知会话过期，消息没有发出去', () async {
    server.expired.add('Bearer own-access');
    server.refreshRejected = true;

    await expectLater(send(), throwsA(isA<DioException>()));

    expect(sessionExpiredCalls, 1);
    expect(server.handled, 0);
  });

  for (final (name, testing) in [('从测试账户切回自己的账户', true), ('从自己的账户切到测试账户', false)]) {
    test('等续期的时候$name：不重发，免得写进另一个账户', () async {
      if (testing) await ApiService().enterTestMode();
      server.expired.add('Bearer own-access');
      server.onRefresh = testing ? ApiService().leaveTestMode : ApiService().enterTestMode;

      await expectLater(send(), throwsA(isA<DioException>()));

      expect(server.sent.last.path, '/auth/refresh');
      expect(server.handled, 0);
    });
  }

  test('发消息时才发现不在名单里：回到自己的账户并通知界面，这条消息没有写进任何账户', () async {
    await ApiService().enterTestMode();
    server.testForbidden = true;

    await expectLater(send(), throwsA(isA<DioException>()));

    expect(await ApiService().isTestMode(), isFalse);
    expect(testSessionLostCalls, 1);
    expect(server.sent, hasLength(1));
    expect(server.handled, 0);
  });

  test('字被切在两段里：回复完整，没有乱码', () async {
    const words = '好的，已经安排好了👌';
    server.reply = Stream.fromIterable([
      for (final byte in _sse([{'type': 'text', 'content': words}, {'type': 'done'}])) Uint8List.fromList([byte]),
    ]);

    expect((await send()).first['content'], words);
  });

  test('余额不足（402）：交给界面显示原来的横幅', () async {
    server.noCredits = true;
    expect(await send(), [{'type': 'error', 'code': 'insufficient_credits'}]);
  });

  // elapseBlocking：时间过去了，计时器没有机会走，和切到后台一样；回来以后到了点的一起响
  testWidgets('回复途中切到后台一分钟再回来：照常收完', (tester) async {
    final reply = StreamController<Uint8List>();
    server.reply = reply.stream;
    final events = <Map<String, dynamic>>[];
    Object? error;
    unawaited(ApiService().sendMessage('你好').forEach(events.add).catchError((Object e) { error = e; }));
    reply.add(_sse([{'type': 'text', 'content': '好'}]));
    await tester.pump(Duration.zero);
    expect(events, [{'type': 'text', 'content': '好'}]); // 正在回复

    (tester.binding as AutomatedTestWidgetsFlutterBinding).elapseBlocking(const Duration(minutes: 1));
    await tester.pump();
    reply.add(_sse([{'type': 'text', 'content': '的'}, {'type': 'done'}]));
    unawaited(reply.close());
    await tester.pump();

    expect(error, isNull);
    expect(events, [{'type': 'text', 'content': '好'}, {'type': 'text', 'content': '的'}, {'type': 'done'}]);
  });

  testWidgets('连接断了却没人说（切走太久、网络换了）：一阵没有动静就当断了，不一直转圈；有心跳的不算', (tester) async {
    final reply = StreamController<Uint8List>();
    server.reply = reply.stream;
    final events = <Map<String, dynamic>>[];
    Object? error;
    unawaited(ApiService().sendMessage('你好').forEach(events.add).catchError((Object e) { error = e; }));
    reply.add(_sse([{'type': 'text', 'content': '好'}]));
    await tester.pump(Duration.zero);
    for (var i = 0; i < 60; i++) {
      reply.add(utf8.encode(': \n\n')); // 服务端每 2 秒一次
      await tester.pump(const Duration(seconds: 2));
    }
    expect(error, isNull);

    for (var i = 0; i < 40; i++) {
      await tester.pump(const Duration(seconds: 1));
    }
    expect(error, isNotNull);
    expect(events, [{'type': 'text', 'content': '好'}]);
    unawaited(reply.close());
  });

  testWidgets('收到「回完了」、连接还没关：不再数，之后也没有计时留着', (tester) async {
    final reply = StreamController<Uint8List>();
    server.reply = reply.stream;
    final events = <Map<String, dynamic>>[];
    Object? error;
    final listening = ApiService().sendMessage('你好').listen(events.add, onError: (Object e) => error = e);
    reply.add(_sse([{'type': 'done'}]));
    await tester.pump(Duration.zero);
    expect(events, [{'type': 'done'}]);
    await tester.pump(const Duration(minutes: 2));
    expect(error, isNull);
    unawaited(listening.cancel()); // 还有计时留着的话，框架会报「A Timer is still pending」
  });

  testWidgets('错误内容一直不完：最多等 10 秒，然后照常续期重发，不会一直卡在正在回复', (tester) async {
    server.expired.add('Bearer own-access');
    final stalled = StreamController<Uint8List>();
    stalled.add(utf8.encode('{"message":'));
    server.stalledError = stalled.stream;
    final events = <Map<String, dynamic>>[];
    var finished = false;
    Object? error;
    unawaited(ApiService().sendMessage('你好').forEach(events.add).then((_) { finished = true; }).catchError((Object e) {
      error = e;
      finished = true;
    }));
    await tester.pump();
    await tester.pump(const Duration(seconds: 10));
    await tester.pump();

    expect(error, isNull);
    expect(finished, isTrue);
    expect(events, [{'type': 'done'}]);
    expect(server.sent.map((r) => r.path), ['/chat/messages', '/auth/refresh', '/chat/messages']);
    expect(server.handled, 1);
    unawaited(stalled.close());
  });
}
