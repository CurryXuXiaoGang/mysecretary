import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/plugin_page.dart';
import '../../providers/plugin_page_provider.dart';
import '../../theme/app_theme.dart';
import 'widgets/plugin_block_view.dart';

/// 通用插件页：用同一个页面渲染任何插件的说明书
class PluginPageScreen extends ConsumerWidget {
  const PluginPageScreen({super.key, required this.pluginId});

  final String pluginId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(pluginPageProvider(pluginId));
    return Scaffold(
      appBar: AppBar(title: Text(state.page?.title ?? context.l10n.pluginsTitle)),
      body: _buildBody(context, ref, state),
    );
  }

  Widget _buildBody(BuildContext context, WidgetRef ref, PluginPageState state) {
    if (state.loading) {
      return const Center(child: CircularProgressIndicator());
    }

    if (state.error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                state.error!,
                style: AppText.body.copyWith(color: context.colors.textSecondary),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () => ref.read(pluginPageProvider(pluginId).notifier).load(),
                child: Text(context.l10n.commonRetry),
              ),
            ],
          ),
        ),
      );
    }

    final page = state.page;
    if (page == null) return const SizedBox.shrink();

    return SingleChildScrollView(
      // 底下留出系统导航栏的地方：最后一条记录、点它出来的按钮都不压在导航栏下面
      padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom),
      child: PluginBlocksView(
        blocks: page.blocks,
        busy: state.busy,
        onAction: (PluginAction action, {String? text}) async {
          // app:open_detail 由 App 本地处理，不发给服务端
          if (action.isAppAction) {
            if (action.id == 'app:open_detail') {
              final result =
                  await context.push<dynamic>('/plugins/$pluginId');
              if (result == 'deleted' && context.mounted) {
                if (context.canPop()) {
                  context.pop();
                } else {
                  context.go('/plugins');
                }
              }
            }
            return;
          }
          final toast = await ref
              .read(pluginPageProvider(pluginId).notifier)
              .runAction(action, text: text);
          if (toast != null && context.mounted) {
            ScaffoldMessenger.of(context)
                .showSnackBar(SnackBar(content: Text(toast)));
          }
        },
      ),
    );
  }
}
