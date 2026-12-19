import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';

String feedbackPublicNotice(AppLocalizations l) => l.feedbackPublicNotice;

// 按 UTF-16 码元计数（Dart String.length），与后端和 Lambda 的上限一致
const feedbackMaxLength = 2000;

typedef FeedbackSubmit = Future<void> Function(String content, String category);

// 超过上限就截断；截断点落在表情（代理对）中间时再往前退一位，不留半个字符
class Utf16LengthLimiter extends TextInputFormatter {
  const Utf16LengthLimiter(this.max);
  final int max;

  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final text = newValue.text;
    if (text.length <= max) return newValue;
    var end = max;
    final last = text.codeUnitAt(end - 1);
    if (last >= 0xD800 && last <= 0xDBFF) end -= 1;
    final cut = text.substring(0, end);
    return TextEditingValue(text: cut, selection: TextSelection.collapsed(offset: cut.length));
  }
}

class FeedbackPage extends StatefulWidget {
  const FeedbackPage({super.key, required this.submit});

  final FeedbackSubmit submit;

  @override
  State<FeedbackPage> createState() => _FeedbackPageState();
}

class _FeedbackPageState extends State<FeedbackPage> {
  final _controller = TextEditingController();
  var _category = 'bug';
  var _submitting = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  bool get _canSubmit => !_submitting && _controller.text.trim().isNotEmpty;

  List<(String, String)> _categories(AppLocalizations l) => [
    ('bug', l.feedbackCategoryBug),
    ('idea', l.feedbackCategoryIdea),
    ('other', l.feedbackCategoryOther),
  ];

  Future<void> _submit() async {
    if (!_canSubmit) return;
    ScaffoldMessenger.of(context).clearSnackBars();
    setState(() => _submitting = true);
    try {
      await widget.submit(_controller.text.trim(), _category);
    } catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e, fallback: context.l10n.feedbackSubmitFailed))));
      return;
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(context.l10n.feedbackSuccess)));
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return Scaffold(
      appBar: AppBar(title: Text(l.settingsFeedback)),
      // 公开提示和提交按钮放在 bottomNavigationBar：Flutter 保证浮动 SnackBar 锚定在它的上方，
      // 所以失败提示不会遮住按钮，用户随时可以再次点击提交。
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(l.feedbackPublicNotice, style: AppText.caption.copyWith(color: c.textSecondary)),
              const SizedBox(height: 8),
              FilledButton(
                onPressed: _canSubmit ? _submit : null,
                child: _submitting
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Text(l.commonSubmit),
              ),
            ],
          ),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(l.feedbackBody, style: AppText.body.copyWith(color: c.textSecondary)),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                children: [
                  for (final (value, label) in _categories(l))
                    ChoiceChip(
                      label: Text(label),
                      selected: _category == value,
                      onSelected: _submitting ? null : (_) => setState(() => _category = value),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _controller,
                enabled: !_submitting,
                minLines: 8,
                maxLines: null,
                inputFormatters: const [Utf16LengthLimiter(feedbackMaxLength)],
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  hintText: l.feedbackHint,
                  counterText: '${_controller.text.length}/$feedbackMaxLength',
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
