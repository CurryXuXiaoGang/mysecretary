import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../l10n/app_localizations.dart';
import '../../models/plugin.dart';
import '../../providers/plugin_builder_provider.dart';
import '../../providers/plugins_provider.dart';
import '../../services/api_service.dart';
import '../../services/api_error.dart';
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
    final builderAsync = ref.watch(pluginBuilderInfoProvider);
    final canCreate = builderAsync.valueOrNull?.canCreate ?? false;

    return Scaffold(
      appBar: AppBar(
        title: Text(l.pluginsAll),
        actions: [
          if (canCreate)
            TextButton(
              onPressed: () => context.push('/plugins/new'),
              child: Text(l.pluginBuilderNew),
            ),
        ],
      ),
      body: Builder(builder: (context) {
        // 已经有列表的，重取时（比如从后台切回来）不闪，没取到也还是原来的
        if (state.loading && state.plugins.isEmpty) {
          return const Center(child: CircularProgressIndicator());
        }
        if (state.error != null && state.plugins.isEmpty) {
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
                  if (plugin.mine && plugin.needsFix)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration:
                          BoxDecoration(color: c.warningSoft, borderRadius: AppRadius.full),
                      child:
                          Text(l.pluginTagNeedsFix, style: AppText.micro.copyWith(color: c.warning)),
                    )
                  else if (plugin.mine)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                      child: Text(l.pluginTagMine, style: AppText.micro.copyWith(color: c.textWeak)),
                    ),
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
              onTap: () async {
                if (!plugin.needsFix) {
                  context.push('/plugins/${plugin.id}');
                } else if (canCreate) {
                  final saved = await context.push<bool>('/plugins/${plugin.id}/edit');
                  if (saved == true && context.mounted) {
                    context.push('/plugins/${plugin.id}');
                  }
                } else {
                  // 读不出来的插件打不开详情页（后端会说"插件不存在"），不在白名单又改不了：只能在这里删
                  _deleteBroken(context, ref, plugin);
                }
              },
            );
          },
        );
      }),
    );
  }

  Future<void> _deleteBroken(BuildContext context, WidgetRef ref, PluginSummary plugin) async {
    final l = context.l10n;
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(plugin.name),
        content: Text(l.pluginDeleteConfirm),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l.commonCancel)),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(l.pluginDelete)),
        ],
      ),
    );
    if (confirm != true) return;
    try {
      await ApiService().deleteRecipe(plugin.id);
      await ref.read(pluginsProvider.notifier).load();
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
    }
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
