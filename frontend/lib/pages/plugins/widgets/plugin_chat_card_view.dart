import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/plugin_page.dart';
import '../../../services/link_opener.dart';
import '../../../theme/app_theme.dart';
import '../../../widgets/copy_actions.dart';
import 'plugin_chart_view.dart';

/// 聊天气泡中的插件卡片：只渲染 text / card_list / notice / chart 四种积木
class PluginChatCardView extends ConsumerWidget {
  const PluginChatCardView({
    super.key,
    required this.record,
    this.onOpenPlugin,
    this.dailyCard = false,
  });

  final PluginCardRecord record;
  /// 不给就没有"打开插件"（新建插件时画样子用）
  final VoidCallback? onOpenPlugin;
  final bool dailyCard;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final l = context.l10n;
    return Container(
      decoration: BoxDecoration(
        color: c.card,
        borderRadius: AppRadius.md,
        border: Border.all(color: c.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // 卡片头部：插件名 + 每日卡片标签（可选）
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
            child: Row(
              children: [
                Flexible(
                  child: Text(
                    record.pluginName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppText.captionStrong.copyWith(color: c.textSecondary),
                  ),
                ),
                if (dailyCard) ...[
                  const SizedBox(width: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(color: c.primarySoft, borderRadius: AppRadius.full),
                    child: Text(l.pluginDailyCardLabel, style: AppText.micro.copyWith(color: c.primary)),
                  ),
                ],
              ],
            ),
          ),
          // 卡片内容积木
          for (final block in record.card.blocks) _renderBlock(context, ref, block, c),
          // 底部打开插件入口
          if (onOpenPlugin == null)
            const SizedBox(height: 6)
          else
            GestureDetector(
              onTap: onOpenPlugin,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
                child: Text(l.pluginOpenPlugin, style: AppText.captionStrong.copyWith(color: c.primary)),
              ),
            ),
        ],
      ),
    );
  }

  Widget _renderBlock(BuildContext context, WidgetRef ref, PluginBlock block, AppColors c) {
    return switch (block) {
      TextBlock(:final text, :final copyable) => CopyOnLongPress(
        text: text,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(text, style: AppText.body.copyWith(color: c.textPrimary)),
              if (copyable) CopyTextLink(text: text),
            ],
          ),
        ),
      ),
      CardListBlock(:final items) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        child: Column(
          children: [
            for (final card in items)
              _ChatCardItem(card: card),
          ],
        ),
      ),
      NoticeBlock(:final warning, :final text) => CopyOnLongPress(
        text: text,
        child: Container(
          margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: warning ? c.warningSoft : c.primarySoft,
            borderRadius: AppRadius.sm,
          ),
          child: Text(text, style: AppText.caption.copyWith(color: warning ? c.warning : c.primary)),
        ),
      ),
      final ChartBlock chart => Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 6),
        child: PluginChartView(chart: chart),
      ),
      // 聊天卡片只含以上四种；其他类型已被服务端校验拦截，此处防御性忽略
      _ => const SizedBox.shrink(),
    };
  }
}

class _ChatCardItem extends ConsumerWidget {
  const _ChatCardItem({required this.card});
  final PluginCard card;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    return CopyOnLongPress(
      text: card.copyContent,
      child: Container(
        margin: const EdgeInsets.only(bottom: 6),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.sm),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (card.title != null)
              Text(card.title!, style: AppText.captionStrong.copyWith(color: c.textPrimary)),
            if (card.body != null) ...[
              const SizedBox(height: 2),
              Text(card.body!, style: AppText.caption.copyWith(color: c.textSecondary)),
            ],
            if (card.link != null) ...[
              const SizedBox(height: 4),
              GestureDetector(
                onTap: () => openLinkOrToast(context, ref, card.link!.url),
                child: Text(
                  card.link!.label ?? card.link!.url,
                  style: AppText.caption.copyWith(color: c.primary),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
