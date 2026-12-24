import 'package:flutter/material.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin_page.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_block_view.dart';
import 'limit_decoration.dart';

class PageStep extends StatefulWidget {
  const PageStep({
    super.key,
    required this.draft,
    this.limits = const {},          // optional；pageText 上限从 limits['pageText'] 取
    required this.onDraftChanged,
  });

  final RecipeDraft draft;
  final Map<String, int> limits;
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
  PluginCard _buildSampleCard(String title, AppLocalizations l) {
    final parts = <String>[];
    for (final f in _draft.fields) {
      final lbl = f.label.isNotEmpty ? f.label : '—';
      switch (f.type) {
        case RecipeFieldType.number:
          parts.add('$lbl: 1${f.unit}');
        case RecipeFieldType.boolean:
          parts.add('$lbl: ${l.pluginBuilderPreviewSampleYes}');
        case RecipeFieldType.choice:
          final val = f.options.isNotEmpty
              ? f.options.first
              : l.pluginBuilderPreviewSampleText;
          parts.add('$lbl: $val');
        case RecipeFieldType.text:
          parts.add('$lbl: ${l.pluginBuilderPreviewSampleText}');
      }
    }
    return PluginCard(
      title: title,
      body: parts.isNotEmpty ? parts.join('  ') : null,
    );
  }

  /// 从草稿构建插件页预览积木
  List<PluginBlock> _buildPreviewBlocks(AppLocalizations l) {
    switch (_draft.page) {
      case RecipePageShow.none:
        return [];
      case RecipePageShow.records:
        return [
          if (_draft.intro.isNotEmpty) TextBlock(text: _draft.intro),
          CardListBlock(items: [
            _buildSampleCard(l.pluginBuilderPreviewSampleToday, l),
            _buildSampleCard(l.pluginBuilderPreviewSampleYesterday, l),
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
    final pageTextMax = widget.limits['pageText'] ?? 500;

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
              decoration: limitDecoration(
                context,
                length: _textController.text.length,
                max: pageTextMax,
                isDense: false,
              ).copyWith(border: const OutlineInputBorder()),
              onChanged: (v) { _draft.pageText = v; _emit(); setState(() {}); },
            ),
          ],
          // 底部本地预览：page != none 时显示 PluginBlocksView
          // （ProviderScope 由外层 App 根或测试中的 ProviderScope 提供，这里不再嵌套）
          if (showPreview) ...[
            const SizedBox(height: 16),
            Text(l.pluginBuilderPreviewLabel,
                style: AppText.captionStrong.copyWith(color: c.textSecondary)),
            const SizedBox(height: 8),
            PluginBlocksView(
              blocks: previewBlocks,
              onAction: (_, {String? text}) async {},
            ),
          ],
        ],
      ),
    );
  }
}
