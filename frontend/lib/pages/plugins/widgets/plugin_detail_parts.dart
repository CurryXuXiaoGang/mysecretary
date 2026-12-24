import 'package:flutter/material.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/plugin.dart';
import '../../../theme/app_theme.dart';
import 'plugin_icon_view.dart';

/// 插件详情头部：图标 + 名字 + 简介 + "方案"/"我建的"标签 + 可选扩展区（如连接状态）
class PluginDetailHeader extends StatelessWidget {
  const PluginDetailHeader({
    super.key,
    required this.detail,
    this.extra = const [],
  });

  final PluginDetail detail;
  /// 插在标签之后的额外子组件（例如详情页的连接状态行）
  final List<Widget> extra;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        PluginIconView(icon: detail.summary.icon, size: 48),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(detail.summary.name,
                  style: AppText.heading.copyWith(color: c.textPrimary)),
              const SizedBox(height: 2),
              Text(detail.summary.intro,
                  style: AppText.caption.copyWith(color: c.textSecondary)),
              if (detail.summary.isPlan) ...[
                const SizedBox(height: 4),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration:
                      BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                  child: Text(l.pluginKindPlan,
                      style: AppText.micro.copyWith(color: c.textWeak)),
                ),
              ],
              if (detail.summary.mine) ...[
                const SizedBox(height: 4),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration:
                      BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                  child: Text(l.pluginTagMine,
                      style: AppText.micro.copyWith(color: c.textWeak)),
                ),
              ],
              ...extra,
            ],
          ),
        ),
      ],
    );
  }
}

/// 插件详情四段文字区域：说明 + 数据存在哪 + 它会 + 它碰不到
class PluginDetailSections extends StatelessWidget {
  const PluginDetailSections({super.key, required this.detail});

  final PluginDetail detail;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(detail.description,
            style: AppText.body.copyWith(color: c.textPrimary)),
        const SizedBox(height: 20),
        Text(l.pluginDataLocation,
            style: AppText.captionStrong.copyWith(color: c.textSecondary)),
        const SizedBox(height: 8),
        Text(detail.dataLocation,
            style: AppText.body.copyWith(color: c.textPrimary)),
        const SizedBox(height: 20),
        Text(l.pluginWillDo,
            style: AppText.captionStrong.copyWith(color: c.textSecondary)),
        const SizedBox(height: 8),
        for (final s in detail.willDo) _BulletItem(text: s),
        const SizedBox(height: 20),
        Text(l.pluginCannotDo,
            style: AppText.captionStrong.copyWith(color: c.textSecondary)),
        const SizedBox(height: 8),
        for (final s in detail.cannotDo) _BulletItem(text: s),
      ],
    );
  }
}

class _BulletItem extends StatelessWidget {
  const _BulletItem({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 7),
            child: Container(
              width: 4,
              height: 4,
              decoration:
                  BoxDecoration(color: c.textSecondary, shape: BoxShape.circle),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
              child: Text(text,
                  style: AppText.body.copyWith(color: c.textPrimary))),
        ],
      ),
    );
  }
}
