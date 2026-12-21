import 'package:flutter/material.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/profile_name.dart';

// 昵称和秘书名字共用的修改对话框。保存动作由调用方传入，对话框本身不依赖网络层，方便测试；
// onSave 抛异常表示保存失败：对话框保持打开并提示，成功才关闭。
Future<void> showNameDialog(
  BuildContext context, {
  required String title,
  required String initial,
  required Future<void> Function(String name) onSave,
}) {
  return showDialog<void>(
    context: context,
    builder: (_) => _NameDialog(title: title, initial: initial, onSave: onSave),
  );
}

String nameProblemText(AppLocalizations l, ProfileNameProblem problem) => switch (problem) {
      ProfileNameProblem.empty => l.nameEnter,
      ProfileNameProblem.tooLong => l.nameTooLong,
      ProfileNameProblem.badChars => l.nameBadChars,
    };

class _NameDialog extends StatefulWidget {
  final String title;
  final String initial;
  final Future<void> Function(String name) onSave;

  const _NameDialog({required this.title, required this.initial, required this.onSave});

  @override
  State<_NameDialog> createState() => _NameDialogState();
}

class _NameDialogState extends State<_NameDialog> {
  late final TextEditingController _controller = TextEditingController(text: widget.initial);
  String? _error;
  bool _saving = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final problem = ProfileName.problem(_controller.text);
    if (problem != null) {
      setState(() => _error = nameProblemText(context.l10n, problem));
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.onSave(ProfileName.normalize(_controller.text));
    } catch (_) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = context.l10n.nameSaveFailed;
        });
      }
      return;
    }
    if (mounted) {
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return AlertDialog(
      title: Text(widget.title),
      content: TextField(
        key: const Key('name-field'),
        controller: _controller,
        autofocus: true,
        textInputAction: TextInputAction.done,
        onSubmitted: (_) => _save(),
        decoration: InputDecoration(errorText: _error),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: Text(l.commonCancel)),
        TextButton(key: const Key('name-save'), onPressed: _saving ? null : _save, child: Text(l.commonSave)),
      ],
    );
  }
}
