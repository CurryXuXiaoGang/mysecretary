import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin.dart';
import '../../../../theme/app_theme.dart';

/// 颜色选择器：一排点，选中的用主色外圈（2 px 边框，2 px 间距，仿 CSS outline-offset）
class ColorDots extends StatelessWidget {
  const ColorDots({
    super.key,
    required this.colors,
    required this.selected,
    required this.onChanged,
  });

  final List<String> colors;
  final String selected;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final primaryColor = context.colors.primary;
    // 点击区域 40×40，里面画 32 的圈：外圈 2 px 边框、2 px 间距（对应 outline-offset），中间 24 的点
    return Wrap(
      children: [
        for (final (i, hex) in colors.indexed)
          Semantics(
            container: true,
            button: true,
            selected: hex == selected,
            label: context.l10n.pluginBuilderColorN(i + 1),
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => onChanged(hex),
              child: SizedBox(
                width: 40,
                height: 40,
                child: Center(
                  child: Container(
                    width: 32,
                    height: 32,
                    padding: const EdgeInsets.all(4),
                    decoration: hex == selected
                        ? BoxDecoration(shape: BoxShape.circle, border: Border.all(color: primaryColor, width: 2))
                        : null,
                    child: DecoratedBox(
                      decoration: BoxDecoration(color: PluginIcon(glyph: '', color: hex).colorValue, shape: BoxShape.circle),
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
