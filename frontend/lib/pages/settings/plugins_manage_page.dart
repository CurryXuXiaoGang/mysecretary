import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../models/plugin.dart';
import '../../providers/plugins_provider.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';
import '../plugins/widgets/plugin_icon_view.dart';

/// 已安装插件管理页，路由 /settings/plugins
class PluginsManagePage extends ConsumerWidget {
  const PluginsManagePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final installed = ref.watch(pluginsProvider).installed;
    final c = context.colors;

    return Scaffold(
      appBar: AppBar(title: const Text('已安装的插件')),
      body: installed.isEmpty
          ? Center(
              child: Text('还没有安装插件',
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
                    child: const Text('卸载'),
                  ),
                );
              },
            ),
    );
  }

  Future<void> _uninstall(
      BuildContext context, WidgetRef ref, PluginSummary plugin) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('卸载 ${plugin.name}'),
        content: const Text('卸载后，这个插件为你保存的数据会被删除'),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          TextButton(
              onPressed: () => Navigator.pop(ctx, true), child: const Text('卸载')),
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
