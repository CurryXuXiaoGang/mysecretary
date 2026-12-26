import 'dart:async';
import 'dart:io';
import 'dart:typed_data';
import 'package:web_socket_channel/io.dart';
import 'package:web_socket_channel/web_socket_channel.dart';
import 'voice_protocol.dart';

// 服务端回了非 101 的响应（例如令牌过期的 401）
class VoiceHandshakeRejected implements Exception {
  const VoiceHandshakeRejected([this.detail = '']);
  final String detail;
  @override
  String toString() => 'VoiceHandshakeRejected($detail)';
}

// 连不上服务端、超时、证书错误等
class VoiceNetworkFailure implements Exception {
  const VoiceNetworkFailure([this.detail = '']);
  final String detail;
  @override
  String toString() => 'VoiceNetworkFailure($detail)';
}

abstract class VoiceConnection {
  // 连接关闭时流结束
  Stream<VoiceServerMessage> get messages;
  void sendStart();
  void sendAudio(Uint8List chunk);
  void sendStop();
  void sendCancel();
  Future<void> close();
}

abstract class VoiceConnector {
  Future<VoiceConnection> connect(String accessToken);
}

class WebSocketVoiceConnector implements VoiceConnector {
  const WebSocketVoiceConnector(this.uri, {this.testMode});

  final Uri uri;
  // 测试模式下握手也要带 X-Test-Account
  final Future<bool> Function()? testMode;

  @override
  Future<VoiceConnection> connect(String accessToken) async {
    final channel = IOWebSocketChannel.connect(
      uri,
      headers: {
        'Authorization': 'Bearer $accessToken',
        if (await testMode?.call() ?? false) 'X-Test-Account': '1',
      },
      connectTimeout: const Duration(seconds: 10),
    );
    try {
      await channel.ready;
    } on WebSocketChannelException catch (e) {
      final inner = e.inner;
      if (inner is WebSocketException) throw VoiceHandshakeRejected(inner.message);
      throw VoiceNetworkFailure('$inner');
    } catch (e) {
      throw VoiceNetworkFailure('$e');
    }
    return _WebSocketVoiceConnection(channel);
  }
}

class _WebSocketVoiceConnection implements VoiceConnection {
  _WebSocketVoiceConnection(this._channel)
      : messages = _channel.stream.map(_parse).where((m) => m != null).cast<VoiceServerMessage>();

  final WebSocketChannel _channel;

  @override
  final Stream<VoiceServerMessage> messages;

  static VoiceServerMessage? _parse(dynamic event) => event is String ? VoiceServerMessage.parse(event) : null;

  @override
  void sendStart() => _channel.sink.add(voiceStartFrame);

  @override
  void sendAudio(Uint8List chunk) => _channel.sink.add(chunk);

  @override
  void sendStop() => _channel.sink.add(voiceStopFrame);

  @override
  void sendCancel() => _channel.sink.add(voiceCancelFrame);

  @override
  Future<void> close() async {
    try {
      await _channel.sink.close().timeout(const Duration(seconds: 2));
    } catch (_) {
      // 对方已经断开或关闭超时，不影响后续流程
    }
  }
}
