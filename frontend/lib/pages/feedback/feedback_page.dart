import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';

const feedbackPublicNotice = '内容会匿名公开在 GitHub，请勿填写个人信息';

// 按 UTF-16 码元计数（Dart String.length），与后端和 Lambda 的上限一致
const feedbackMaxLength = 2000;

typedef FeedbackSubmit = Future<void> Function(String content, String category);

const _categories = [('bug', '问题'), ('idea', '建议'), ('other', '其他')];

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

  Future<void> _submit() async {
    if (!_canSubmit) return;
    ScaffoldMessenger.of(context).clearSnackBars();
    setState(() => _submitting = true);
    try {
      await widget.submit(_controller.text.trim(), _category);
    } catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e, fallback: '提交失败，请稍后重试'))));
      return;
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已收到，感谢反馈')));
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Scaffold(
      appBar: AppBar(title: const Text('意见反馈')),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('遇到的问题或想要的功能，都可以告诉我们', style: AppText.body.copyWith(color: c.textSecondary)),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 8,
                      children: [
                        for (final (value, label) in _categories)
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
                        hintText: '请描述你遇到的问题或建议',
                        counterText: '${_controller.text.length}/$feedbackMaxLength',
                      ),
                    ),
                  ],
                ),
              ),
            ),
            // 公开提示和提交按钮固定在底部、不在滚动区里：内容再长、键盘弹出，它们也始终同时可见
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(feedbackPublicNotice, style: AppText.caption.copyWith(color: c.textSecondary)),
                  const SizedBox(height: 8),
                  FilledButton(
                    onPressed: _canSubmit ? _submit : null,
                    child: _submitting
                        ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                        : const Text('提交'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
