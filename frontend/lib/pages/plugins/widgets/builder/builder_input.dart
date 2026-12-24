import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../theme/app_theme.dart';
import 'builder_flow.dart';
import 'builder_texts.dart';

/// 一个输入框：标签在上面，字数在右边，说明在下面。填得不对的、填过又清空的当场标红。
/// 内容以 value 为准：代填、换例子时跟着变
class BuilderInput extends StatefulWidget {
  const BuilderInput({
    super.key,
    required this.value,
    required this.onChanged,
    this.label,
    this.inputKey,
    this.hint,
    this.note,
    this.max,
    this.issue,
    this.minLines = 1,
    this.maxLines = 1,
    this.clean,
    this.cleanAtOnce = false,
    this.same,
  });

  final String value;
  final ValueChanged<String> onChanged;
  final String? label;
  /// 测试里找这个输入框用，不给就是 input-标签
  final String? inputKey;
  final String? hint;
  final String? note;
  /// 给了就在右边显示字数
  final int? max;
  final StepIssue? issue;
  final int minLines;
  final int? maxLines;
  /// 只收某几种字符时，把输入的整理成合格的；拼音还没选好字时先不动它
  final String Function(String raw)? clean;
  /// 不等拼完就整理：英文键盘联想时，打的字母一直算在"拼"，提交了文字也不变
  final bool cleanAtOnce;
  /// 输入框里的文字和 value 算不算一样：一行多个选项时，结尾多个逗号不算变
  final bool Function(String text, String value)? same;

  @override
  State<BuilderInput> createState() => _BuilderInputState();
}

class _BuilderInputState extends State<BuilderInput> {
  late final TextEditingController _text = TextEditingController(text: widget.value);
  bool _typed = false;

  bool get _composing => _text.value.isComposingRangeValid && !_text.value.composing.isCollapsed;

  @override
  void initState() {
    super.initState();
    if (widget.clean != null) _text.addListener(_tidy);
  }

  /// 整理输入的内容。听控制器而不用 onChanged：拼完时文字没变的话，onChanged 不会再来
  void _tidy() {
    if (_composing && !widget.cleanAtOnce) return;
    final tidy = widget.clean!(_text.text);
    if (tidy != _text.text) return _set(tidy); // 会再进来一次，那时才往外说
    if (tidy == widget.value) return;
    setState(() => _typed = true);
    widget.onChanged(tidy);
  }

  @override
  void didUpdateWidget(BuilderInput oldWidget) {
    super.didUpdateWidget(oldWidget);
    final same = widget.same?.call(_text.text, widget.value) ?? _text.text == widget.value;
    if (same || _composing) return;
    _set(widget.value);
    _typed = false;
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _set(String text) =>
      _text.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));

  void _onChanged(String text) {
    setState(() => _typed = true);
    widget.onChanged(text);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final issue = widget.issue;
    final error = issue == null || (issue.missing && !_typed) ? null : issueText(context.l10n, issue);
    final input = TextField(
      key: ValueKey(widget.inputKey ?? 'input-${widget.label}'),
      controller: _text,
      minLines: widget.minLines,
      maxLines: widget.maxLines,
      style: AppText.body.copyWith(color: c.textPrimary),
      decoration: InputDecoration(
        isDense: true,
        hintText: widget.hint,
        helperText: widget.note,
        helperMaxLines: 2,
        helperStyle: AppText.caption.copyWith(color: c.textWeak),
        errorText: error,
        errorMaxLines: 2,
        errorStyle: AppText.caption.copyWith(color: c.danger),
        suffixText: widget.max == null ? null : '${_text.text.trim().length}/${widget.max}',
        suffixStyle: AppText.micro.copyWith(color: c.textWeak),
      ),
      onChanged: widget.clean == null ? _onChanged : null,
    );
    if (widget.label == null) return input;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 6,
      children: [Text(widget.label!, style: AppText.captionStrong.copyWith(color: c.textSecondary)), input],
    );
  }
}
