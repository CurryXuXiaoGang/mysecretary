// 管理一次「按住说话」过程中的输入框草稿状态：
// 记住按下前已有的文字，在识别过程中追加实时文字，提交后标记「来自语音」。
class VoiceDraft {
  String _base = '';
  bool _filled = false;
  bool _filledAtStart = false;
  // 这次提交后的全文；还能清除时非空
  String? _committed;

  // 按下说话时调用：记住输入框里已有的文字
  void start(String currentText) {
    _base = currentText;
    _filledAtStart = _filled;
    _committed = null;
  }

  // 录音中输入框应显示的文字：已有文字 + 实时识别文字
  String live(String voiceText) => _base + voiceText;

  // 识别结果提交：标记「输入框里的文字来自语音」，返回 已有文字 + 识别全文
  String commit(String voiceText) {
    _filled = true;
    return _committed = _base + voiceText;
  }

  // 取消、失败、结果为空：返回按下前的文字
  String restore() {
    _filled = _filledAtStart;
    _committed = null;
    return _base;
  }

  // 输入框里还是刚提交的那段话，可以一下清掉
  bool canClear(String current) => _committed != null && current == _committed;

  // 清掉这次语音：返回按下前的文字，「来自语音」标记也回到按下时的样子
  String clear() {
    _committed = null;
    _filled = _filledAtStart;
    return _base;
  }

  // 输入框内容变化时调用：变成空串时，清掉「来自语音」标记；改过字就不能再清除
  void onTextChanged(String text) {
    if (text != _committed) _committed = null;
    if (text.isEmpty) _filled = false;
  }

  // 发送时调用：来自语音返回 2，否则返回 1；调用后标记复位
  int takeInputType() {
    final type = _filled ? 2 : 1;
    _filled = false;
    _committed = null;
    return type;
  }
}
