import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../l10n/app_localizations.dart';
import '../../models/plugin.dart';
import '../../providers/plugin_builder_provider.dart';
import '../../providers/plugins_provider.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';
import 'widgets/market_list.dart';
import 'widgets/plugin_icon_view.dart';

/// 插件目录列表页 /plugins
class PluginListPage extends ConsumerStatefulWidget {
  const PluginListPage({super.key});

  @override
  ConsumerState<PluginListPage> createState() => _PluginListPageState();
}

class _PluginListPageState extends ConsumerState<PluginListPage> {
  /// 是否显示市场标签（false = 我的插件，true = 市场）
  bool _showMarket = false;

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(pluginsProvider);
    final c = context.colors;
    final l = context.l10n;
    final builderAsync = ref.watch(pluginBuilderInfoProvider);
    final canCreate = builderAsync.valueOrNull?.canCreate ?? false;
    final hasMarket = builderAsync.valueOrNull?.market ?? false;

    return Scaffold(
      appBar: AppBar(
        title: hasMarket
            ? _TabSwitch(
                showMarket: _showMarket,
                onChanged: (v) => setState(() => _showMarket = v),
              )
            : Text(l.pluginsAll),
        actions: [
          if (!_showMarket && !canCreate && (builderAsync.valueOrNull?.canRemote ?? false))
            TextButton(
              onPressed: () => context.push('/plugins/new?remote=1'),
              child: Text(l.remoteEntry),
            ),
          if (!_showMarket && canCreate)
            TextButton(
              onPressed: () => context.push('/plugins/new'),
              child: Text(l.pluginBuilderNew),
            ),
        ],
      ),
      body: _showMarket ? const MarketList() : _buildMyList(context, state, c, l, canCreate),
    );
  }

  Widget _buildMyList(
    BuildContext context,
    PluginsState state,
    AppColors c,
    AppLocalizations l,
    bool canCreate,
  ) {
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
        final intro = Text(
          plugin.intro,
          style: AppText.caption.copyWith(color: c.textSecondary),
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        );
        final tags = [
          if (plugin.mine && plugin.needsFix)
            _Tag(l.pluginTagNeedsFix, warning: true)
          else if (plugin.mine)
            _Tag(l.pluginTagMine),
          if (plugin.isPlan) _Tag(l.pluginKindPlan),
        ];
        // 两个标签都放右边，名字就没地方写了：像详情页那样放到简介下面
        final below = tags.length > 1;
        return ListTile(
          leading: PluginIconView(icon: plugin.icon),
          title: Text(plugin.name, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
          subtitle: below
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 4,
                  children: [intro, Wrap(spacing: 4, runSpacing: 4, children: tags)],
                )
              : intro,
          trailing: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (!below) ...tags,
              if (plugin.needsAccount && !plugin.unavailable) _Tag(l.pluginNeedsAccount),
              if (plugin.needsAccount && plugin.connection != null) ...[
                const SizedBox(width: 6),
                _connectionStatusText(plugin.connection!, l, c),
              ] else if (plugin.installed) ...[
                const SizedBox(width: 6),
                Icon(Icons.check_circle_outline, color: c.success, size: 18),
                const SizedBox(width: 4),
                Text(l.pluginInstalled, style: AppText.caption.copyWith(color: c.success)),
              ] else if (!plugin.unavailable) ...[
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
              _deleteBroken(context, plugin);
            }
          },
        );
      },
    );
  }

  Future<void> _deleteBroken(BuildContext context, PluginSummary plugin) async {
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
      await ref.read(pluginsProvider.notifier).delete(plugin.id);
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
    }
  }
}

/// AppBar 中的「我的插件 / 市场」双标签切换
class _TabSwitch extends StatelessWidget {
  const _TabSwitch({required this.showMarket, required this.onChanged});

  final bool showMarket;
  final void Function(bool) onChanged;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final c = context.colors;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        _Tab(
          label: l.pluginMarketTabMine,
          selected: !showMarket,
          onTap: () => onChanged(false),
          c: c,
        ),
        const SizedBox(width: 4),
        _Tab(
          label: l.pluginMarketTabMarket,
          selected: showMarket,
          onTap: () => onChanged(true),
          c: c,
        ),
      ],
    );
  }
}

class _Tab extends StatelessWidget {
  const _Tab({required this.label, required this.selected, required this.onTap, required this.c});

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final AppColors c;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        decoration: BoxDecoration(
          color: selected ? c.primary : Colors.transparent,
          borderRadius: AppRadius.full,
        ),
        child: Text(
          label,
          style: AppText.body.copyWith(
            color: selected ? c.onPrimary : c.textSecondary,
            fontWeight: selected ? FontWeight.w600 : FontWeight.normal,
          ),
        ),
      ),
    );
  }
}

/// 插件的小标签；warning 是要用户动手改的
class _Tag extends StatelessWidget {
  const _Tag(this.text, {this.warning = false});

  final String text;
  final bool warning;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(color: warning ? c.warningSoft : c.subtle, borderRadius: AppRadius.full),
      child: Text(text, style: AppText.micro.copyWith(color: warning ? c.warning : c.textWeak)),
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
