import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin_page.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_chat_card_view.dart';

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
  List<PluginBlock> _buildPreviewBlocks(dynamic l) {
    switch (_draft.daily) {
      case RecipeDailySource.none:
        return [];
      case RecipeDailySource.pool:
        final line = _draft.pool.isNotEmpty
            ? _draft.pool.first
            : l.pluginBuilderPoolHint as String;
        return [TextBlock(text: line)];
      case RecipeDailySource.model:
        return [TextBlock(text: l.pluginBuilderModelPlaceholder as String)];
      case RecipeDailySource.recordsSummary:
        final lines = <String>[l.pluginBuilderPreviewToday(2) as String];
        for (final f in _draft.fields) {
          final lbl = f.label.isNotEmpty ? f.label : '—';
          if (f.type == RecipeFieldType.number) {
            lines.add(l.pluginBuilderPreviewSumField(lbl, 2, f.unit, 6) as String);
          } else if (f.type == RecipeFieldType.boolean) {
            lines.add(l.pluginBuilderPreviewStreakField(lbl, 3) as String);
          }
        }
        return [TextBlock(text: lines.join('\n'))];
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;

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
                helperText: l.pluginBuilderPoolHint,
                border: const OutlineInputBorder(),
              ),
              onChanged: (v) {
                _draft.pool = v.split('\n').where((s) => s.isNotEmpty).toList();
                _emit();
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
              decoration: InputDecoration(
                labelText: l.pluginBuilderPrompt,
                border: const OutlineInputBorder(),
              ),
              onChanged: (v) { _draft.dailyPrompt = v; _emit(); },
            ),
          ],
          // 底部本地预览：daily != none 时显示 PluginChatCardView
          if (showPreview) ...[
            const SizedBox(height: 16),
            Text(l.pluginBuilderPreviewLabel,
                style: AppText.captionStrong.copyWith(color: c.textSecondary)),
            const SizedBox(height: 8),
            ProviderScope(
              child: PluginChatCardView(
                record: PluginCardRecord(
                  pluginId: 'preview',
                  pluginName: _draft.name.isNotEmpty ? _draft.name : '…',
                  card: PluginChatCard(blocks: previewBlocks),
                ),
                onOpenPlugin: () {},
                dailyCard: true,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
