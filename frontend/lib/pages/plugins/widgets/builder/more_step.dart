import 'package:flutter/material.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../models/recipe_plan_draft.dart';
import '../../../../theme/app_theme.dart';
import 'basics_fields.dart';
import 'builder_chips.dart';
import 'builder_controller.dart';
import 'builder_flow.dart';
import 'builder_input.dart';
import 'builder_parts.dart';
import 'daily_steps.dart';
import 'plan_stages.dart';
import 'record_fields.dart';
import 'remind_steps.dart';

/// 更多设置：一页列出全部选项，给想混着搭的人；检查和各步是同一份
class MoreStep extends StatelessWidget {
  const MoreStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final c = controller;
    return StepColumn(
      children: [
        _Part(title: l.pluginBuilderPartBasics, child: BasicsFields(c)),
        _Part(title: l.pluginBuilderPartSaves, child: _Saves(c)),
        _Part(title: l.pluginBuilderPartDoes, child: _Does(c)),
        _Part(title: l.pluginBuilderPartDaily, child: _Daily(c)),
        _Part(title: l.pluginBuilderPartPage, child: _Page(c)),
        _Part(title: l.pluginBuilderPartRemind, child: MoreRemind(c)),
        _Part(title: l.pluginBuilderPartPlan, child: _Plan(c)),
      ],
    );
  }
}

class _Part extends StatelessWidget {
  const _Part({required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 8,
        children: [
          Text(title, style: AppText.bodyStrong.copyWith(color: context.colors.textPrimary)),
          child,
          const Divider(height: 16),
        ],
      );
}

/// 要不要记东西，每次记什么
class _Saves extends StatelessWidget {
  const _Saves(this.controller);

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final saves = controller.draft.hasRecord;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        BuilderChips(
          options: [
            (true, l.pluginBuilderSavesYes),
            // 已经有记录的不能改成不记
            if (controller.recorded.isEmpty) (false, l.pluginBuilderSavesNo),
          ],
          selected: saves,
          onSelected: (v) => controller.edit((d) {
            d.hasRecord = v;
            if (v && d.fields.isEmpty) d.fields.add(RecipeFieldDraft());
          }),
        ),
        if (saves) RecordFields(controller),
      ],
    );
  }
}

/// 选了不记东西、这一项却要用到记下的东西：在它旁边标出来，不用猜是哪几项
class _UsesSaves extends StatelessWidget {
  const _UsesSaves(this.controller, this.path);

  final BuilderController controller;
  final String path;

  @override
  Widget build(BuildContext context) => controller.issueAt(path)?.problem == BuilderProblem.saves
      ? Text(context.l10n.pluginBuilderUsesSaves, style: AppText.caption.copyWith(color: context.colors.danger))
      : const SizedBox.shrink();
}

/// 秘书会做的几件事
class _Does extends StatelessWidget {
  const _Does(this.controller);

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final c = controller;
    final abilities = c.draft.abilities;
    final max = c.info.limits['abilities'] ?? abilities.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        for (final (i, a) in abilities.indexed) _AbilityCard(c, i, key: ObjectKey(a)),
        if (abilities.length < max)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () => c.edit((d) => d.abilities.add(
                  RecipeAbilityDraft(action: d.hasRecord ? RecipeAction.addRecord : RecipeAction.askModel))),
              child: Text(l.pluginBuilderAddDoes(max), style: AppText.captionStrong),
            ),
          ),
      ],
    );
  }
}

class _AbilityCard extends StatelessWidget {
  const _AbilityCard(this.controller, this.index, {super.key});

  final BuilderController controller;
  final int index;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final colors = context.colors;
    final c = controller;
    final a = c.draft.abilities[index];
    void edit(void Function(RecipeAbilityDraft a) change) => c.edit((d) => change(d.abilities[index]));
    final byAi = a.action == RecipeAction.askModel || a.action == RecipeAction.suggestTasks;
    // 整理成任务带的是还存着的全部，天数只表示"带"；让 AI 写带最近几天的，以前设过的照旧，没有就是 7 天
    final days = a.action == RecipeAction.suggestTasks
        ? (c.info.limits['recentDays'] ?? 31)
        : a.recentDays > 0 ? a.recentDays : 7;
    return BuilderCard(
      padding: const EdgeInsets.fromLTRB(12, 4, 8, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 8,
        children: [
          Row(
            children: [
              Expanded(
                child: DropdownButton<RecipeAction>(
                  key: ValueKey('ability-$index-action'),
                  value: a.action,
                  isExpanded: true,
                  underline: const SizedBox.shrink(),
                  style: AppText.body.copyWith(color: colors.textPrimary),
                  items: [
                    for (final action in RecipeAction.values)
                      DropdownMenuItem(value: action, child: Text(_actionName(l, action), overflow: TextOverflow.ellipsis)),
                  ],
                  onChanged: (v) {
                    if (v != a.action) c.does(index, v!); // 又选了一遍原来的不算
                  },
                ),
              ),
              IconButton(
                key: ValueKey('ability-$index-remove'),
                tooltip: l.pluginDelete,
                icon: const Icon(Icons.close, size: 20),
                onPressed: () => c.edit((d) => d.abilities.removeAt(index)),
              ),
            ],
          ),
          _UsesSaves(c, 'abilities.$index.action'),
          TalkInput(c, index, inputKey: 'ability-$index-example', hint: l.pluginBuilderSayHint),
          if (byAi) ...[
            BuilderInput(
              inputKey: 'ability-$index-request',
              hint: l.pluginBuilderRequestLabel,
              value: a.prompt,
              max: c.info.limits['prompt'],
              minLines: 2,
              maxLines: 8,
              issue: c.issueAt('abilities.$index.prompt'),
              onChanged: (v) => edit((a) => a.prompt = v),
            ),
            if (c.draft.hasRecord)
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                controlAffinity: ListTileControlAffinity.leading,
                title: Text(
                  a.action == RecipeAction.suggestTasks ? l.pluginBuilderWithStored : l.pluginBuilderWithRecent(days),
                  style: AppText.caption.copyWith(color: colors.textPrimary),
                ),
                value: a.recentDays > 0,
                onChanged: (v) => edit((a) => a.recentDays = v == true ? days : 0),
              ),
          ],
        ],
      ),
    );
  }
}

