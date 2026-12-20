import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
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

    return Scaffold(
      appBar: AppBar(title: const Text('全部插件')),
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
                  if (plugin.needsAccount)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                      child: Text('需要连接账号', style: AppText.micro.copyWith(color: c.textWeak)),
                    ),
                  if (plugin.installed) ...[
                    const SizedBox(width: 6),
                    Icon(Icons.check_circle_outline, color: c.success, size: 18),
                    const SizedBox(width: 4),
                    Text('已安装', style: AppText.caption.copyWith(color: c.success)),
                  ] else ...[
                    const SizedBox(width: 6),
                    Text('安装', style: AppText.caption.copyWith(color: c.textWeak)),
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
