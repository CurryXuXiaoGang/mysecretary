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
        final controller = _controller ??= _start(info);
        return ListenableBuilder(listenable: controller, builder: (_, __) => _page(l, controller));
      },
    );
  }

  BuilderController _start(BuilderInfo info) => BuilderController(info, ref.read(languageProvider).code);

  Future<void> _save(BuilderController c) async {
    final id = await c.save();
    if (id == null || !mounted) return;
    await ref.read(pluginsProvider.notifier).load();
    if (mounted) context.pushReplacement('/plugins/$id');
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
                if (!isMore) ...[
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
