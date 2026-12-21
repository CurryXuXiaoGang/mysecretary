import 'package:flutter/material.dart';
import '../../../models/plugin.dart';
import '../../../theme/app_theme.dart';

/// 插件图标：圆角方块背景 + 字形居中
class PluginIconView extends StatelessWidget {
  const PluginIconView({super.key, required this.icon, this.size = 36});

  final PluginIcon icon;
  final double size;

  @override
  Widget build(BuildContext context) {
    // 颜色来自登记表 #RRGGBB，这是唯一允许不经 context.colors 直接使用 Color 的地方
    final color = icon.colorValue;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: color.withOpacity(0.15),
        borderRadius: AppRadius.sm,
      ),
      alignment: Alignment.center,
      child: Text(
        icon.glyph,
        style: TextStyle(fontSize: size * 0.5, color: color),
      ),
    );
  }
}
