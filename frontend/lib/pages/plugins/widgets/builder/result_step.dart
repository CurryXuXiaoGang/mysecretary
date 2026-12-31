import 'package:flutter/material.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin.dart';
import '../../../../models/plugin_page.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import '../../../../widgets/task_line.dart';
import '../plugin_chart_view.dart';
import '../plugin_chat_card_view.dart';
import 'builder_controller.dart';
import 'builder_flow.dart';
import 'builder_parts.dart';
import 'remind_steps.dart';

/// 最后一步：建好以后是这样。按用户会遇到的场合一块一块画，内容由后端按草稿生成
class ResultStep extends StatelessWidget {
  const ResultStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final c = controller;
    final scenes = c.scenes;
    return StepColumn(
      children: [
        for (final issue in c.rejected) _Rejected(c, issue),
        if (c.failure != null) Text(c.failure!, style: AppText.body.copyWith(color: context.colors.danger)),
        if (c.failure != null && scenes == null)
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton(onPressed: c.reload, child: Text(context.l10n.commonRetry)),
          ),
        if (scenes != null) ..._sceneViews(context.l10n, scenes),
        if (scenes != null || c.rejected.isNotEmpty)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: c.saving ? null : c.openMore,
              child: Text(context.l10n.pluginBuilderMore, style: AppText.captionStrong),
            ),
          )
        else if (c.failure == null && c.rejected.isEmpty)
          const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator())),
      ],
    );
  }

  List<Widget> _sceneViews(AppLocalizations l, List<RecipeScene> scenes) {
    final draft = controller.draft;
    final kind = purposeOf(draft);
    // AI 写的几段对话和"让 AI 写"的几项一一对应，按要求找试写的结果
    final requests = draft.abilities.where((a) => a.action == RecipeAction.askModel).map((a) => a.prompt).iterator;
    Widget cardView(PluginChatCard card) =>
        PluginChatCardView(record: PluginCardRecord(pluginId: '', pluginName: draft.name, card: card));
    final views = <Widget>[];
    for (final scene in scenes) {
      if (views.isNotEmpty) views.add(const Divider());
      final request = scene is ChatScene && scene.ai && requests.moveNext() ? requests.current : null;
      views.add(switch (scene) {
        ChatScene() => _Scene(
            title: kind == PurposeKind.inbox ? l.pluginBuilderSceneStore : l.pluginBuilderSceneChat,
            children: [
              if (scene.say != null) _Bubble.me(_said(l, scene, request)),
              _Bubble.secretary(scene.reply),
              cardView(request == null ? scene.card : _written(scene.card, request)),
              if (scene.alsoAsk != null) StepNote(l.pluginBuilderAlsoAsk(scene.alsoAsk!)),
            ],
          ),
        DailyScene() => _Scene(
            title: l.pluginBuilderSceneDaily,
            children: [
              cardView(scene.ai ? _written(scene.card, draft.dailyPrompt) : scene.card),
              StepNote(l.pluginBuilderSceneDailyNote),
            ],
          ),
        RemindScene() => _Scene(
            title: l.pluginBuilderSceneRemind,
            children: [
              StepNote(scene.schedule),
              LockScreenNotice(
                clock: draft.remindTimes.first,
                icon: PluginIcon(glyph: draft.glyph, color: draft.color),
                title: draft.name,
                text: scene.text,
              ),
              if (scene.answer != null) ...[
                StepNote(l.pluginBuilderSceneRemindNote),
                _Bubble.secretary(scene.text),
                _Bubble.me(scene.answer!),
                _Bubble.secretary(scene.reply!),
                cardView(scene.card!),
              ],
            ],
          ),
        PageScene() => _Scene(
            title: switch (kind) {
              PurposeKind.log => l.pluginBuilderScenePageLog,
              PurposeKind.inbox => l.pluginBuilderScenePageInbox,
              PurposeKind.daily => l.pluginBuilderScenePageLines,
              _ => l.pluginBuilderScenePageOther,
            },
            children: [_PageRows(scene.blocks), StepNote(l.pluginBuilderScenePageNote(draft.name))],
          ),
        OrganizeScene() => _Scene(
            title: l.pluginBuilderSceneOrganize,
            children: [
              if (scene.say != null) _Bubble.me(scene.say!),
              _Bubble.secretary(scene.list),
              _Bubble.me(scene.agree),
              _Bubble.secretary(scene.done),
              if (scene.card != null) cardView(scene.card!),
            ],
          ),
        PlanScene() => _Scene(
            title: l.pluginBuilderScenePlan,
            children: [
              _Bubble.me(scene.say),
              _Bubble.secretary(scene.reply),
              cardView(scene.card),
              _Bubble.me(scene.agree),
              _Bubble.secretary(scene.done, task: TaskLine(title: scene.taskTitle, time: scene.taskTime)),
              StepNote(l.pluginBuilderScenePlanNote),
            ],
          ),
      });
    }
    return views;
  }

  /// 用户说的话；让 AI 写时后面带上给它的内容，显示的是试写结果时就用试写那次给的
  String _said(AppLocalizations l, ChatScene scene, String? request) {
    // 按周练习的 material 是"想练什么"那段话，不是给 AI 写的内容
    if (request == null || controller.purpose?.kind == PurposeKind.practice) return scene.say!;
    final material = controller.triedFor(request)?.material ?? controller.material.trim();
    // 说法本来就以冒号结尾的，不再多加一个
    return material.isEmpty ? scene.say! : l.pluginBuilderSayWith(scene.say!.replaceFirst(RegExp(r'\s*[：:]$'), ''), material);
  }

  /// AI 写的内容：试写过、之后没改过要求就用试写的结果，不然是后端给的占位文字（不用复制）
  PluginChatCard _written(PluginChatCard card, String request) {
    final text = controller.triedFor(request)?.text;
    return PluginChatCard(blocks: [
      for (final block in card.blocks)
        block is TextBlock ? TextBlock(text: text ?? block.text, copyable: text != null) : block,
    ]);
  }
}

