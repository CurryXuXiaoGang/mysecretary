import 'package:flutter/material.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin_page.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_chat_card_view.dart';
import 'limit_decoration.dart';

class DailyStep extends StatefulWidget {
  const DailyStep({
    super.key,
    required this.draft,
    required this.limits,
    required this.onDraftChanged,
  });

  final RecipeDraft draft;
  final Map<String, int> limits;
  final ValueChanged<RecipeDraft> onDraftChanged;

  @override
  State<DailyStep> createState() => _DailyStepState();
}

class _DailyStepState extends State<DailyStep> {
  late RecipeDraft _draft;
  late TextEditingController _poolController;
  late TextEditingController _promptController;

  @override
  void initState() {
    super.initState();
    _draft = widget.draft;
    _poolController   = TextEditingController(text: _draft.pool.join('\n'));
    _promptController = TextEditingController(text: _draft.dailyPrompt);
  }

  @override
  void dispose() {
    _poolController.dispose();
    _promptController.dispose();
    super.dispose();
  }

  void _emit() => widget.onDraftChanged(_draft);

  /// 从草稿构建每日卡片预览积木
  List<PluginBlock> _buildPreviewBlocks(AppLocalizations l) {
    switch (_draft.daily) {
      case RecipeDailySource.none:
        return [];
      case RecipeDailySource.pool:
        final line = _draft.pool.isNotEmpty
            ? _draft.pool.first
            : l.pluginBuilderPoolHint;
        return [TextBlock(text: line)];
      case RecipeDailySource.model:
        return [TextBlock(text: l.pluginBuilderModelPlaceholder)];
      case RecipeDailySource.recordsSummary:
        final lines = <String>[l.pluginBuilderPreviewToday(2)];
        for (final f in _draft.fields) {
          final lbl = f.label.isNotEmpty ? f.label : '—';
          if (f.type == RecipeFieldType.number) {
            lines.add(l.pluginBuilderPreviewSumField(lbl, 2, f.unit, 6));
          } else if (f.type == RecipeFieldType.boolean) {
            lines.add(l.pluginBuilderPreviewStreakField(lbl, 3));
          }
        }
        return [TextBlock(text: lines.join('\n'))];
    }
  }

  /// 内容池 helperText：行数超限或任一行超长时显示错误，否则显示 poolHint
  String _poolHelperText(AppLocalizations l) {
    final poolMax = widget.limits['pool'] ?? 100;
    final itemMax = widget.limits['poolItem'] ?? 200;
    if (_draft.pool.length > poolMax) return l.pluginBuilderTooManyPool(poolMax);
    if (_draft.pool.any((item) => item.length > itemMax)) {
      return l.pluginBuilderPoolItemTooLong(itemMax);
    }
    return l.pluginBuilderPoolHint;
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final promptMax = widget.limits['prompt'] ?? 500;

    final previewBlocks = _buildPreviewBlocks(l);
    final showPreview = _draft.daily != RecipeDailySource.none;

    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.pluginBuilderDailyTitle,
              style: AppText.title.copyWith(color: c.textPrimary)),
          const SizedBox(height: 12),
          RadioListTile<RecipeDailySource>(
            value: RecipeDailySource.none,
            groupValue: _draft.daily,
            title: Text(l.pluginBuilderDailyNone),
            contentPadding: EdgeInsets.zero,
            onChanged: (v) { setState(() { _draft.daily = v!; }); _emit(); },
          ),
          RadioListTile<RecipeDailySource>(
            value: RecipeDailySource.pool,
            groupValue: _draft.daily,
            title: Text(l.pluginBuilderDailyPool),
            contentPadding: EdgeInsets.zero,
            onChanged: (v) { setState(() { _draft.daily = v!; }); _emit(); },
          ),
          RadioListTile<RecipeDailySource>(
            value: RecipeDailySource.model,
            groupValue: _draft.daily,
            title: Text(l.pluginBuilderDailyModel),
            contentPadding: EdgeInsets.zero,
            onChanged: (v) { setState(() { _draft.daily = v!; }); _emit(); },
          ),
          if (_draft.hasRecord)
            RadioListTile<RecipeDailySource>(
              value: RecipeDailySource.recordsSummary,
              groupValue: _draft.daily,
              title: Text(l.pluginBuilderDailySummary),
              contentPadding: EdgeInsets.zero,
              onChanged: (v) { setState(() { _draft.daily = v!; }); _emit(); },
            ),
          if (_draft.daily == RecipeDailySource.pool) ...[
            const SizedBox(height: 8),
            TextField(
              controller: _poolController,
              maxLines: 6,
              decoration: InputDecoration(
                labelText: l.pluginBuilderDailyPool,
                helperText: _poolHelperText(l),
                border: const OutlineInputBorder(),
              ),
              onChanged: (v) {
                _draft.pool = v.split('\n').where((s) => s.isNotEmpty).toList();
                _emit();
                setState(() {}); // refresh pool count + preview
              },
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Radio<String>(
                  value: 'sequential',
                  groupValue: _draft.poolOrder,
                  onChanged: (v) {
                    setState(() { _draft.poolOrder = v!; }); _emit();
                  },
                ),
                Text(l.pluginBuilderPoolOrderSequential),
                const SizedBox(width: 16),
                Radio<String>(
                  value: 'random',
                  groupValue: _draft.poolOrder,
                  onChanged: (v) {
                    setState(() { _draft.poolOrder = v!; }); _emit();
                  },
                ),
                Text(l.pluginBuilderPoolOrderRandom),
              ],
            ),
          ],
          if (_draft.daily == RecipeDailySource.model) ...[
            const SizedBox(height: 8),
            TextField(
              controller: _promptController,
              maxLines: 4,
              decoration: limitDecoration(
                context,
                label: l.pluginBuilderPrompt,
                length: _promptController.text.length,
                max: promptMax,
                isDense: false,
              ).copyWith(border: const OutlineInputBorder()),
              onChanged: (v) { _draft.dailyPrompt = v; _emit(); setState(() {}); },
            ),
          ],
          // 底部本地预览：daily != none 时显示 PluginChatCardView
          // （ProviderScope 由外层 App 根或测试中的 ProviderScope 提供，这里不再嵌套）
          if (showPreview) ...[
            const SizedBox(height: 16),
            Text(l.pluginBuilderPreviewLabel,
                style: AppText.captionStrong.copyWith(color: c.textSecondary)),
            const SizedBox(height: 8),
            PluginChatCardView(
              record: PluginCardRecord(
                pluginId: 'preview',
                pluginName: _draft.name.isNotEmpty ? _draft.name : '…',
                card: PluginChatCard(blocks: previewBlocks),
              ),
              onOpenPlugin: () {},
              dailyCard: true,
            ),
          ],
        ],
      ),
    );
  }
}
