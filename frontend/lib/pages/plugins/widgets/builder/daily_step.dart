import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';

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

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;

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
          const SizedBox(height: 16),
          // 底部本地预览（Task 8.5 填入后端生成的卡片内容）
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: c.card,
              borderRadius: AppRadius.md,
              border: Border.all(color: c.border),
            ),
            child: Text(l.pluginBuilderPreviewLabel,
                style: AppText.captionStrong.copyWith(color: c.textSecondary)),
          ),
        ],
      ),
    );
  }
}