/// 后端说不合格的一处：原因，和回到能改的那一步的"去改"
class _Rejected extends StatelessWidget {
  const _Rejected(this.controller, this.issue);

  final BuilderController controller;
  final RecipeIssueInfo issue;

  @override
  Widget build(BuildContext context) => Row(
        children: [
          Expanded(child: Text(issue.reason, style: AppText.body.copyWith(color: context.colors.danger))),
          if (controller.stepFor(issue.path) != null)
            TextButton(
              onPressed: () => controller.fix(issue.path),
              child: Text(context.l10n.pluginBuilderFix, style: AppText.captionStrong),
            ),
        ],
      );
}

class _Scene extends StatelessWidget {
  const _Scene({required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 8,
        children: [Text(title, style: AppText.bodyStrong.copyWith(color: context.colors.textPrimary)), ...children],
      );
}

/// 聊天气泡，样子照 message_bubble.dart
class _Bubble extends StatelessWidget {
  const _Bubble.me(this.text) : me = true, task = null;
  const _Bubble.secretary(this.text, {this.task}) : me = false;

  final String text;
  final bool me;
  /// 写在这句话下面的一条任务
  final TaskLine? task;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    const big = Radius.circular(AppRadius.lgValue);
    const small = Radius.circular(AppRadius.smValue);
    return Align(
      alignment: me ? Alignment.centerRight : Alignment.centerLeft,
      child: FractionallySizedBox(
        widthFactor: 0.88,
        child: Align(
          alignment: me ? Alignment.centerRight : Alignment.centerLeft,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: BoxDecoration(
              color: me ? c.primary : c.card,
              border: me ? null : Border.all(color: c.border),
              borderRadius: BorderRadius.only(
                topLeft: big,
                topRight: big,
                bottomLeft: me ? big : small,
                bottomRight: me ? small : big,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 4,
              children: [
                Text(text, style: AppText.body.copyWith(color: me ? c.onPrimary : c.textPrimary)),
                if (task != null) task!,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// 点开插件看到的内容，照后端给的顺序：图，和一条一行的文字
class _PageRows extends StatelessWidget {
  const _PageRows(this.blocks);

  final List<PluginBlock> blocks;

  @override
  Widget build(BuildContext context) {
    final views = <Widget>[
      for (final block in blocks)
        ...switch (block) {
          final ChartBlock chart => [PluginChartView(chart: chart)],
          CardListBlock(:final items) => items.map(_PageRow.new),
          TextBlock(:final text) => [_PageRow(PluginCard(body: text))],
          _ => const [],
        },
    ];
    return BuilderCard(
      padding: const EdgeInsets.symmetric(horizontal: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (i, view) in views.indexed) ...[
            // 图和下面的第一条是一起的，中间不画线
            if (i > 0 && views[i - 1] is! PluginChartView) const Divider(height: 1),
            Padding(
              padding: view is PluginChartView
                  ? const EdgeInsets.only(top: 12, bottom: 8)
                  : const EdgeInsets.symmetric(vertical: 8),
              child: view,
            ),
          ],
        ],
      ),
    );
  }
}

/// 一条：文字，右边是日期，只写月和日。计划的一段标题下面还有正文：练什么，最后一行是练到什么程度，颜色浅一点
class _PageRow extends StatelessWidget {
  const _PageRow(this.card);

  final PluginCard card;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final PluginCard(:title, :body, :meta) = card;
    final lines = title == null || body == null ? const <String>[] : body.split('\n');
    return Row(
      spacing: 8,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title ?? body ?? '',
                style: (lines.isEmpty ? AppText.body : AppText.captionStrong).copyWith(color: c.textPrimary),
              ),
              for (final (i, line) in lines.indexed)
                Text(
                  line,
                  style: AppText.caption.copyWith(color: i < lines.length - 1 ? c.textPrimary : c.textSecondary),
                ),
            ],
          ),
        ),
        if (meta != null)
          Text(
            meta.replaceFirst(RegExp(r'^\d{4}-'), ''),
            style: AppText.caption.copyWith(color: c.textWeak),
          ),
      ],
    );
  }
}
