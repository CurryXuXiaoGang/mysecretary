import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin.dart';
import '../../../../models/plugin_page.dart';
import '../../../../models/recipe_draft.dart';
import '../plugin_block_view.dart';
import '../plugin_chat_card_view.dart';
import '../plugin_detail_parts.dart';

/// 步骤 6（7/7）：预览——四个标签页展示后端返回的预览数据
/// 父级需提供 DefaultTabController(length: 4, ...)
class PreviewStep extends StatelessWidget {
  const PreviewStep({
    super.key,
    required this.preview,
    required this.onRetry,
  });

  final RecipePreview preview;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;

    return Column(
      children: [
        TabBar(
          tabs: [
            Tab(text: l.pluginBuilderTabDetail),
            Tab(text: l.pluginBuilderTabPage),
            Tab(text: l.pluginBuilderTabDaily),
            Tab(text: l.pluginBuilderTabChat),
          ],
        ),
        Expanded(
          child: TabBarView(
            children: [
              // 详情页标签
              SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    PluginDetailHeader(detail: preview.detail),
                    const SizedBox(height: 16),
                    PluginDetailSections(detail: preview.detail),
                  ],
                ),
              ),
              // 插件页标签
              SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: PluginBlocksView(
                  blocks: preview.page.blocks,
                  onAction: (_, {String? text}) async {},
                ),
              ),
              // 每日卡片标签
              preview.dailyCard != null
                  ? SingleChildScrollView(
                      padding: const EdgeInsets.all(16),
                      child: PluginChatCardView(
                        record: PluginCardRecord(
                          pluginId: preview.detail.summary.id,
                          pluginName: preview.detail.summary.name,
                          card: preview.dailyCard!,
                        ),
                        onOpenPlugin: () {},
                        dailyCard: true,
                      ),
                    )
                  : Center(child: Text(l.pluginBuilderNoDailyCard)),
              // 聊天里标签
              ListView(
                padding: const EdgeInsets.all(16),
                children: preview.examples
                    .map((e) => Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: Text(l.pluginBuilderSayExample(e)),
                        ))
                    .toList(),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
