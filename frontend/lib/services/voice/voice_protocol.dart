import 'dart:convert';

const voiceStartFrame = '{"type":"start"}';
const voiceStopFrame = '{"type":"stop"}';
const voiceCancelFrame = '{"type":"cancel"}';

// apiBaseUrl 形如 https://host/api；换成 wss://host/api/voice/transcribe
Uri voiceSocketUri(String apiBaseUrl) {
  final trimmed = apiBaseUrl.endsWith('/') ? apiBaseUrl.substring(0, apiBaseUrl.length - 1) : apiBaseUrl;
  final base = Uri.parse(trimmed);
  return base.replace(
    scheme: base.scheme == 'https' ? 'wss' : 'ws',
    path: '${base.path}/voice/transcribe',
  );
}

sealed class VoiceServerMessage {
  const VoiceServerMessage();

  // 不认识或格式不对的消息返回 null，调用方直接忽略
  static VoiceServerMessage? parse(String raw) {
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! Map<String, dynamic>) return null;
      switch (decoded['type']) {
        case 'ready':
          return const VoiceReady();
        case 'partial':
          return VoicePartial(decoded['segment'] as int, decoded['text'] as String);
        case 'final':
          return VoiceFinal(decoded['segment'] as int, decoded['text'] as String);
        case 'done':
          return VoiceDone(decoded['text'] as String, decoded['reason'] as String);
        case 'error':
          return VoiceError(decoded['code'] as String);
      }
    } catch (_) {
      // 格式不对，按未知消息处理
    }
    return null;
  }
}

class VoiceReady extends VoiceServerMessage {
  const VoiceReady();
}

class VoicePartial extends VoiceServerMessage {
  const VoicePartial(this.segment, this.text);
  final int segment;
  final String text;
}

class VoiceFinal extends VoiceServerMessage {
  const VoiceFinal(this.segment, this.text);
  final int segment;
  final String text;
}

class VoiceDone extends VoiceServerMessage {
  const VoiceDone(this.text, this.reason);
  final String text;
  final String reason;
}

class VoiceError extends VoiceServerMessage {
  const VoiceError(this.code);
  final String code;
}
