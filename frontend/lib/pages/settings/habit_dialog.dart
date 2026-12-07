import 'package:flutter/material.dart';
import '../../theme/app_theme.dart';

// 助手会把用户在聊天里透露的习惯、偏好记成一段文字，放进每次对话的提示里。这里让用户看到它、并能整体清除。
// load / clear 由调用方传入，对话框本身不依赖网络层，方便测试。
Future<void> showHabitDialog(
  BuildContext context, {
  required Future<String> Function() load,
  required Future<void> Function() clear,
}) {
  final messenger = ScaffoldMessenger.of(context);
  return showDialog<void>(
    context: context,
    builder: (_) => _HabitDialog(load: load, clear: clear, messenger: messenger),
  );
}

class _HabitDialog extends StatefulWidget {
  final Future<String> Function() load;
  final Future<void> Function() clear;
  final ScaffoldMessengerState messenger;

  const _HabitDialog({required this.load, required this.clear, required this.messenger});

  @override
  State<_HabitDialog> createState() => _HabitDialogState();
}

class _HabitDialogState extends State<_HabitDialog> {
  String? _habit;
  bool _loading = true;
  bool _loadFailed = false;
  bool _clearing = false;
  bool _clearFailed = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _loadFailed = false; });
    try {
      final habit = await widget.load();
      if (mounted) setState(() { _habit = habit; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _loading = false; _loadFailed = true; });
    }
  }

  Future<void> _clear() async {
    setState(() { _clearing = true; _clearFailed = false; });
    try {
      await widget.clear();
    } catch (_) {
      // 清除失败：内容还在，留在对话框里让用户重试
      if (mounted) setState(() { _clearing = false; _clearFailed = true; });
      return;
    }
    if (!mounted) return;
    Navigator.pop(context);
    widget.messenger.showSnackBar(const SnackBar(content: Text('已清除助手记住的习惯')));
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final habit = _habit;
    final hasHabit = habit != null && habit.isNotEmpty;
    return AlertDialog(
      title: const Text('助手记住的习惯'),
      content: _loading
          ? const SizedBox(height: 72, child: Center(child: CircularProgressIndicator(key: Key('habit-loading'))))
          : _loadFailed
              ? const Text('加载失败，请稍后重试')
              : !hasHabit
                  ? const Text('助手还没有记住你的习惯。聊天时告诉它你的偏好，它会自己记下来。')
                  : ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 280),
                      child: SingleChildScrollView(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            SelectableText(habit),
                            const SizedBox(height: 12),
                            Text('清除后助手不再带着这些内容，之后聊天时还会重新记下新的习惯。', style: AppText.caption.copyWith(color: c.textWeak)),
                            if (_clearFailed)
                              Padding(
                                padding: const EdgeInsets.only(top: 8),
                                child: Text('清除失败，请稍后重试', style: TextStyle(color: c.danger)),
                              ),
                          ],
                        ),
                      ),
                    ),
      actions: [
        if (_loadFailed) TextButton(onPressed: _load, child: const Text('重试')),
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('关闭')),
        if (hasHabit)
          TextButton(
            onPressed: _clearing ? null : _clear,
            child: Text('清除', style: TextStyle(color: c.danger)),
          ),
      ],
    );
  }
}
