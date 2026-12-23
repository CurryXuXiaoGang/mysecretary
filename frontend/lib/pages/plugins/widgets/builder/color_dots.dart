import 'package:flutter/material.dart';
import '../../../../models/plugin.dart';
import '../../../../theme/app_theme.dart';

/// 颜色选择器：一排点，当前选中的加主色外圈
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
        return GestureDetector(
          onTap: () => onChanged(hex),
          child: Container(
            width: 32,
            height: 32,
            decoration: BoxDecoration(
              color: icon.colorValue,
              shape: BoxShape.circle,
              border: isSelected
                  ? Border.all(color: primaryColor, width: 2)
                  : null,
              boxShadow: isSelected
                  ? [BoxShadow(color: icon.colorValue.withOpacity(0.4), blurRadius: 6)]
                  : null,
            ),
          ),
        );
      }).toList(),
    );
  }
}
