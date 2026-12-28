import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/plugin.dart';
import '../../../providers/plugin_reminder_provider.dart';
import '../../../services/test_mode.dart';
import '../../../theme/app_theme.dart';
import 'reminder_access.dart';

/// 插件详情页的一行：到点在不在这台手机响，写着哪几天几点；下面是响不了的原因，最多一条
class PhoneReminder extends ConsumerWidget {
  const PhoneReminder({super.key, required this.plugin});

  /// 装着、设了提醒的插件
  final PluginSummary plugin;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final l = context.l10n;
    final status = ref.watch(pluginReminderProvider);
    final off = status?.off.contains(plugin.id) ?? false;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(l.pluginReminderOnThisPhone, style: AppText.body.copyWith(color: c.textPrimary)),
          subtitle: Text(plugin.reminder!.schedule, style: AppText.caption.copyWith(color: c.textSecondary)),
          value: !off,
          // 还没查出来（status 是 null）时不能点：不然这台手机关着的，点了会按错的状态去改
          onChanged: TestMode.active || status == null
              ? null
              : (v) => ref.read(pluginReminderProvider.notifier).setOn(plugin.id, v),
        ),
        ReminderAccess(
          otherwise: status?.full.contains(plugin.id) ?? false
              ? Text(l.pluginReminderFull, style: AppText.caption.copyWith(color: c.danger))
              : const SizedBox.shrink(),
        ),
      ],
    );
  }
}
