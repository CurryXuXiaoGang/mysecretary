import 'package:flutter/material.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/plugin.dart';
import '../../../theme/app_theme.dart';

/// 卸载、删除插件之前要说清楚的几句，一句一段。详情页和设置里的管理页共用
class ConfirmNotes extends StatelessWidget {
  const ConfirmNotes.uninstall(this.plugin, {super.key}) : _deleting = false;
  const ConfirmNotes.delete(this.plugin, {super.key}) : _deleting = true;

  final PluginSummary plugin;
  final bool _deleting;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final notes = _deleting
        ? [l.pluginDeleteConfirm, if (plugin.hasPlan) l.pluginDeletePlanNote]
        // 方案不保存数据，排好的任务是用户自己的，卸载不删；又记东西又有计划的，两句都说
        : [
            if (!plugin.isPlan) l.pluginUninstallConfirm,
            if (plugin.isPlan || plugin.hasPlan) l.pluginUninstallConfirmPlan,
          ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      spacing: 8,
      children: [
        for (final note in notes) Text(note, style: AppText.body.copyWith(color: context.colors.textSecondary)),
      ],
    );
  }
}
