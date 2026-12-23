import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';

class PageStep extends StatefulWidget {
  const PageStep({
    super.key,
    required this.draft,
    required this.onDraftChanged,
  });

  final RecipeDraft draft;
  final ValueChanged<RecipeDraft> onDraftChanged;

  @override
  State<PageStep> createState() => _PageStepState();
}

class _PageStepState extends State<PageStep> {
  late RecipeDraft _draft;
  late TextEditingController _textController;

  @override
  void initState() {
    super.initState();
    _draft = widget.draft;
    _textController = TextEditingController(text: _draft.pageText);
  }

  @override
  void dispose() {
    _textController.dispose();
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
          Text(l.pluginBuilderPageTitle,
              style: AppText.title.copyWith(color: c.textPrimary)),
          const SizedBox(height: 12),
          RadioListTile<RecipePageShow>(
            value: RecipePageShow.none,
            groupValue: _draft.page,
            title: Text(l.pluginBuilderPageNone),
            contentPadding: EdgeInsets.zero,
            onChanged: (v) { setState(() { _draft.page = v!; }); _emit(); },
          ),
          if (_draft.hasRecord)
            RadioListTile<RecipePageShow>(
              value: RecipePageShow.records,
              groupValue: _draft.page,
              title: Text(l.pluginBuilderPageRecords),
              contentPadding: EdgeInsets.zero,
              onChanged: (v) { setState(() { _draft.page = v!; }); _emit(); },
            ),
          if (_draft.daily == RecipeDailySource.pool)
            RadioListTile<RecipePageShow>(
              value: RecipePageShow.pool,
              groupValue: _draft.page,
              title: Text(l.pluginBuilderPagePool),
              contentPadding: EdgeInsets.zero,
              onChanged: (v) { setState(() { _draft.page = v!; }); _emit(); },
            ),
          RadioListTile<RecipePageShow>(
            value: RecipePageShow.text,
            groupValue: _draft.page,
            title: Text(l.pluginBuilderPageText),
            contentPadding: EdgeInsets.zero,
            onChanged: (v) { setState(() { _draft.page = v!; }); _emit(); },
          ),
          if (_draft.page == RecipePageShow.text) ...[
            const SizedBox(height: 8),
            TextField(
              controller: _textController,
              maxLines: 4,
              decoration: const InputDecoration(
                border: OutlineInputBorder(),
              ),
              onChanged: (v) { _draft.pageText = v; _emit(); },
            ),
          ],
          const SizedBox(height: 16),
          // 底部本地预览（Task 8.5 填入后端生成的插件页内容）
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
