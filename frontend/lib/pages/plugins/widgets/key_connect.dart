import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/plugin.dart';
import '../../../services/link_opener.dart';
import '../../../theme/app_theme.dart';

/// 填密钥连接：怎么拿到密钥、输入框、提交。密钥只在内存里，连上就清掉
class KeyConnect extends ConsumerStatefulWidget {
  const KeyConnect({
    super.key,
    required this.guide,
    required this.serviceName,
    required this.busy,
    required this.onSubmit,
  });

  final PluginKeyGuide guide;
  final String serviceName;
  final bool busy;

  /// 返回出错说明，连上了返回 null
  final Future<String?> Function(String key) onSubmit;

  @override
  ConsumerState<KeyConnect> createState() => _KeyConnectState();
}

class _KeyConnectState extends ConsumerState<KeyConnect> {
  final _controller = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final key = _controller.text.trim();
    if (key.isEmpty || widget.busy) return;
    setState(() => _error = null);
    final error = await widget.onSubmit(key);
    if (!mounted) return;
    if (error == null) _controller.clear();
    setState(() => _error = error);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final text = AppText.body.copyWith(color: c.textPrimary);
    return Padding(
      // iPhone 底下的横条不能压住按钮
      padding: EdgeInsets.only(top: 20, bottom: MediaQuery.paddingOf(context).bottom),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l.pluginKeyHowTo, style: AppText.captionStrong.copyWith(color: c.textSecondary)),
          const SizedBox(height: 8),
          for (final (i, step) in widget.guide.steps.indexed)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('${i + 1}. ', style: text),
                  Expanded(child: Text(step, style: text)),
                ],
              ),
            ),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              style: TextButton.styleFrom(padding: EdgeInsets.zero),
              onPressed: () => openLinkOrToast(context, ref, widget.guide.url),
              child: Text(l.pluginKeyOpenPage(widget.serviceName)),
            ),
          ),
          const SizedBox(height: 8),
          Text(widget.guide.label, style: AppText.caption.copyWith(color: c.textSecondary)),
          const SizedBox(height: 4),
          TextField(
            controller: _controller,
            enabled: !widget.busy,
            obscureText: true,
            autocorrect: false,
            enableSuggestions: false,
            enableIMEPersonalizedLearning: false,
            autofillHints: null, // 不让系统的密码管理存下来
            textInputAction: TextInputAction.done,
            onChanged: (_) => setState(() {}),
            onSubmitted: (_) => _submit(),
          ),
          const SizedBox(height: 8),
          if (_error != null) ...[
            Text(_error!, style: AppText.caption.copyWith(color: c.danger)),
            const SizedBox(height: 4),
          ],
          Text(l.pluginKeyHint, style: AppText.caption.copyWith(color: c.textWeak)),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: widget.busy || _controller.text.trim().isEmpty ? null : _submit,
            child: Text(l.pluginConnect(widget.serviceName)),
          ),
        ],
      ),
    );
  }
}
