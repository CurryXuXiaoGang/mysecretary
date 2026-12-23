import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../l10n/app_localizations.dart';
import '../../models/plugin.dart';
import '../../providers/plugins_provider.dart';
import '../../theme/app_theme.dart';
import 'widgets/plugin_icon_view.dart';

/// 插件目录列表页 /plugins
class PluginListPage extends ConsumerWidget {
  const PluginListPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(pluginsProvider);
    final c = context.colors;
    final l = context.l10n;

    return Scaffold(
      appBar: AppBar(title: Text(l.pluginsAll)),
      body: Builder(builder: (context) {
        if (state.loading) {
          return const Center(child: CircularProgressIndicator());
        }
        if (state.error != null) {
          return Center(
            child: Text(state.error!, style: AppText.body.copyWith(color: c.textSecondary)),
          );
        }
        return ListView.separated(
          itemCount: state.plugins.length,
          separatorBuilder: (_, __) => Divider(height: 1, color: c.border),
          itemBuilder: (context, i) {
            final plugin = state.plugins[i];
            return ListTile(
              leading: PluginIconView(icon: plugin.icon),
              title: Text(plugin.name, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
              subtitle: Text(
                plugin.intro,
                style: AppText.caption.copyWith(color: c.textSecondary),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (plugin.isPlan)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                      child: Text(l.pluginKindPlan, style: AppText.micro.copyWith(color: c.textWeak)),
                    ),
                  if (plugin.needsAccount)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                      child: Text(l.pluginNeedsAccount, style: AppText.micro.copyWith(color: c.textWeak)),
                    ),
                  if (plugin.needsAccount && plugin.connection != null) ...[
                    const SizedBox(width: 6),
                    _connectionStatusText(plugin.connection!, l, c),
                  ] else if (plugin.installed) ...[
                    const SizedBox(width: 6),
                    Icon(Icons.check_circle_outline, color: c.success, size: 18),
                    const SizedBox(width: 4),
                    Text(l.pluginInstalled, style: AppText.caption.copyWith(color: c.success)),
                  ] else ...[
                    const SizedBox(width: 6),
                    Text(l.pluginInstall, style: AppText.caption.copyWith(color: c.textWeak)),
                  ],
                ],
              ),
              onTap: () => context.push('/plugins/${plugin.id}'),
            );
          },
        );
      }),
    );
  }
}

/// 把连接状态映射成样式化的 Text widget；文案通过 l10n 获取
Text _connectionStatusText(
    PluginConnection connection, AppLocalizations l, AppColors c) {
  final String label;
  final Color color;
  switch (connection) {
    case PluginConnection.connected:
      label = l.pluginStatusConnected;
      color = c.success;
    case PluginConnection.needsReauth:
      label = l.pluginStatusNeedsReauth;
      color = c.danger;
    case PluginConnection.none:
      label = l.pluginStatusNotConnected;
      color = c.textWeak;
  }
  return Text(label, style: AppText.caption.copyWith(color: color));
}
