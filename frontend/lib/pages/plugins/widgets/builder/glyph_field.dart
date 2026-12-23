import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../theme/app_theme.dart';

/// 图标字符输入框
/// 中文（language='zh'）：只收一个汉字；英文：收 1–2 个字母并转大写
/// StatefulWidget：controller 在 initState 创建，onChanged 处理后更新自身 controller
class GlyphField extends StatefulWidget {
  const GlyphField({
    super.key,
    required this.language,
    required this.value,
    required this.onChanged,
  });

  final String language;
  final String value;
  final ValueChanged<String> onChanged;

  @override
  State<GlyphField> createState() => _GlyphFieldState();
}

class _GlyphFieldState extends State<GlyphField> {
  late TextEditingController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.value);
  }

  @override
  void didUpdateWidget(GlyphField oldWidget) {
    super.didUpdateWidget(oldWidget);
    // 父级通过 value 推入新值（如自动填充），只在值真的变了且和 controller 不同时更新
    if (widget.value != oldWidget.value && widget.value != _ctrl.text) {
      _ctrl.value = TextEditingValue(
        text: widget.value,
        selection: TextSelection.collapsed(offset: widget.value.length),
      );
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return TextField(
      controller: _ctrl,
      maxLength: 2,
      decoration: InputDecoration(
        labelText: l.pluginBuilderGlyph,
        counterText: '',
        border: const OutlineInputBorder(),
      ),
      style: AppText.heading.copyWith(color: c.textPrimary),
      onChanged: (raw) {
        String processed;
        if (widget.language == 'zh') {
          // 只保留最后一个汉字（CJK Unified Ideographs）
          final han = RegExp(r'[\u4e00-\u9fff]');
          final matches = han.allMatches(raw).toList();
          processed = matches.isNotEmpty ? matches.last.group(0)! : _ctrl.text;
        } else {
          final letters = raw.replaceAll(RegExp(r'[^A-Za-z]'), '');
          final trimmed = letters.length > 2 ? letters.substring(0, 2) : letters;
          processed = trimmed.toUpperCase();
        }
        // 把处理后的值写回 controller（不触发 onChanged）
        _ctrl.value = TextEditingValue(
          text: processed,
          selection: TextSelection.collapsed(offset: processed.length),
        );
        widget.onChanged(processed);
      },
    );
  }
}
