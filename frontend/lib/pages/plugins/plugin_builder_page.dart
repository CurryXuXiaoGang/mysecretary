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
import 'widgets/builder/builder_controller.dart';
import 'widgets/builder/builder_flow.dart';
import 'widgets/builder/builder_texts.dart';
import 'widgets/builder/daily_steps.dart';
import 'widgets/builder/inbox_steps.dart';
import 'widgets/builder/log_steps.dart';
import 'widgets/builder/more_step.dart';
import 'widgets/builder/purpose_step.dart';
import 'widgets/builder/result_step.dart';
import 'widgets/builder/write_steps.dart';

/// 新建、编辑插件：先选用途，再走这一类的几步，最后看建好以后的样子
class PluginBuilderPage extends ConsumerStatefulWidget {
  const PluginBuilderPage({super.key, this.pluginId});

  /// 有就是编辑这个插件
  final String? pluginId;

  @override
  ConsumerState<PluginBuilderPage> createState() => _PluginBuilderPageState();
}

class _PluginBuilderPageState extends ConsumerState<PluginBuilderPage> {
  BuilderController? _controller;
  /// 编辑时取不到这个插件的原因
  String? _loadError;

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final info = ref.watch(pluginBuilderInfoProvider);
    return info.when(
      skipLoadingOnReload: true,
      loading: () => _message(l, const CircularProgressIndicator()),
      error: (e, _) => _message(l, Text(errorMessageOf(e))),
      data: (info) {
        if (!info.canCreate) return _message(l, Text(l.pluginBuilderCantCreate));
        final controller = _controller ??= _new(info);
        if (controller == null) {
          if (_loadError != null) return _message(l, _retry(l));
          _loadExisting(info);
          return _message(l, const CircularProgressIndicator());
        }
        return ListenableBuilder(listenable: controller, builder: (_, __) => _page(l, controller));
      },
    );
  }

  String get _uiLanguage => ref.read(languageProvider).code;

  /// 新建马上能开始；编辑要先取回这个插件现在的内容
  BuilderController? _new(BuilderInfo info) =>
      widget.pluginId == null ? BuilderController(info, _uiLanguage) : null;

  bool _loading = false;

  Future<void> _loadExisting(BuilderInfo info) async {
    if (_loading) return;
    _loading = true;
    BuilderController? controller;
    String? error;
    try {
      final saved = await ApiService().getRecipe(widget.pluginId!);
      controller = BuilderController.edit(
        info,
        saved.package['language'] as String? ?? _uiLanguage,
        widget.pluginId!,
        RecipeDraft.fromJson(saved.package),
        hasRecords: saved.hasRecords,
      );
    } catch (e) {
      error = errorMessageOf(e);
    }
    _loading = false;
    if (!mounted) return controller?.dispose();
    setState(() {
      _controller = controller;
      _loadError = error;
    });
  }

  Widget _retry(AppLocalizations l) => Column(
        mainAxisSize: MainAxisSize.min,
        spacing: 12,
        children: [
          Text(_loadError!, style: AppText.body),
          OutlinedButton(
            onPressed: () => setState(() => _loadError = null),
            child: Text(l.commonRetry),
          ),
        ],
      );

  Future<void> _save(BuilderController c) async {
    final id = await c.save();
    if (id == null || !mounted) return;
    await ref.read(pluginsProvider.notifier).load();
    if (!mounted) return;
    // 编辑是从详情页或列表进来的，回去，true 让那一页重新取内容；没有上一页就直接去详情页
    if (widget.pluginId != null && context.canPop()) {
      context.pop(true);
    } else {
      context.pushReplacement('/plugins/$id');
    }
  }

  Widget _message(AppLocalizations l, Widget child) => Scaffold(
        appBar: AppBar(title: Text(widget.pluginId == null ? l.pluginBuilderTitleNew : l.pluginBuilderTitleEdit)),
        body: Center(child: child),
      );

  Widget _page(AppLocalizations l, BuilderController c) {
    final step = c.step;
    final progress = c.progress;
    return PopScope(
      canPop: c.atEntry,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) c.back();
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text(switch (step) {
            null => l.pluginBuilderTitleNew,
            BuilderStep.result => l.pluginBuilderResultTitle,
            BuilderStep.more => l.pluginBuilderMore,
            _ => c.purpose!.title,
          }),
          actions: [
            Padding(
              padding: const EdgeInsets.only(right: 16),
              child: Text(
                step == null ? l.pluginBuilderFirstStep : progress == null ? '' : '${progress.$1}/${progress.$2}',
                style: AppText.captionStrong,
              ),
            ),
          ],
        ),
        body: SafeArea(
          child: Column(
            children: [
              LinearProgressIndicator(value: step == null ? 0.08 : progress == null ? 1 : progress.$1 / progress.$2),
              Expanded(
                child: SingleChildScrollView(
                  key: ValueKey(step),
                  padding: const EdgeInsets.fromLTRB(20, 20, 20, 12),
                  child: SizedBox(width: double.infinity, child: _body(c)),
                ),
              ),
              if (step != null) _footer(l, c),
            ],
          ),
        ),
      ),
    );
  }

  Widget _body(BuilderController c) => switch (c.step) {
        null => PurposeStep(c),
        BuilderStep.logSetup => LogSetupStep(c, key: ValueKey(c.exampleId)),
        BuilderStep.logTalk => LogTalkStep(c),
        BuilderStep.logDaily => LogDailyStep(c),
        BuilderStep.dailySetup => DailySetupStep(c),
        BuilderStep.dailyContent => DailyContentStep(c),
        BuilderStep.writeSetup => WriteSetupStep(c, key: ValueKey(c.exampleId)),
        BuilderStep.writeTalk => WriteTalkStep(c),
        BuilderStep.inboxSetup => InboxSetupStep(c),
        BuilderStep.result => ResultStep(c),
        BuilderStep.more => MoreStep(c),
      };

  Widget _footer(AppLocalizations l, BuilderController c) {
    final issues = c.issues;
    final isResult = c.step == BuilderStep.result;
    final isMore = c.step == BuilderStep.more;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final line in footerLines(l, issues))
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(line, style: AppText.caption.copyWith(color: context.colors.danger)),
            ),
          SizedBox(
            height: 52,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (!isMore && !c.atEntry) ...[
                  Expanded(
                    child: OutlinedButton(onPressed: c.saving ? null : c.back, child: Text(l.pluginBuilderPrev)),
                  ),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  child: FilledButton(
                    onPressed: isResult ? (c.canSave ? () => _save(c) : null) : (issues.isEmpty ? c.next : null),
                    child: Text(isResult ? l.pluginBuilderSave : isMore ? l.pluginBuilderDone : l.pluginBuilderNext),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
