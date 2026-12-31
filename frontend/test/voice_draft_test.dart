import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/voice_draft.dart';

void main() {
  group('VoiceDraft', () {
    late VoiceDraft draft;

    setUp(() {
      draft = VoiceDraft();
    });

    test('没有任何语音时 takeInputType 返回 1', () {
      expect(draft.takeInputType(), 1);
    });

    test('live 在已有文字后追加且不改动已有文字', () {
      draft.start('你好');
      final result = draft.live('世界');
      expect(result, '你好世界');
      // 再次调用 live，已有文字不变
      expect(draft.live('宇宙'), '你好宇宙');
    });

    test('commit 返回已有文字加全文，并使 takeInputType 返回 2', () {
      draft.start('前缀 ');
      final result = draft.commit('语音识别结果');
      expect(result, '前缀 语音识别结果');
      expect(draft.takeInputType(), 2);
    });

    test('takeInputType 返回 2 之后下一次返回 1', () {
      draft.start('');
      draft.commit('有文字');
      expect(draft.takeInputType(), 2);
      expect(draft.takeInputType(), 1);
    });

    test('restore 返回按下前的文字', () {
      draft.start('原有文字');
      draft.live('语音中');
      final restored = draft.restore();
      expect(restored, '原有文字');
    });

    test('输入框被清空（onTextChanged("")）后 takeInputType 返回 1', () {
      draft.start('');
      draft.commit('语音文字');
      draft.onTextChanged('');
      expect(draft.takeInputType(), 1);
    });

    test('输入框里还有来自语音的文字时再次 start，之后取消，takeInputType 仍然是 2', () {
      // 第一轮：commit → 输入框有语音文字
      draft.start('');
      draft.commit('语音文字');
      // 此时输入框内容是「语音文字」，标记为已填充

      // 第二轮：再按下（输入框还有语音文字），然后取消
      draft.start('语音文字');
      draft.restore(); // 取消

      // 标记仍然保留，因为没有清空输入框，也没有调用 takeInputType
      expect(draft.takeInputType(), 2);
    });

    test('输入框还有文字时 start 然后 live 追加在其后', () {
      draft.start('已有');
      expect(draft.live('实时'), '已有实时');
    });

    test('空输入框 start，commit 后 takeInputType 返回 2', () {
      draft.start('');
      draft.commit('纯语音');
      expect(draft.takeInputType(), 2);
    });
  
    test('commit 之后可以清掉：返回按下前的文字，语音标记恢复原样', () {
      draft.start('帮我');
      final text = draft.commit('开会');
      expect(draft.canClear(text), isTrue);
      expect(draft.clear(), '帮我');
      expect(draft.canClear(text), isFalse);
      expect(draft.takeInputType(), 1);
    });

    test('按下前的文字本来就来自语音：清掉这次后仍算语音', () {
      draft.start('');
      draft.commit('第一句');
      draft.start('第一句');
      draft.commit('第二句');
      expect(draft.clear(), '第一句');
      expect(draft.takeInputType(), 2);
    });

    test('改过字、取走 inputType、开始下一次之后不能再清', () {
      draft.start('');
      draft.commit('开会');
      draft.onTextChanged('开会');
      expect(draft.canClear('开会'), isTrue);
      draft.onTextChanged('开个会');
      expect(draft.canClear('开会'), isFalse, reason: '改回原样也不算');

      draft.commit('开会');
      draft.takeInputType();
      expect(draft.canClear('开会'), isFalse);

      draft.commit('开会');
      draft.start('开会');
      expect(draft.canClear('开会'), isFalse);
    });
  });
}
