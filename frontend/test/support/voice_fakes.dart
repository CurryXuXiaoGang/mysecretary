import 'dart:async';
import 'dart:typed_data';
import 'package:mysecretary/services/voice/audio_capture.dart';
import 'package:mysecretary/services/voice/voice_connection.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';
import 'package:mysecretary/services/voice/voice_tokens.dart';

class FakeCapture implements AudioCapture {
  bool permission = true;
  bool throwOnPermission = false;
  bool started = false;
  int stopCount = 0;
  StreamController<Uint8List>? controller;

  @override
  Future<bool> ensurePermission() async {
    if (throwOnPermission) throw Exception('permission plugin error');
    return permission;
  }
  @override
  Future<Stream<Uint8List>> start() async {
    started = true;
    // 带 onCancel：没有它，取消订阅返回的 Future 在 testWidgets 的假时钟里永远不会完成
    controller = StreamController<Uint8List>(onCancel: () async {});
    return controller!.stream;
  }

  @override
  Future<void> stop() async => stopCount++;
  @override
  Future<void> dispose() async {}

  void push(int bytes) => controller!.add(Uint8List(bytes));
}

class FakeConnection implements VoiceConnection {
  final StreamController<VoiceServerMessage> _incoming = StreamController<VoiceServerMessage>();
  final List<String> sent = [];
  final List<Uint8List> audio = [];
  bool closed = false;

  @override
  Stream<VoiceServerMessage> get messages => _incoming.stream;
  @override
  void sendStart() => sent.add('start');
  @override
  void sendAudio(Uint8List chunk) => audio.add(chunk);
  @override
  void sendStop() => sent.add('stop');
  @override
  void sendCancel() => sent.add('cancel');
  @override
  Future<void> close() async {
    closed = true;
    if (!_incoming.isClosed) await _incoming.close();
  }

  void serverSends(VoiceServerMessage message) => _incoming.add(message);
  void serverCloses() => _incoming.close();
}

class FakeConnector implements VoiceConnector {
  final List<FakeConnection> connections = [];
  final List<String> tokensUsed = [];
  final List<Object> failures = [];
  // 设置后，connect 要等它完成才返回，用来模拟连接很慢
  Completer<void>? gate;

  @override
  Future<VoiceConnection> connect(String accessToken) async {
    tokensUsed.add(accessToken);
    if (gate != null) await gate!.future;
    if (failures.isNotEmpty) throw failures.removeAt(0);
    final connection = FakeConnection();
    connections.add(connection);
    return connection;
  }
}

class FakeTokens implements VoiceTokens {
  String? token = 'tok-1';
  bool refreshOk = true;
  int refreshCount = 0;
  bool throwOnAccessToken = false;

  @override
  Future<String?> accessToken() async {
    if (throwOnAccessToken) throw Exception('keychain error');
    return token;
  }
  @override
  Future<bool> refresh() async {
    refreshCount++;
    if (refreshOk) token = 'tok-2';
    return refreshOk;
  }
}
