import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/recipe_draft.dart';
import '../../providers/language_provider.dart';
import '../../providers/plugin_builder_provider.dart';
import '../../theme/app_theme.dart';
import 'widgets/builder/template_step.dart';
import 'widgets/builder/basics_step.dart';
import 'widgets/builder/record_step.dart';
import 'widgets/builder/abilities_step.dart';
import 'widgets/builder/daily_step.dart';
import 'widgets/builder/page_step.dart';

/// 自建插件构建器（七步表单，遵循 onboarding_page.dart 的 _step + switch 模式）
class PluginBuilderPage extends ConsumerStatefulWidget {
  const PluginBuilderPage({super.key, this.pluginId, this.templateId});

  /// 有则编辑模式（_step 从 1 开始）
  final String? pluginId;
  /// 新建模式下预选的模板 id
  final String? templateId;

  @override
  ConsumerState<PluginBuilderPage> createState() => _PluginBuilderPageState();
}

class _PluginBuilderPageState extends ConsumerState<PluginBuilderPage> {
  late int _step;
  RecipeDraft _draft        = RecipeDraft();
  String? _selectedTemplateId;
  String? _nameError;
  bool _loading             = false;
  int _draftVersion         = 0;     // key：模板选择或数据加载后 ++ 触发步骤 widget 重建
  String _language          = 'zh';  // 插件包语言；新建=UI语言，编辑=包语言
  bool _hasRecords          = false; // 编辑时 DB 是否已有记录（Task 8.5 写入）
  RecipePreview? _preview;           // Task 8.5 预览结果
  String? _previewError;             // Task 8.5 预览错误

  @override
  void initState() {
    super.initState();
    _step = widget.pluginId != null ? 1 : 0;
    _selectedTemplateId = widget.templateId;
    if (widget.pluginId != null) {
      _loadExisting();
    }
  }

  Future<void> _loadExisting() async {
    // Task 8.5 实现：调 getRecipe，设置 _draft / _hasRecords / _language / _draftVersion++
    // 占位，sec-F4b.md 完整实现
  }

  void _prev() {
    if (_step > (widget.pluginId != null ? 1 : 0)) {
      setState(() => _step--);
    }
  }

  void _next(BuilderInfo info) {
    if (_step == 1) {
      if (_draft.name.trim().isEmpty) {
        setState(() => _nameError = 'required');
        return;
      }
      final nameMax = info.limits['name'] ?? 12;
      if (_draft.name.length > nameMax) {
        setState(() => _nameError = 'tooLong');
        return;
      }
      setState(() => _nameError = null);
    }
    if (_step < 6) {
      setState(() => _step++);
      if (_step == 6) _loadPreview();   // 刚进入步骤 6 时加载预览（Task 8.5 实现）
    } else {
      _save(info);
    }
  }

  Future<void> _loadPreview() async {
    // Task 8.5 实现
  }

  Future<void> _save(BuilderInfo info) async {
    // Task 8.5 实现
  }

  @override
  Widget build(BuildContext context) {
    final l      = context.l10n;
    final uiLang = ref.watch(languageProvider).code;
    final builderAsync = ref.watch(pluginBuilderInfoProvider);

    return builderAsync.when(
      loading: () => Scaffold(
        appBar: AppBar(title: Text(widget.pluginId != null
            ? l.pluginBuilderTitleEdit
            : l.pluginBuilderTitleNew)),
        body: const Center(child: CircularProgressIndicator()),
      ),
      error: (e, _) => Scaffold(
        appBar: AppBar(),
        body: Center(child: Text(e.toString())),
      ),
      data: (info) => _buildPage(context, l, info, uiLang),
    );
  }

  Widget _buildPage(BuildContext context, dynamic l, BuilderInfo info, String uiLang) {
    final isEdit = widget.pluginId != null;
    final minStep = isEdit ? 1 : 0;

    return Scaffold(
      appBar: AppBar(
        title: Text(isEdit ? l.pluginBuilderTitleEdit : l.pluginBuilderTitleNew),
        automaticallyImplyLeading: false,
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 16),
            child: Text('${_step + 1}/7', style: AppText.captionStrong),
          ),
        ],
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              LinearProgressIndicator(value: (_step + 1) / 7),
              const SizedBox(height: 32),
              Expanded(child: _buildStep(l, info, uiLang)),
              Padding(
                padding: const EdgeInsets.only(bottom: 24),
                child: _step > minStep
                    ? Row(
                        children: [
                          Expanded(
                            child: SizedBox(
                              height: 52,
                              child: OutlinedButton(
                                onPressed: _prev,
                                child: Text(l.pluginBuilderPrev),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: SizedBox(
                              height: 52,
                              child: FilledButton(
                                onPressed: _loading ? null : () => _next(info),
                                child: Text(_step < 6
                                    ? l.pluginBuilderNext
                                    : l.pluginBuilderSave),
                              ),
                            ),
                          ),
                        ],
                      )
                    : SizedBox(
                        width: double.infinity,
                        height: 52,
                        child: FilledButton(
                          onPressed: () => _next(info),
                          child: Text(l.pluginBuilderNext),
                        ),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildStep(dynamic l, BuilderInfo info, String uiLang) {
    // 插件语言：编辑时用包语言，新建时用当前 UI 语言
    final lang = widget.pluginId != null ? _language : uiLang;

    switch (_step) {
      case 0:
        return TemplateStep(
          templates: info.templates,
          selectedId: _selectedTemplateId,
          onSelected: (tpl) {
            setState(() {
              _selectedTemplateId = tpl.id;
              _draft = RecipeDraft.fromJson(tpl.draft.toJson());
              _draftVersion++;   // 触发各步骤 widget 重建，controller 重新 initState
            });
          },
        );
      case 1:
        return BasicsStep(
          key: ValueKey(_draftVersion),   // 模板切换或数据加载后重建
          draft: _draft,
          language: lang,
          colors: info.colors,
          limits: info.limits,
          nameError: _nameError == 'required'
              ? l.pluginBuilderRequired
              : _nameError == 'tooLong'
                  ? l.pluginBuilderTooLong(info.limits['name'] ?? 12)
                  : null,
          onDraftChanged: (d) => setState(() => _draft = d),
        );
      case 2:
        return RecordStep(
          key: ValueKey(_draftVersion),
          draft: _draft,
          limits: info.limits,
          hasRecords: _hasRecords,
          onDraftChanged: (d) => setState(() => _draft = d),
        );
      case 3:
        return AbilitiesStep(
          key: ValueKey(_draftVersion),
          draft: _draft,
          limits: info.limits,
          onDraftChanged: (d) => setState(() => _draft = d),
        );
      case 4:
        return DailyStep(
          key: ValueKey(_draftVersion),
          draft: _draft,
          limits: info.limits,
          onDraftChanged: (d) => setState(() => _draft = d),
        );
      case 5:
        return PageStep(
          key: ValueKey(_draftVersion),
          draft: _draft,
          limits: info.limits,
          onDraftChanged: (d) => setState(() => _draft = d),
        );
      case 6:
        // Task 8.5 实现
        return const Center(child: CircularProgressIndicator());
      default:
        return const SizedBox();
    }
  }
}
