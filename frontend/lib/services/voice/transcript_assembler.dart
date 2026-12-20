// 把服务端按「段」推来的结果拼成输入框里的文字：已定稿的段按段号排序，再接上当前这一段的中间结果。
class TranscriptAssembler {
  final Map<int, String> _finals = {};
  int? _partialSegment;
  String _partialText = '';

  void onPartial(int segment, String text) {
    if (_finals.containsKey(segment)) return;
    _partialSegment = segment;
    _partialText = text;
  }

  void onFinal(int segment, String text) {
    _finals[segment] = text;
    if (_partialSegment == segment) {
      _partialSegment = null;
      _partialText = '';
    }
  }

  String get finalText {
    final segments = _finals.keys.toList()..sort();
    return segments.map((segment) => _finals[segment]!).join();
  }

  String get text => finalText + _partialText;

  bool get isEmpty => text.isEmpty;
}
