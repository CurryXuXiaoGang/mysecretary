import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/voice_locale.dart';

void main() {
  test('语言到识别和朗读语言', () {
    expect(speechLocaleOf('zh'), 'zh-CN');
    expect(speechLocaleOf('en'), 'en-US');
    expect(speechLocaleOf('fr'), 'zh-CN');
  });
}
