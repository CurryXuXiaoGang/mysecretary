import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/recipe_draft.dart';
import '../../providers/language_provider.dart';
import '../../providers/plugin_builder_provider.dart';
import '../../providers/plugins_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../theme/app_theme.dart';
import 'widgets/builder/template_step.dart';
import 'widgets/builder/basics_step.dart';
import 'widgets/builder/record_step.dart';
import 'widgets/builder/abilities_step.dart';
import 'widgets/builder/daily_step.dart';
import 'widgets/builder/page_step.dart';
import 'widgets/builder/preview_step.dart';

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
  bool _hasRecords          = false; // 编辑时 DB 是否已有记录
  RecipePreview? _preview;           // 预览结果
  String? _previewError;             // 预览失败（非 400）时的错误信息
  List<String>? _previewIssues;      // 预览 400 时的 issues（逐条显示）
  bool _loadingExisting     = false; // 编辑模式：正在加载插件包
  String? _loadExistingError;        // 编辑模式：加载失败时的错误信息
  List<String>? _saveIssues;         // 保存 400 时的 issues（逐条显示，标签页上方）
  String? _saveError;                // 保存失败（非 400）时的错误信息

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
    setState(() { _loadingExisting = true; _loadExistingError = null; });
    try {
      final result = await ApiService().getRecipe(widget.pluginId!);
      if (mounted) {
        final uiLang = ref.read(languageProvider).code;
        setState(() {
          _draft           = RecipeDraft.fromJson(result.package);
          _hasRecords      = result.hasRecords;
          _language        = result.package['language'] as String? ?? uiLang;
          _draftVersion++;  // 触发步骤 widget 重建，controller 以新数据重新 initState
          _loadingExisting = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loadExistingError = errorMessageOf(e);
          _loadingExisting   = false;
        });
      }
    }
  }

  void _prev() {
    if (_step > (widget.pluginId != null ? 1 : 0)) {
      setState(() {
        _step--;
        _saveIssues = null;
        _saveError  = null;
      });
    }
  }

  void _next(BuilderInfo info) {
    if (_loadingExisting) return;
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
      if (_step == 6) _loadPreview();   // 刚进入步骤 6 时加载预览
    } else {
      _save(info);
    }
  }

  Future<void> _loadPreview() async {
    setState(() {
      _preview       = null;
      _previewError  = null;
      _previewIssues = null;
      _loading       = true;
    });
    try {
      final p = await ApiService().previewRecipe(_draft.toJson());
      if (mounted) setState(() { _preview = p; _loading = false; });
    } on RecipeInvalidException catch (e) {
      if (mounted) {
        setState(() {
          _previewIssues = e.issues.map((i) => i.reason).toList();
          _loading       = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() { _previewError = errorMessageOf(e); _loading = false; });
      }
    }
  }

  Future<void> _save(BuilderInfo info) async {
    setState(() {
      _loading    = true;
      _saveIssues = null;
      _saveError  = null;
    });
    try {
      if (widget.pluginId != null) {
        await ApiService().updateRecipe(widget.pluginId!, _draft.toJson());
        await ref.read(pluginsProvider.notifier).load();
        if (!mounted) return;
        if (context.canPop()) {
          context.pop(true);
        } else {
          context.go('/plugins/${widget.pluginId}');
        }
      } else {
        final id = await ApiService().createRecipe(_draft.toJson());
        await ref.read(pluginsProvider.notifier).load();
        if (mounted) context.pushReplacement('/plugins/$id');
      }
    } on RecipeInvalidException catch (e) {
      if (!mounted) return;
      setState(() {
        _saveIssues = e.issues.map((i) => i.reason).toList();
        _loading    = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saveError = errorMessageOf(e);
        _loading   = false;
      });
    }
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
        body: Center(child: Text(errorMessageOf(e))),
      ),
      data: (info) => _buildPage(context, l, info, uiLang),
    );
  }

  Widget _buildPage(BuildContext context, AppLocalizations l, BuilderInfo info, String uiLang) {
    final isEdit  = widget.pluginId != null;
    final minStep = isEdit ? 1 : 0;

    return Scaffold(
      appBar: AppBar(
        title: Text(isEdit ? l.pluginBuilderTitleEdit : l.pluginBuilderTitleNew),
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
                                onPressed: _loading ? null : _prev,
                                child: Text(l.pluginBuilderPrev),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: SizedBox(
                              height: 52,
                              child: FilledButton(
                                onPressed: (_loading ||
                                        _loadingExisting ||
                                        (_step == 6 && _preview == null))
                                    ? null
                                    : () => _next(info),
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

  Widget _buildStep(AppLocalizations l, BuilderInfo info, String uiLang) {
    // 编辑模式：等待加载现有插件包
    if (_loadingExisting) return const Center(child: CircularProgressIndicator());
    if (_loadExistingError != null) {
      return Center(
        child: Text(_loadExistingError!,
            style: AppText.body.copyWith(color: context.colors.textSecondary)),
      );
    }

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
        // 预览加载中
        if (_loading) return const Center(child: CircularProgressIndicator());

        // 预览失败（逐条显示 400 issues，或通用错误 + 重试）
        if (_previewIssues != null || _previewError != null) {
          final c = context.colors;
          return Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (_previewIssues != null)
                  ...(_previewIssues!.map((r) => Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child:
                            Text(r, style: AppText.body.copyWith(color: c.danger)),
                      )))
                else
                  Text(_previewError!,
                      style: AppText.body.copyWith(color: c.danger)),
                const SizedBox(height: 16),
                OutlinedButton(
                  onPressed: _loadPreview,
                  child: Text(l.commonRetry),
                ),
              ],
            ),
          );
        }

        // 还没加载完（理论上不会走到这里，但做防御）
        if (_preview == null) {
          return const Center(child: CircularProgressIndicator());
        }

        // 预览成功：保存错误（如有）显示在标签页上方，然后是 PreviewStep
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (_saveIssues != null) ...[
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: _saveIssues!
                      .map((r) => Padding(
                            padding: const EdgeInsets.only(bottom: 2),
                            child: Text(r,
                                style: AppText.body
                                    .copyWith(color: context.colors.danger)),
                          ))
                      .toList(),
                ),
              ),
            ] else if (_saveError != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(_saveError!,
                    style: AppText.body
                        .copyWith(color: context.colors.danger)),
              ),
            Expanded(
              child: DefaultTabController(
                length: 4,
                child: PreviewStep(preview: _preview!, onRetry: _loadPreview),
              ),
            ),
          ],
        );
      default:
        return const SizedBox();
    }
  }
}
