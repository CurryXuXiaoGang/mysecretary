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
import 'widgets/builder/plan_steps.dart';
import 'widgets/builder/purpose_step.dart';
import 'widgets/builder/remind_steps.dart';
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
  final _scroll = ScrollController();
  /// 编辑时取不到这个插件的原因
  String? _loadError;

  @override
  void dispose() {
    _controller?.dispose();
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final info = ref.watch(pluginBuilderInfoProvider);
    return info.when(
      // 换了界面语言会重新取。已经打开的不闪成加载中；刚进来的等新的，不拿旧语言的例子
      skipLoadingOnReload: _controller != null,
      loading: () => _message(l, const CircularProgressIndicator()),
      error: (e, _) => _message(l, Text(errorMessageOf(e))),
      data: (info) {
        if (!info.canCreate) return _message(l, Text(l.pluginBuilderCantCreate));
        // 建满了一进来就说，免得填完了才知道存不了
        final max = info.limits['plugins'];
        final mine = ref.watch(pluginsProvider.select((s) => s.plugins.where((p) => p.mine).length));
        if (widget.pluginId == null && (_controller?.untouched ?? true) && max != null && mine >= max) {
          return _message(l, Text(l.pluginBuilderFull(max)));
        }
        // 还没选用途就换成新取回来的；已经在填的不动，保持开始时的语言
        if (_controller case final c? when c.untouched && c.info != info) {
          c.dispose();
          _controller = null;
        }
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
  BuilderController? _new(BuilderInfo info) {
    if (widget.pluginId != null) return null;
    final controller = BuilderController(info, _uiLanguage);
    // 换了界面语言会换一个，不算又打开一次
    if (!_opened) controller.recordStep();
    _opened = true;
    return controller;
  }

  bool _opened = false;

  bool _loading = false;

  Future<void> _loadExisting(BuilderInfo info) async {
    if (_loading) return;
    _loading = true;
    BuilderController? controller;
    String? error;
    try {
      final saved = await ApiService().getRecipe(widget.pluginId!);
      final language = saved.package['language'];
      controller = BuilderController.edit(
        info,
        language == 'zh' || language == 'en' ? language as String : _uiLanguage,
        widget.pluginId!,
        RecipeDraft.fromJson(saved.package),
        // 读不出来的旧插件，后端认不出原来有哪几项，不锁；这里也不锁，才改得好
        hasRecords: saved.hasRecords && !saved.needsFix,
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
    if (c.saving) return; // 同一帧里连点两下，按钮还没来得及变灰
    final id = await c.save();
    if (!mounted) return;
    if (id == null) {
      // 原因写在最上面，保存按钮在最下面：滚回去才看得到
      if (_scroll.hasClients) await _scroll.animateTo(0, duration: const Duration(milliseconds: 200), curve: Curves.easeOut);
      return;
    }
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
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: DefaultTextStyle.merge(textAlign: TextAlign.center, child: child),
          ),
        ),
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
            BuilderStep.planStages => l.pluginBuilderPlanLook,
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
                  controller: _scroll,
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
        null => c.info.canRemote
            ? Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  PurposeStep(c),
                  const SizedBox(height: 12),
                  Card(
                    child: ListTile(
                      title: Text(context.l10n.remoteEntry),
                      subtitle: Text(context.l10n.remoteEntryHint),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => context.push('/plugins/new?remote=1'),
                    ),
                  ),
                ],
              )
            : PurposeStep(c),
        BuilderStep.logSetup => LogSetupStep(c, key: ValueKey(c.exampleId)),
        BuilderStep.logTalk => LogTalkStep(c),
        BuilderStep.logDaily => LogDailyStep(c),
        BuilderStep.dailySetup => DailySetupStep(c),
        BuilderStep.dailyContent => DailyContentStep(c),
        BuilderStep.writeSetup => WriteSetupStep(c, key: ValueKey(c.exampleId)),
        BuilderStep.writeTalk => WriteTalkStep(c),
        BuilderStep.inboxSetup => InboxSetupStep(c),
        BuilderStep.logRemind => LogRemindStep(c),
        BuilderStep.remindSetup => RemindSetupStep(c, key: ValueKey(c.exampleId)),
        BuilderStep.remindTime => RemindTimeStep(c),
        BuilderStep.planWish => PlanWishStep(c, key: ValueKey(c.exampleId)),
        BuilderStep.planStages => PlanStagesStep(c),
        BuilderStep.result => ResultStep(c),
        BuilderStep.more => MoreStep(c),
      };

  /// 键盘弹着，又放不下按钮上方那几行：写出来会把正在写的框挤没了。看屏幕高减去键盘、再除以字号倍数；
  /// 320 到 412 宽的几种手机量下来，到 212 为止，写出来时正在写的那一行都还露得全
  bool get _cramped {
    final keyboard = MediaQuery.viewInsetsOf(context).bottom;
    final scale = MediaQuery.textScalerOf(context).scale(AppText.caption.fontSize!) / AppText.caption.fontSize!;
    return keyboard > 0 && (MediaQuery.sizeOf(context).height - keyboard) / scale < 212;
  }

  Widget _footer(AppLocalizations l, BuilderController c) {
    final issues = c.issues;
    // 正在起草时不催"还差让 AI 起草"
    final quiet = c.drafting || _cramped;
    final isResult = c.step == BuilderStep.result;
    final isMore = c.step == BuilderStep.more;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final line in quiet ? const <String>[] : footerLines(l, issues))
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(line, style: AppText.caption.copyWith(color: context.colors.danger)),
            ),
          ConstrainedBox(
            // 至少 52 高；字号放得很大时跟着变高，不裁字
            constraints: const BoxConstraints(minHeight: 52),
            child: IntrinsicHeight(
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
                      child: Text(switch (c.step) {
                        BuilderStep.result => c.saving ? l.pluginBuilderSaving : l.pluginBuilderSave,
                        BuilderStep.more => l.pluginBuilderDone,
                        _ => l.pluginBuilderNext,
                      }),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