String _actionName(AppLocalizations l, RecipeAction action) => switch (action) {
      RecipeAction.addRecord => l.pluginBuilderDoesSave,
      RecipeAction.showRecent => l.pluginBuilderDoesRecent,
      RecipeAction.askModel => l.pluginBuilderDoesWrite,
      RecipeAction.suggestTasks => l.pluginBuilderDoesPlan,
    };

/// 每天给我一张
class _Daily extends StatelessWidget {
  const _Daily(this.controller);

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final d = controller.draft;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        BuilderChips(
          options: [
            (RecipeDailySource.none, l.pluginBuilderCardNone),
            if (d.hasRecord || d.daily == RecipeDailySource.recordsSummary)
              (RecipeDailySource.recordsSummary, l.pluginBuilderCardSummary),
            (RecipeDailySource.pool, l.pluginBuilderCardOwn),
            (RecipeDailySource.model, l.pluginBuilderCardAi),
          ],
          selected: d.daily,
          onSelected: (v) => controller.edit((d) {
            d.daily = v;
            // 点开看的是写好的内容，而卡片不再用它了：换成记过的内容，没有就只剩简介
            if (v != RecipeDailySource.pool && d.page == RecipePageShow.pool) {
              d.page = d.hasRecord ? RecipePageShow.records : RecipePageShow.none;
            }
            // 换成写好的一批，点开还什么都没有：就看全部内容
            if (v == RecipeDailySource.pool && !d.hasRecord && d.page == RecipePageShow.none) d.page = RecipePageShow.pool;
          }),
        ),
        _UsesSaves(controller, 'daily.source'),
        if (d.daily == RecipeDailySource.pool) ...[LinesInput(controller), OrderChips(controller)],
        if (d.daily == RecipeDailySource.model) DailyRequestInput(controller),
      ],
    );
  }
}

/// 点开插件看到什么
class _Page extends StatelessWidget {
  const _Page(this.controller);

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final d = controller.draft;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        BuilderChips(
          options: [
            if (d.hasRecord || d.page == RecipePageShow.records) (RecipePageShow.records, l.pluginBuilderSeeSaved),
            if (d.daily == RecipeDailySource.pool) (RecipePageShow.pool, l.pluginBuilderSeeLines),
            (RecipePageShow.text, l.pluginBuilderSeeText),
            (RecipePageShow.none, l.pluginBuilderSeeIntro),
          ],
          selected: d.page,
          onSelected: (v) => controller.edit((d) => d.page = v),
        ),
        _UsesSaves(controller, 'page.show'),
        if (d.page == RecipePageShow.text)
          BuilderInput(
            inputKey: 'input-page-text',
            hint: l.pluginBuilderPageTextHint,
            value: d.pageText,
            max: controller.info.limits['pageText'],
            minLines: 2,
            maxLines: 8,
            issue: controller.issueAt('page.text'),
            onChanged: (v) => controller.edit((d) => d.pageText = v),
          ),
      ],
    );
  }
}

/// 练习计划：别的几类从这里加，也能去掉
class _Plan extends StatefulWidget {
  const _Plan(this.controller);

  final BuilderController controller;

  @override
  State<_Plan> createState() => _PlanState();
}

class _PlanState extends State<_Plan> {
  /// 刚去掉的那份，没离开这一页又加就放回去。放的是同一个对象：AI 起草的，控制器才还认得出来
  PlanDraft? _removed;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final c = widget.controller;
    final plan = c.draft.plan;
    return TapGuard(
      builder: (act) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          if (plan != null) ...[
            if (c.hadPlan) StepNote(l.pluginBuilderPlanEditNote(c.draft.name.trim())),
            PlanFields(c, act: act),
          ],
          Align(
            alignment: Alignment.centerLeft,
            child: plan == null
                ? TextButton(
                    onPressed: () => act(() => c.edit((d) => _removed == null ? addPlan(d, c.language) : d.plan = _removed)),
                    child: Text(l.pluginBuilderPlanAdd, style: AppText.captionStrong),
                  )
                : TextButton(
                    style: TextButton.styleFrom(foregroundColor: context.colors.danger),
                    onPressed: () => act(() {
                      _removed = plan;
                      c.edit((d) => d.plan = null);
                    }),
                    child: Text(l.pluginBuilderPlanRemove, style: AppText.captionStrong),
                  ),
          ),
        ],
      ),
    );
  }
}
