import 'dart:async';
import 'package:flutter/material.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_plan_draft.dart';
import '../../../../theme/app_theme.dart';
import 'builder_controller.dart';
import 'builder_input.dart';
import 'builder_parts.dart';
import 'builder_texts.dart';

/// 一份练习计划：一段一张卡，点开在原处改，最少留一段；下面是想开始时怎么说。第 3 步和"更多设置"都用
class PlanFields extends StatelessWidget {
  const PlanFields(this.controller, {super.key, required this.act});

  final BuilderController controller;
  final Act act;

  @override
  Widget build(BuildContext context) {
    final c = controller;
    final l = context.l10n;
    final plan = c.draft.plan!;
    final max = c.info.limits['planStages'] ?? plan.stages.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 12,
      children: [
        for (final (i, stage) in plan.stages.indexed) _StageCard(c, stage, i, act: act, key: ObjectKey(stage)),
        if (plan.stages.length < max)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () => act(() => c.edit((d) => d.plan!.stages.add(PlanStageDraft()))),
              child: Text(l.pluginBuilderPlanAddStage(max), style: AppText.captionStrong),
            ),
          ),
        StepNote(c.planByAi ? l.pluginBuilderPlanDraftNote : l.pluginBuilderPlanOwnNote),
        BuilderInput(
          label: l.pluginBuilderPlanStart,
          value: plan.start,
          issue: c.issueAt('plan.start'),
          onChanged: (v) => c.edit((d) => d.plan!.start = v),
        ),
      ],
    );
  }
}

class _StageCard extends StatefulWidget {
  const _StageCard(this.controller, this.stage, this.index, {super.key, required this.act});

  final BuilderController controller;
  final PlanStageDraft stage;
  final int index;
  final Act act;

  @override
  State<_StageCard> createState() => _StageCardState();
}

class _StageCardState extends State<_StageCard> {
  bool _open = false;

  BuilderController get c => widget.controller;
  List<PlanStageDraft> get _stages => c.draft.plan!.stages;
  PlanStageDraft get _stage => widget.stage;
  String get _path => 'plan.stages.${widget.index}';

