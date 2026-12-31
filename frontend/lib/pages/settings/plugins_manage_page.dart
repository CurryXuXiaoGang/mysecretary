import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/plugin.dart';
import '../../providers/plugins_provider.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';
import '../plugins/widgets/confirm_notes.dart';
import '../plugins/widgets/plugin_icon_view.dart';

/// 已安装插件管理页，路由 /settings/plugins
class PluginsManagePage extends ConsumerWidget {
  const PluginsManagePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final installed = ref.watch(pluginsProvider).installed;
    final c = context.colors;
    final l = context.l10n;

    return Scaffold(
      appBar: AppBar(title: Text(l.pluginsInstalledTitle)),
      body: installed.isEmpty
          ? Center(
              child: Text(l.pluginsEmpty,
                  style: AppText.body.copyWith(color: c.textWeak)))
          : ListView.builder(
              itemCount: installed.length,
              itemBuilder: (ctx, i) {
                final p = installed[i];
                return ListTile(
                  leading: PluginIconView(icon: p.icon),
                  title: Text(p.name),
                  subtitle:
                      Text(p.intro, style: AppText.caption.copyWith(color: c.textSecondary)),
                  trailing: TextButton(
                    onPressed: () => _uninstall(context, ref, p),
                    style: TextButton.styleFrom(foregroundColor: c.danger),
                    child: Text(l.pluginUninstall),
                  ),
                );
              },
            ),
    );
  }

  Future<void> _uninstall(
      BuildContext context, WidgetRef ref, PluginSummary plugin) async {
    final l = context.l10n;
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l.pluginUninstallTitle(plugin.name)),
        scrollable: true, // 小屏加大字号时放不下
        content: ConfirmNotes.uninstall(plugin),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false), child: Text(l.commonCancel)),
          TextButton(
              onPressed: () => Navigator.pop(ctx, true), child: Text(l.pluginUninstall)),
        ],
      ),
    );
    if (confirm != true) return;
    try {
      await ref.read(pluginsProvider.notifier).uninstall(plugin.id);
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(errorMessageOf(e))),
      );
    }
  }
}
