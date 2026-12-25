import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_icon_view.dart';
import 'builder_controller.dart';
import 'builder_input.dart';
import 'builder_parts.dart';
import 'color_dots.dart';

/// 图标上的字：中文留最后输入的一个汉字，英文留前两个字母、转大写
String cleanGlyph(String raw, String language) {
  if (language == 'zh') return RegExp(r'[\u4e00-\u9fff]').allMatches(raw).lastOrNull?.group(0) ?? '';
  final letters = raw.replaceAll(RegExp(r'[^A-Za-z]'), '').toUpperCase();
  return letters.length > 2 ? letters.substring(0, 2) : letters;
}

/// 名字，和收成一行的图标、颜色、简介：都替用户配好了，点"改"才展开；有没填好的就展开，填好了才能收起
class BasicsFields extends StatefulWidget {
  const BasicsFields(this.controller, {super.key});

  final BuilderController controller;

  @override
  State<BasicsFields> createState() => _BasicsFieldsState();
}

class _BasicsFieldsState extends State<BasicsFields> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    final l = context.l10n;
    final colors = context.colors;
    final draft = c.draft;
    final bad = ['icon.glyph', 'icon.color', 'intro'].any((path) => c.issueAt(path) != null);
    if (bad) _open = true;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 12,
      children: [
        BuilderInput(
          label: l.pluginBuilderName,
          value: draft.name,
          max: c.info.limits['name'],
          issue: c.issueAt('name'),
          onChanged: (v) => c.edit((d) => d.name = v),
        ),
        BuilderCard(
          padding: const EdgeInsets.fromLTRB(12, 6, 4, 6),
          child: Row(
            spacing: 10,
            children: [
              PluginIconView(icon: PluginIcon(glyph: draft.glyph, color: draft.color)),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(draft.intro, style: AppText.caption.copyWith(color: colors.textPrimary)),
                    Text(l.pluginBuilderReady, style: AppText.caption.copyWith(color: colors.textWeak)),
                  ],
                ),
              ),
              TextButton(
                onPressed: bad ? null : () => setState(() => _open = !_open),
                child: Text(_open ? l.pluginBuilderCollapse : l.pluginBuilderChange, style: AppText.captionStrong),
              ),
            ],
          ),
        ),
        if (_open) ...[
          BuilderInput(
            label: l.pluginBuilderIntro,
            value: draft.intro,
            max: c.info.limits[c.language == 'zh' ? 'introZh' : 'introEn'],
            issue: c.issueAt('intro'),
            onChanged: (v) => c.edit((d) => d.intro = v),
          ),
          BuilderInput(
            label: l.pluginBuilderGlyph,
            value: draft.glyph,
            issue: c.issueAt('icon.glyph'),
            clean: (raw) => cleanGlyph(raw, c.language),
            cleanAtOnce: c.language != 'zh',
            onChanged: (v) => c.edit((d) => d.glyph = v),
          ),
          Text(l.pluginBuilderColor, style: AppText.captionStrong.copyWith(color: colors.textSecondary)),
          ColorDots(colors: c.info.colors, selected: draft.color, onChanged: (hex) => c.edit((d) => d.color = hex)),
        ],
      ],
    );
  }
}
