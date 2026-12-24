import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_icon_view.dart';
import '../../../../models/plugin.dart';
import 'color_dots.dart';
import 'glyph_field.dart';

/// 步骤 1：名字、一句话简介、图标字形、颜色，底部是"做出来的样子"（图标、名字、简介）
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
  /// 用户是否手动编辑过图标字；初始时若草稿已有图标字（编辑模式）则视为已编辑
  late bool _glyphEdited;

  @override
  void initState() {
    super.initState();
    _nameCtrl  = TextEditingController(text: widget.draft.name);
    _introCtrl = TextEditingController(text: widget.draft.intro);
    _glyphEdited = widget.draft.glyph.isNotEmpty;
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _introCtrl.dispose();
    super.dispose();
  }

  /// 名字变化时，若用户还没有手动编辑过图标字，则自动取名字第一个合法字符：
  /// zh → 名字中第一个汉字（U+4E00–U+9FFF）；en → 名字中第一个字母（转大写）。
  /// 找不到合法字符时不改图标字。
  void _maybeAutoFillGlyph(RecipeDraft draft, String name) {
    if (_glyphEdited) return;
    final String newGlyph;
    if (widget.language == 'zh') {
      final m = RegExp(r'[\u4e00-\u9fff]').firstMatch(name);
      if (m == null) return;
      newGlyph = m.group(0)!;
    } else {
      final m = RegExp(r'[A-Za-z]').firstMatch(name);
      if (m == null) return;
      newGlyph = m.group(0)!.toUpperCase();
    }
    draft.glyph = newGlyph;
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
              _maybeAutoFillGlyph(draft, v);  // 自动填图标字（未编辑时）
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
          const SizedBox(height: 16),
          // 字形
          GlyphField(
            language: widget.language,
            value: draft.glyph,
            onChanged: (v) {
              _glyphEdited = true;   // 用户手动编辑，之后名字变化不再自动填
              draft.glyph = v;
              widget.onDraftChanged(draft);
            },
          ),
          const SizedBox(height: 16),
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
          // 底部本地预览：图标、名字、简介，和插件列表里的一行一样
          Container(
            key: const ValueKey('basics-preview'),
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: c.card,
              borderRadius: AppRadius.md,
              border: Border.all(color: c.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(l.pluginBuilderPreviewLabel,
                    style: AppText.captionStrong.copyWith(color: c.textSecondary)),
                const SizedBox(height: 8),
                Row(
                  children: [
                    PluginIconView(icon: PluginIcon(glyph: draft.glyph, color: draft.color)),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(draft.name.isNotEmpty ? draft.name : '…',
                              style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
                          if (draft.intro.isNotEmpty)
                            Text(draft.intro,
                                style: AppText.caption.copyWith(color: c.textSecondary)),
                        ],
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
