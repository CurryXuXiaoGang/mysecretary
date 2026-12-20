import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/voice_locale.dart';
import 'support/l10n_host.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('语言到识别和朗读语言', () {
    expect(speechLocaleOf('zh'), 'zh-CN');
    expect(speechLocaleOf('en'), 'en-US');
    expect(speechLocaleOf('fr'), 'zh-CN');
  });

  test('startSpeech 把语言和提示语传给原生', () async {
    const channel = MethodChannel('com.example.mysecretary/speech.test');
    Object? received;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) async {
      received = call.arguments;
      return 'hello';
    });
    addTearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null));

    final text = await recognizeSpeech(channel, languageCode: 'en', prompt: 'Speak now…');

    expect(text, 'hello');
    expect(received, {'locale': 'en-US', 'prompt': 'Speak now…'});
  });

  test('原生返回空时得到空字符串', () async {
    const channel = MethodChannel('com.example.mysecretary/speech.test2');
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) async => null);
    addTearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null));
    expect(await recognizeSpeech(channel, languageCode: 'zh', prompt: ''), '');
  });

  group('错误码映射', () {
    test('中文：权限被拒绝与改动前一致，不可用不再重复', () {
      expect(voiceErrorMessage(zhL10n, PlatformException(code: 'PERMISSION_DENIED', message: '语音识别权限被拒绝')), '语音识别不可用：语音识别权限被拒绝');
      expect(voiceErrorMessage(zhL10n, PlatformException(code: 'UNAVAILABLE', message: '语音识别不可用')), '语音识别不可用');
    });

    test('英文：不显示原生的中文 message', () {
      expect(voiceErrorMessage(enL10n, PlatformException(code: 'PERMISSION_DENIED', message: '语音识别权限被拒绝')), "Voice input isn't available: Speech recognition permission was denied");
      expect(voiceErrorMessage(enL10n, PlatformException(code: 'UNAVAILABLE', message: '语音识别不可用')), "Voice input isn't available");
    });

    test('其他错误显示系统给的描述', () {
      expect(voiceErrorMessage(enL10n, PlatformException(code: 'AUDIO_ERROR', message: 'Session activation failed')), "Voice input isn't available: Session activation failed");
      expect(voiceErrorMessage(enL10n, PlatformException(code: 'ENGINE_ERROR')), "Voice input isn't available: ENGINE_ERROR");
    });
  });
}
