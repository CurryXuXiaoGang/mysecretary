import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin_page.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_block_view.dart';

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

  /// 构建一条样本记录卡片（title 是相对日期，body 由字段类型派生）
  PluginCard _buildSampleCard(String title, dynamic l) {
    final parts = <String>[];
    for (final f in _draft.fields) {
      final lbl = f.label.isNotEmpty ? f.label : '—';
      switch (f.type) {
        case RecipeFieldType.number:
          parts.add('$lbl: 1${f.unit}');
        case RecipeFieldType.boolean:
          parts.add('$lbl: ${l.pluginBuilderPreviewSampleYes as String}');
        case RecipeFieldType.choice:
          final val = f.options.isNotEmpty
              ? f.options.first
              : l.pluginBuilderPreviewSampleText as String;
          parts.add('$lbl: $val');
        case RecipeFieldType.text:
          parts.add('$lbl: ${l.pluginBuilderPreviewSampleText as String}');
      }
    }
    return PluginCard(
      title: title,
      body: parts.isNotEmpty ? parts.join('  ') : null,
    );
  }

  /// 从草稿构建插件页预览积木
  List<PluginBlock> _buildPreviewBlocks(dynamic l) {
    switch (_draft.page) {
      case RecipePageShow.none:
        return [];
      case RecipePageShow.records:
        return [
          if (_draft.intro.isNotEmpty) TextBlock(text: _draft.intro),
          CardListBlock(items: [
            _buildSampleCard(l.pluginBuilderPreviewSampleToday as String, l),
            _buildSampleCard(l.pluginBuilderPreviewSampleYesterday as String, l),
          ]),
        ];
      case RecipePageShow.pool:
        return [
          if (_draft.intro.isNotEmpty) TextBlock(text: _draft.intro),
          for (final line in _draft.pool) TextBlock(text: line),
        ];
      case RecipePageShow.text:
        return [
          if (_draft.intro.isNotEmpty) TextBlock(text: _draft.intro),
          if (_draft.pageText.isNotEmpty) TextBlock(text: _draft.pageText),
        ];
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;

    final previewBlocks = _buildPreviewBlocks(l);
    final showPreview = _draft.page != RecipePageShow.none;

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
          // 底部本地预览：page != none 时显示 PluginBlocksView
          if (showPreview) ...[
            const SizedBox(height: 16),
            Text(l.pluginBuilderPreviewLabel,
                style: AppText.captionStrong.copyWith(color: c.textSecondary)),
            const SizedBox(height: 8),
            ProviderScope(
              child: PluginBlocksView(
                blocks: previewBlocks,
                onAction: (_, {String? text}) async {},
              ),
            ),
          ],
        ],
      ),
    );
  }
}