  void _edit(VoidCallback change) => c.edit((_) => change());
  void _addOrRemove(VoidCallback change) => widget.act(() => _edit(change));
  void _toggle() => widget.act(() => setState(() => _open = !_open));

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final bad = c.issues.any((i) => i.path.startsWith('$_path.'));
    // 有错、没填完就展开；改好了也不自己收起，免得正打着字输入框没了
    if (bad) _open = true;
    return BuilderCard(
      padding: _open ? const EdgeInsets.fromLTRB(12, 4, 12, 10) : EdgeInsets.zero,
      semanticContainer: !_open,
      child: _open ? _editor(l, bad) : _summary(l),
    );
  }

  /// 第几周到第几周，前面的段改了跟着变
  String _weeks(AppLocalizations l) {
    final from = _stages.take(widget.index).fold(1, (week, stage) => week + stage.weeks);
    final to = from + _stage.weeks - 1;
    return from == to ? l.pluginBuilderPlanWeek(from) : l.pluginBuilderPlanWeeks(from, to);
  }

  Widget _summary(AppLocalizations l) {
    final colors = context.colors;
    return Semantics(
      button: true,
      child: InkWell(
        onTap: _toggle,
        borderRadius: AppRadius.md,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 2,
            children: [
              Text('${_weeks(l)} · ${_stage.name.trim()}', style: AppText.bodyStrong.copyWith(color: colors.textPrimary)),
              for (final p in _stage.practices)
                Text(
                  l.pluginBuilderPlanPractice(p.title.trim(), '${p.timesPerWeek}', p.minutes),
                  style: AppText.caption.copyWith(color: colors.textPrimary),
                ),
              Text(l.pluginBuilderPlanGoal(_stage.outcome.trim()), style: AppText.caption.copyWith(color: colors.textSecondary)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _editor(AppLocalizations l, bool bad) {
    final colors = context.colors;
    final limits = c.info.limits;
    final max = limits['planPractices'] ?? _stage.practices.length;
    final tooOften = c.issueAt('$_path.practices');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        Row(
          children: [
            Expanded(child: Text(_weeks(l), style: AppText.bodyStrong.copyWith(color: colors.textPrimary))),
            TextButton(
              onPressed: bad ? null : _toggle,
              child: Text(l.pluginBuilderCollapse, style: AppText.captionStrong),
            ),
          ],
        ),
        _Pair(
          BuilderInput(
            label: l.pluginBuilderPlanStageName,
            inputKey: 'stage-${widget.index}-name',
            value: _stage.name,
            issue: c.issueAt('$_path.name'),
            onChanged: (v) => _edit(() => _stage.name = v),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 6,
            children: [
              _label(l.pluginBuilderPlanStageWeeks),
              _NumberMenu(
                menuKey: 'stage-${widget.index}-weeks',
                value: _stage.weeks,
                options: [for (var n = 1; n <= (limits['planStageWeeks'] ?? 12); n++) n],
                text: l.pluginBuilderPlanWeekCount,
                onChanged: (n) => _edit(() => _stage.weeks = n),
              ),
            ],
          ),
        ),
        for (final (i, p) in _stage.practices.indexed) _practice(l, i, p),
        if (tooOften != null) Text(issueText(l, tooOften), style: AppText.caption.copyWith(color: colors.danger)),
        if (_stage.practices.length < max)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () => _addOrRemove(() => _stage.practices.add(PracticeDraft())),
              child: Text(l.pluginBuilderPlanAddPractice(max), style: AppText.captionStrong),
            ),
          ),
        BuilderInput(
          label: l.pluginBuilderPlanOutcome,
          inputKey: 'stage-${widget.index}-outcome',
          value: _stage.outcome,
          max: limits['planOutcome$_lang'],
          issue: c.issueAt('$_path.outcome'),
          onChanged: (v) => _edit(() => _stage.outcome = v),
        ),
        if (_stages.length > 1)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              style: TextButton.styleFrom(foregroundColor: colors.danger),
              onPressed: () => _addOrRemove(() => _stages.remove(_stage)),
              child: Text(l.pluginBuilderPlanRemoveStage, style: AppText.captionStrong),
            ),
          ),
      ],
    );
  }

  /// 字数上限按插件的语言分两套
  String get _lang => c.language == 'zh' ? 'Zh' : 'En';

  Widget _label(String text) => Text(text, style: AppText.captionStrong.copyWith(color: context.colors.textSecondary));

  /// 一项练习：练什么、每周几次、每次几分钟、怎么练
  Widget _practice(AppLocalizations l, int i, PracticeDraft p) {
    final limits = c.info.limits;
    final key = 'stage-${widget.index}-practice-$i';
    final path = '$_path.practices.$i';
    return Container(
      key: ObjectKey(p),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(color: context.colors.subtle, borderRadius: AppRadius.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 8,
        children: [
          Row(
            children: [
              Expanded(child: _label(l.pluginBuilderPlanWhat)),
              if (_stage.practices.length > 1)
                IconButton(
                  key: ValueKey('$key-remove'),
                  tooltip: l.pluginDelete,
                  icon: const Icon(Icons.close, size: 20),
                  onPressed: () => _addOrRemove(() => _stage.practices.remove(p)),
                ),
            ],
          ),
          BuilderInput(
            inputKey: '$key-title',
            value: p.title,
            max: limits['planPractice$_lang'],
            issue: c.issueAt('$path.title'),
            onChanged: (v) => _edit(() => p.title = v),
          ),
          _Pair(
            _NumberMenu(
              menuKey: '$key-times',
              value: p.timesPerWeek,
              options: [for (var n = 1; n <= (limits['planTimes'] ?? 7); n++) n],
              text: l.pluginBuilderPlanTimes,
              onChanged: (n) => _edit(() => p.timesPerWeek = n),
            ),
            _NumberMenu(
              menuKey: '$key-minutes',
              value: p.minutes,
              options: [for (var n = limits['planMinutesMin'] ?? 5; n <= (limits['planMinutesMax'] ?? 120); n += 5) n],
              text: l.pluginBuilderPlanMinutes,
              onChanged: (n) => _edit(() => p.minutes = n),
            ),
          ),
          BuilderInput(
            inputKey: '$key-how',
            hint: l.pluginBuilderPlanHow,
            value: p.howTo,
            minLines: 2,
            maxLines: 8,
            issue: c.issueAt('$path.howTo'),
            onChanged: (v) => _edit(() => p.howTo = v),
          ),
        ],
      ),
    );
  }
}

