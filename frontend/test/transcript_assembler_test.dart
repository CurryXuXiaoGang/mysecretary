import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/transcript_assembler.dart';

void main() {
  test('同一段的中间结果替换上一条，不是追加', () {
    final a = TranscriptAssembler();
    a.onPartial(0, '明');
    a.onPartial(0, '明天');
    expect(a.text, '明天');
  });

  test('定稿之后新一段的中间结果接在后面', () {
    final a = TranscriptAssembler();
    a.onFinal(0, '明天开会。');
    a.onPartial(1, '带');
    expect(a.text, '明天开会。带');
    expect(a.finalText, '明天开会。');
  });

  test('已定稿的段不会被迟到的中间结果覆盖', () {
    final a = TranscriptAssembler();
    a.onFinal(0, '你好。');
    a.onPartial(0, '旧的');
    expect(a.text, '你好。');
  });

  test('定稿乱序到达时按段号排序', () {
    final a = TranscriptAssembler();
    a.onFinal(1, '再见。');
    a.onFinal(0, '你好。');
    expect(a.finalText, '你好。再见。');
  });

  test('没有任何内容时为空', () {
    expect(TranscriptAssembler().isEmpty, isTrue);
    final a = TranscriptAssembler()..onPartial(0, '嗯');
    expect(a.isEmpty, isFalse);
  });
}
