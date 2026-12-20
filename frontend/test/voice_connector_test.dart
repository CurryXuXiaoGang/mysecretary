import 'dart:io';
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/voice_connection.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';

Future<void> waitUntil(bool Function() condition) async {
  final deadline = DateTime.now().add(const Duration(seconds: 3));
  while (!condition()) {
    if (DateTime.now().isAfter(deadline)) fail('等待条件超时');
    await Future<void>.delayed(const Duration(milliseconds: 10));
  }
}

// 只接受 Authorization: Bearer good 的服务端；其余一律 401
Future<HttpServer> startServer(void Function(WebSocket socket) onSocket) async {
  final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
  server.listen((request) async {
    if (request.headers.value('authorization') != 'Bearer good') {
      request.response.statusCode = HttpStatus.unauthorized;
      await request.response.close();
      return;
    }
    onSocket(await WebSocketTransformer.upgrade(request));
  });
  return server;
}

Uri uriOf(HttpServer server) => Uri.parse('ws://127.0.0.1:${server.port}/api/voice/transcribe');

void main() {
  test('带着令牌握手成功，收发文本帧和二进制帧', () async {
    final received = <Object>[];
    final server = await startServer((socket) {
      socket.listen((data) {
        received.add(data as Object);
        if (data is String && data == voiceStartFrame) socket.add('{"type":"ready"}');
        if (data is List<int>) socket.add('{"type":"partial","segment":0,"text":"收到${data.length}字节"}');
      });
    });
    addTearDown(() => server.close(force: true));

    final connection = await WebSocketVoiceConnector(uriOf(server)).connect('good');
    final messages = <VoiceServerMessage>[];
    connection.messages.listen(messages.add);

    connection.sendStart();
    await waitUntil(() => messages.isNotEmpty);
    expect(messages.first, isA<VoiceReady>());

    connection.sendAudio(Uint8List(3200));
    await waitUntil(() => messages.length == 2);
    final partial = messages[1] as VoicePartial;
    expect(partial.text, '收到3200字节');

    connection.sendStop();
    connection.sendCancel();
    await waitUntil(() => received.length == 4);
    expect(received[0], voiceStartFrame);
    expect(received[2], voiceStopFrame);
    expect(received[3], voiceCancelFrame);
    await connection.close();
  });

  test('令牌不对：握手被服务端以 401 拒绝，抛出 VoiceHandshakeRejected', () async {
    final server = await startServer((_) {});
    addTearDown(() => server.close(force: true));
    expect(WebSocketVoiceConnector(uriOf(server)).connect('bad'), throwsA(isA<VoiceHandshakeRejected>()));
  });

  test('服务端不在：抛出 VoiceNetworkFailure，而不是握手被拒', () async {
    final server = await startServer((_) {});
    final uri = uriOf(server);
    await server.close(force: true);
    expect(WebSocketVoiceConnector(uri).connect('good'), throwsA(isA<VoiceNetworkFailure>()));
  });

  test('服务端关闭连接后，消息流结束', () async {
    final server = await startServer((socket) => socket.close());
    addTearDown(() => server.close(force: true));
    final connection = await WebSocketVoiceConnector(uriOf(server)).connect('good');
    await connection.messages.toList().timeout(const Duration(seconds: 3));
  });
}
