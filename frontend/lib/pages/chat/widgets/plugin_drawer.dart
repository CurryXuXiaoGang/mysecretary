import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../l10n/app_localizations.dart';
import '../../../models/plugin.dart';
import '../../../providers/plugins_provider.dart';
import '../../../theme/app_theme.dart';
import '../../plugins/widgets/plugin_icon_view.dart';

class PluginDrawer extends ConsumerWidget {
  const PluginDrawer({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final plugins = ref.watch(pluginsProvider);
    // 用不了的没有插件页可开，只在插件列表里处理
    final installed = plugins.installed.where((p) => !p.unavailable).toList();
    final c = context.colors;
    final l = context.l10n;

    return Drawer(
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
              child: Text(l.pluginsTitle, style: AppText.heading.copyWith(color: c.textPrimary)),
            ),
            const Divider(height: 1),
            Expanded(
              child: installed.isEmpty
                  ? Center(
                      child: Text(l.pluginsEmpty,
                          style: AppText.body.copyWith(color: c.textWeak)),
                    )
                  : ListView.builder(
                      itemCount: installed.length,
                      itemBuilder: (_, i) {
                        final p = installed[i];
                        return ListTile(
                          leading: PluginIconView(icon: p.icon),
                          title: Text(p.name),
                          subtitle: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(p.intro, style: AppText.caption.copyWith(color: c.textSecondary)),
                              if (p.needsAccount && p.connection != null)
                                _drawerConnectionText(p.connection!, l, c),
                            ],
                          ),
                          onTap: () {
                            Navigator.of(context).pop();
                            context.push('/plugin/${p.id}');
                          },
                        );
                      },
                    ),
            ),
            const Divider(height: 1),
            ListTile(
              leading: Icon(Icons.extension_outlined, color: c.textSecondary),
              title: Text(l.pluginsAll),
              trailing: Icon(Icons.chevron_right, color: c.textWeak, size: 20),
              onTap: () {
                Navigator.of(context).pop();
                context.push('/plugins');
              },
            ),
            ListTile(
              leading: Icon(Icons.settings_outlined, color: c.textSecondary),
              title: Text(l.pluginsManage),
              trailing: Icon(Icons.chevron_right, color: c.textWeak, size: 20),
              onTap: () {
                Navigator.of(context).pop();
                context.push('/settings/plugins');
              },
            ),
          ],
        ),
      ),
    );
  }
}

Text _drawerConnectionText(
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
  return Text(label, style: AppText.micro.copyWith(color: color));
}
