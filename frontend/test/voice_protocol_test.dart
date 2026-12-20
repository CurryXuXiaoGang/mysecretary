import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';

void main() {
  group('voiceSocketUri', () {
    test('https 换成 wss，路径接在 /api 后面', () {
      expect(
        voiceSocketUri('https://mysecretary.curryxu.com/api').toString(),
        'wss://mysecretary.curryxu.com/api/voice/transcribe',
      );
    });

    test('http 换成 ws，保留端口', () {
      expect(voiceSocketUri('http://localhost:3000/api').toString(), 'ws://localhost:3000/api/voice/transcribe');
    });

    test('地址末尾有斜杠也一样', () {
      expect(voiceSocketUri('http://localhost:3000/api/').toString(), 'ws://localhost:3000/api/voice/transcribe');
    });
  });

  group('VoiceServerMessage.parse', () {
    test('ready', () {
      expect(VoiceServerMessage.parse('{"type":"ready"}'), isA<VoiceReady>());
    });

    test('partial 和 final 带段号和文字', () {
      final partial = VoiceServerMessage.parse('{"type":"partial","segment":1,"text":"明天"}') as VoicePartial;
      expect(partial.segment, 1);
      expect(partial.text, '明天');
      final fin = VoiceServerMessage.parse('{"type":"final","segment":0,"text":"你好。"}') as VoiceFinal;
      expect(fin.segment, 0);
      expect(fin.text, '你好。');
    });

    test('done 带全文和原因', () {
      final done = VoiceServerMessage.parse('{"type":"done","text":"全文。","reason":"max_duration"}') as VoiceDone;
      expect(done.text, '全文。');
      expect(done.reason, 'max_duration');
    });

    test('error 带错误码', () {
      final error = VoiceServerMessage.parse('{"type":"error","code":"busy"}') as VoiceError;
      expect(error.code, 'busy');
    });

    test('未知类型、不是 JSON、字段类型不对都返回 null', () {
      expect(VoiceServerMessage.parse('{"type":"whatever"}'), isNull);
      expect(VoiceServerMessage.parse('not json'), isNull);
      expect(VoiceServerMessage.parse('[1,2]'), isNull);
      expect(VoiceServerMessage.parse('{"type":"partial","segment":"x","text":1}'), isNull);
    });
  });

  test('客户端文本帧', () {
    expect(voiceStartFrame, '{"type":"start"}');
    expect(voiceStopFrame, '{"type":"stop"}');
    expect(voiceCancelFrame, '{"type":"cancel"}');
  });
}
