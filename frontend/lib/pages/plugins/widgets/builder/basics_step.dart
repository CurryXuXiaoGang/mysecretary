import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_icon_view.dart';
import '../../../../models/plugin.dart';
import 'color_dots.dart';
import 'glyph_field.dart';

/// 步骤 1：名字、图标字形、颜色、一句话简介，以及实时图标预览
/// StatefulWidget：_nameCtrl / _introCtrl 在 initState 创建，dispose 时释放
/// 父级通过 key: ValueKey(_draftVersion) 在模板选择或编辑数据加载后触发重建
class BasicsStep extends StatefulWidget {
  const BasicsStep({
    super.key,
    required this.draft,
    required this.language,
    required this.colors,
    required this.limits,
    required this.nameError,
    required this.onDraftChanged,
  });

  final RecipeDraft draft;
  final String language;         // 'zh' 或 'en'；影响字形规则和简介字数限制
  final List<String> colors;
  final Map<String, int> limits;
  final String? nameError;
  final ValueChanged<RecipeDraft> onDraftChanged;

  @override
  State<BasicsStep> createState() => _BasicsStepState();
}

class _BasicsStepState extends State<BasicsStep> {
  late TextEditingController _nameCtrl;
  late TextEditingController _introCtrl;

  @override
  void initState() {
    super.initState();
    _nameCtrl  = TextEditingController(text: widget.draft.name);
    _introCtrl = TextEditingController(text: widget.draft.intro);
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _introCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final nameMax  = widget.limits['name']    ?? 12;
    final introMax = widget.language == 'zh'
        ? (widget.limits['introZh'] ?? 30)
        : (widget.limits['introEn'] ?? 80);
    final draft = widget.draft;

    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // 实时图标预览
          Center(
            child: Column(
              children: [
                PluginIconView(
                  icon: PluginIcon(glyph: draft.glyph, color: draft.color),
                  size: 56,
                ),
                const SizedBox(height: 6),
                Text(l.pluginBuilderPreviewLabel,
                    style: AppText.caption.copyWith(color: c.textSecondary)),
              ],
            ),
          ),
          const SizedBox(height: 20),
          // 颜色
          Text(l.pluginBuilderColor,
              style: AppText.captionStrong.copyWith(color: c.textSecondary)),
          const SizedBox(height: 8),
          ColorDots(
            colors: widget.colors,
            selected: draft.color,
            onChanged: (hex) {
              draft.color = hex;
              widget.onDraftChanged(draft);
            },
          ),
          const SizedBox(height: 16),
          // 字形
          GlyphField(
            language: widget.language,
            value: draft.glyph,
            onChanged: (v) {
              draft.glyph = v;
              widget.onDraftChanged(draft);
            },
          ),
          const SizedBox(height: 16),
          // 名字
          TextField(
            controller: _nameCtrl,
            decoration: InputDecoration(
              labelText: l.pluginBuilderName,
              errorText: widget.nameError,
              helperText: _nameCtrl.text.length > nameMax
                  ? l.pluginBuilderTooLong(nameMax)
                  : null,
              counterText: '${_nameCtrl.text.length}/$nameMax',
              counterStyle: AppText.micro.copyWith(color: c.textWeak),
              border: const OutlineInputBorder(),
            ),
            onChanged: (v) {
              draft.name = v;
              widget.onDraftChanged(draft);
            },
          ),
          const SizedBox(height: 16),
          // 简介
          TextField(
            controller: _introCtrl,
            decoration: InputDecoration(
              labelText: l.pluginBuilderIntro,
              helperText: _introCtrl.text.length > introMax
                  ? l.pluginBuilderTooLong(introMax)
                  : null,
              counterText: '${_introCtrl.text.length}/$introMax',
              counterStyle: AppText.micro.copyWith(color: c.textWeak),
              border: const OutlineInputBorder(),
            ),
            onChanged: (v) {
              draft.intro = v;
              widget.onDraftChanged(draft);
            },
          ),
        ],
      ),
    );
  }
}