/// 两样并排，各占一半；小屏或大字号放不下时，各占一行
class _Pair extends StatelessWidget {
  const _Pair(this.first, this.second);

  final Widget first;
  final Widget second;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
        builder: (context, box) {
          // 各算一组：不然并排时，读屏先念完两个标签，再念两个框
          final cells = [
            for (final child in [first, second]) Semantics(container: true, explicitChildNodes: true, child: child),
          ];
          // 一半里要放得下"每次 120 分钟"和箭头，两半一共约 20 个字宽
          if (box.maxWidth < MediaQuery.textScalerOf(context).scale(AppText.caption.fontSize!) * 20) {
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 8, children: cells);
          }
          return Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 8,
            children: [for (final cell in cells) Expanded(child: cell)],
          );
        },
      );
}

/// 选一个数。现在的数不在可选的里面（比如 18 分钟）也列出来，不然画不出来
class _NumberMenu extends StatelessWidget {
  const _NumberMenu({
    required this.menuKey,
    required this.value,
    required this.options,
    required this.text,
    required this.onChanged,
  });

  final String menuKey;
  final int value;
  final List<int> options;
  final String Function(int n) text;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) => BuilderCard(
        padding: EdgeInsets.zero,
        child: DropdownButton<int>(
          key: ValueKey(menuKey),
          value: value,
          isExpanded: true,
          itemHeight: null, // 字号放得很大时跟着变高
          padding: const EdgeInsets.symmetric(horizontal: 10),
          borderRadius: AppRadius.md,
          underline: const SizedBox.shrink(),
          style: AppText.caption.copyWith(color: context.colors.textPrimary),
          items: [
            for (final n in {...options, value}.toList()..sort()) DropdownMenuItem(value: n, child: Text(text(n))),
          ],
          onChanged: (n) => onChanged(n!),
        ),
      );
}

/// 加、删、展开、收起都交给它去做，见 [TapGuard]
typedef Act = void Function(VoidCallback change);

/// 双击只算一次：加、删、展开、收起以后的半秒里，手指按下的不再触发这几样，多半是双击的第二下，
/// 落在了顶上来的按钮上，比如下一项的删除。滚动、点输入框照常；读屏软件和键盘没有「按下」这一步，也照常。
/// 和插件页的积木（plugin_page.dart）是同一条规则。几张卡和"更多设置"里的"不要这份计划"共用一个
class TapGuard extends StatefulWidget {
  const TapGuard({super.key, required this.builder});

  final Widget Function(Act act) builder;

  @override
  State<TapGuard> createState() => _TapGuardState();
}

class _TapGuardState extends State<TapGuard> {
  Timer? _justActed; // 只看它走完没有
  bool _tooSoon = false; // 正在处理的这一下，是在那半秒里按下的

  void _act(VoidCallback change) {
    if (_tooSoon) return;
    _justActed?.cancel();
    _justActed = Timer(const Duration(milliseconds: 500), () {});
    change();
  }

  @override
  void dispose() {
    _justActed?.cancel();
    super.dispose();
  }

  // 松手先到这里，接着才触发点击，所以等这次松手处理完再清掉
  void _released(PointerEvent _) => scheduleMicrotask(() => _tooSoon = false);

  @override
  Widget build(BuildContext context) => Listener(
        onPointerDown: (_) => _tooSoon = _justActed?.isActive ?? false,
        onPointerUp: _released,
        onPointerCancel: _released,
        child: widget.builder(_act),
      );
}
