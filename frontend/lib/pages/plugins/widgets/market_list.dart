import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/plugin.dart';
import '../../../providers/plugin_market_provider.dart';
import '../../../theme/app_theme.dart';
import 'plugin_icon_view.dart';

/// 插件市场列表（列表页的「市场」标签内容）
class MarketList extends ConsumerStatefulWidget {
  const MarketList({super.key});

  @override
  ConsumerState<MarketList> createState() => _MarketListState();
}

class _MarketListState extends ConsumerState<MarketList> {
  String _query = '';

  /// 在那边装了、卸了、审了，回来重取
  Future<void> _open(String path) async {
    await context.push(path);
    if (mounted) await ref.read(marketProvider.notifier).load();
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(marketProvider);
    final c = context.colors;
    final l = context.l10n;

    if (state.loading && state.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (state.error != null && state.items.isEmpty) {
      return Center(
        child: Text(state.error!, style: AppText.body.copyWith(color: c.textSecondary)),
      );
    }

    final allItems = state.items;
    final filtered = _query.isEmpty
        ? allItems
        : allItems.where((p) {
            final q = _query.toLowerCase();
            return p.name.toLowerCase().contains(q) ||
                p.intro.toLowerCase().contains(q) ||
                (p.authorName?.toLowerCase().contains(q) ?? false);
          }).toList();

    return Column(
      children: [
        // 搜索框
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
          child: TextField(
            decoration: InputDecoration(
              hintText: l.pluginMarketSearch,
              hintStyle: AppText.body.copyWith(color: c.textWeak),
              prefixIcon: Icon(Icons.search, color: c.textWeak, size: 20),
              contentPadding: const EdgeInsets.symmetric(vertical: 8),
              border: OutlineInputBorder(
                borderRadius: AppRadius.md,
                borderSide: BorderSide(color: c.border),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: AppRadius.md,
                borderSide: BorderSide(color: c.border),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: AppRadius.md,
                borderSide: BorderSide(color: c.primary),
              ),
            ),
            onChanged: (v) => setState(() => _query = v),
          ),
        ),
        // 列表
        Expanded(
          child: filtered.isEmpty
              ? Center(
                  child: Text(
                    allItems.isEmpty ? l.pluginMarketEmpty : l.pluginMarketNoMatches,
                    style: AppText.body.copyWith(color: c.textSecondary),
                  ),
                )
              : ListView.separated(
                  itemCount: filtered.length + (state.canReview ? 1 : 0),
                  separatorBuilder: (_, __) => Divider(height: 1, color: c.border),
                  itemBuilder: (context, i) {
                    if (i < filtered.length) {
                      return _MarketPluginTile(plugin: filtered[i], onTap: () => _open('/plugins/${filtered[i].id}'));
                    }
                    // 审核入口（canReview 时在最后一行）
                    return _ReviewTile(
                      onTap: () => _open('/plugin/market-review'),
                      pending: state.pending,
                      reports: state.reports,
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _MarketPluginTile extends StatelessWidget {
  const _MarketPluginTile({required this.plugin, required this.onTap});

  final VoidCallback onTap;

  final PluginSummary plugin;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return ListTile(
      leading: PluginIconView(icon: plugin.icon),
      title: Text(plugin.name, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            plugin.intro,
            style: AppText.caption.copyWith(color: c.textSecondary),
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
          if (plugin.authorName != null)
            Text(
              l.pluginMarketAuthor(plugin.authorName!),
              style: AppText.caption.copyWith(color: c.textWeak),
            ),
        ],
      ),
      trailing: plugin.installed
          ? Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.check_circle_outline, color: c.success, size: 18),
                const SizedBox(width: 4),
                Text(l.pluginInstalled, style: AppText.caption.copyWith(color: c.success)),
              ],
            )
          : null,
      onTap: onTap,
    );
  }
}

class _ReviewTile extends StatelessWidget {
  const _ReviewTile({required this.pending, required this.reports, required this.onTap});

  final VoidCallback onTap;

  final int pending;
  final int reports;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return ListTile(
      leading: Icon(Icons.rate_review_outlined, color: c.textSecondary),
      title: Text(l.pluginMarketReview, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
      subtitle: Text(
        l.pluginMarketReviewSubtitle(pending, reports),
        style: AppText.caption.copyWith(color: c.textSecondary),
      ),
      onTap: onTap,
    );
  }
}
