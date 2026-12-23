import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../services/link_opener.dart';
import '../theme/app_theme.dart';

/// 把文字里的 https:// 链接渲染成可点击的彩色下划线，其余文字原样。
/// http:// 和其他非 https 内容不可点。
/// 链接在中文标点（。，、；：！？等）前截止。
class NotesText extends ConsumerStatefulWidget {
  const NotesText(this.text, {super.key});

  final String text;

  @override
  ConsumerState<NotesText> createState() => _NotesTextState();
}

class _NotesTextState extends ConsumerState<NotesText> {
  final List<TapGestureRecognizer> _recognizers = [];

  static final _regex =
      RegExp(r'https://[^\s，。、；：！？（）《》「」『』【】]+');

  void _disposeRecognizers() {
    for (final r in _recognizers) {
      r.dispose();
    }
    _recognizers.clear();
  }

  /// Create one TapGestureRecognizer per https:// URL in widget.text.
  /// Must be called after super.initState() / super.didUpdateWidget() so that
  /// context is valid and [ref] is wired up.
  void _buildRecognizers() {
    _disposeRecognizers();
    for (final match in _regex.allMatches(widget.text)) {
      final url = match.group(0)!;
      _recognizers.add(
        TapGestureRecognizer()
          ..onTap = () => openLinkOrToast(context, ref, url),
      );
    }
  }

  @override
  void initState() {
    super.initState();
    _buildRecognizers();
  }

  @override
  void didUpdateWidget(NotesText oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.text != widget.text) {
      _buildRecognizers();
    }
  }

  @override
  void dispose() {
    _disposeRecognizers();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final defaultStyle = DefaultTextStyle.of(context).style;
    final linkStyle = defaultStyle.copyWith(
      color: c.primary,
      decoration: TextDecoration.underline,
      decorationColor: c.primary,
    );

    final spans = <TextSpan>[];
    int start = 0;
    int recognizerIndex = 0;

    for (final match in _regex.allMatches(widget.text)) {
      if (match.start > start) {
        spans.add(TextSpan(text: widget.text.substring(start, match.start)));
      }
      final url = match.group(0)!;
      spans.add(TextSpan(
        text: url,
        style: linkStyle,
        recognizer: _recognizers[recognizerIndex++],
      ));
      start = match.end;
    }
    if (start < widget.text.length) {
      spans.add(TextSpan(text: widget.text.substring(start)));
    }

    return RichText(
      textScaler: MediaQuery.textScalerOf(context),
      text: TextSpan(
        style: defaultStyle,
        children: spans.isEmpty
            ? [TextSpan(text: widget.text)]
            : spans,
      ),
    );
  }
}
