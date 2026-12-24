import 'package:flutter/material.dart';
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
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: colors.map((hex) {
        final icon = PluginIcon(glyph: '', color: hex);
        final isSelected = hex == selected;
        // 外层容器：24（点）+ 4（2px 间距×2）+ 4（2px 边框×2）= 32px
        // 边框在 32px 外层上，内层 24px 点居中，视觉间距 = (32-4-24)/2 = 2px，对应 outline-offset:2px
        return GestureDetector(
          onTap: () => onChanged(hex),
          child: Container(
            width: 32,
            height: 32,
            decoration: isSelected
                ? BoxDecoration(
                    shape: BoxShape.circle,
                    border: Border.all(color: primaryColor, width: 2),
                  )
                : null,
            alignment: Alignment.center,
            child: Container(
              width: 24,
              height: 24,
              decoration: BoxDecoration(
                color: icon.colorValue,
                shape: BoxShape.circle,
              ),
            ),
          ),
        );
      }).toList(),
    );
  }
}
