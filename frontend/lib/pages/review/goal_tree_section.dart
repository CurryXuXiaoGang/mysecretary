import 'package:flutter/material.dart';
import 'package:intl/intl.dart' show DateFormat;
import '../../l10n/date_text.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/monthly_review.dart';
import '../../theme/app_theme.dart';
import 'goals_section.dart';

/// 本级目标、单独的下一级：一个目标一张卡片
class GoalTreeSection extends StatelessWidget {
  const GoalTreeSection({
    super.key,
    required this.title,
    required this.goals,
    required this.total,
    required this.period,
    required this.focus,
    required this.focusKey,
    required this.onOpen,
    required this.onOpenChild,
    required this.onSaved,
    this.unconfirmed = 0,
  });

  final String title;
  final List<ReviewGoal> goals;

  /// 服务端数的，可能比列出来的多
  final int total;
  final int unconfirmed;

  /// 正在看的那一期
  final String period;

  /// 要标出的目标，滚到它用 [focusKey]
  final String? focus;
  final Key focusKey;
  final void Function(String goalId) onOpen;
  final void Function(ChildGoal child) onOpenChild;
  final Future<void> Function() onSaved;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final more = total - goals.length;
    final small = AppText.caption.copyWith(color: c.textSecondary);
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 4),
            child: Text(title, style: AppText.captionStrong.copyWith(color: c.textWeak)),
          ),
          for (final goal in goals)
            Padding(
              // 带 key：重取后顺序变了，写到一半的原因跟着那个目标走
              key: ValueKey('item-${goal.id}'),
              padding: const EdgeInsets.only(top: 8),
              child: KeyedSubtree(
                key: goal.id == focus ? focusKey : null,
                child: Card(
                  key: ValueKey('card-${goal.id}'),
                  margin: EdgeInsets.zero,
                  clipBehavior: Clip.antiAlias,
                  shape: goal.id == focus
                      ? RoundedRectangleBorder(borderRadius: AppRadius.md, side: BorderSide(color: c.primary, width: 2))
                      : null,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      GoalRow(
                        key: ValueKey('goal-${goal.id}'),
                        goal: goal,
                        year: period.substring(0, 4),
                        onOpen: () => onOpen(goal.id),
                        onOpenUpper: onOpen,
                        onSaved: onSaved,
                      ),
                      if (goal.children.isNotEmpty || goal.skipped.isNotEmpty)
                        _Inside(goal: goal, year: period.substring(0, 4), onOpen: onOpenChild),
                    ],
                  ),
                ),
              ),
            ),
          if (more > 0) Padding(padding: const EdgeInsets.fromLTRB(4, 8, 4, 0), child: Text(l.reviewGoalsMore(more), style: small)),
          if (unconfirmed > 0)
            Padding(padding: const EdgeInsets.fromLTRB(4, 8, 4, 0), child: Text(l.reviewGoalsUnconfirmed(unconfirmed), style: small)),
        ],
      ),
    );
  }
}

/// 卡片里的方框：下一级目标；直接算在里面的更小级别收成一行，点了展开
class _Inside extends StatefulWidget {
  const _Inside({required this.goal, required this.year, required this.onOpen});

  final ReviewGoal goal;
  final String year;
  final void Function(ChildGoal child) onOpen;

  @override
  State<_Inside> createState() => _InsideState();
}

class _InsideState extends State<_Inside> {
  final _open = <int>{}; // 展开了哪几级

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final children = widget.goal.children;
    final weak = AppText.caption.copyWith(color: c.textSecondary);
    final rows = <Widget>[
      if (children.isNotEmpty)
        Padding(
          padding: const EdgeInsets.all(10),
          child: Text(
            switch (children.first.level) {
              5 => l.reviewInsideQuarter,
              2 => l.reviewInsideMonth,
              _ => l.reviewInsideWeek,
            }(children.where((x) => x.outcome == GoalOutcome.achieved).length, children.length),
            style: weak,
          ),
        ),
      for (final child in children) _ChildRow(child: child, year: widget.year, onTap: () => widget.onOpen(child)),
    ];
    for (final (level, label) in [(5, l.reviewSkippedQuarter), (2, l.reviewSkippedMonth), (3, l.reviewSkippedWeek)]) {
      final list = widget.goal.skipped.where((x) => x.level == level).toList();
      if (list.isEmpty) continue;
      final open = _open.contains(level);
      rows.add(MergeSemantics(
        child: Semantics(
          button: true,
          child: InkWell(
            onTap: () => setState(() => open ? _open.remove(level) : _open.add(level)),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
              child: _Spread(
                Text(label(list.length), style: weak),
                Text(open ? l.reviewSkippedHide : l.reviewSkippedShow, style: AppText.captionStrong.copyWith(color: c.primary)),
              ),
            ),
          ),
        ),
      ));
      if (open) {
        rows.addAll([for (final child in list) _ChildRow(child: child, year: widget.year, onTap: () => widget.onOpen(child))]);
      }
    }
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 0, 12, 12),
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(border: Border.all(color: c.primary, width: 1.5), borderRadius: AppRadius.sm),
      // 点下去的水波画在框里
      child: Material(
        type: MaterialType.transparency,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final (i, row) in rows.indexed) ...[
              if (i > 0) const Divider(height: 1),
              row,
            ],
          ],
        ),
      ),
    );
  }
}

class _ChildRow extends StatelessWidget {
  const _ChildRow({required this.child, required this.year, required this.onTap});

  final ChildGoal child;

  /// 正在看的那一年：别的年份的写上年份
  final String year;
  final VoidCallback onTap;

  String _when(BuildContext context) {
    final l = context.l10n;
    final locale = Localizations.localeOf(context).languageCode;
    final key = child.period;
    final own = int.parse(key.substring(0, 4));
    switch (ReviewView.of(key)) {
      case ReviewView.quarter:
        final name = l.reviewChildQuarter(key.substring(6));
        return '$own' == year ? name : '${yearText(DateTime(own), locale)} $name';
      case ReviewView.month:
        final month = DateTime(own, int.parse(key.substring(5)));
        return ('$own' == year ? DateFormat.MMM(locale) : DateFormat.yMMM(locale)).format(month);
      case ReviewView.week:
        final monday = weekMonday(key);
        final sunday = DateTime(monday.year, monday.month, monday.day + 6);
        return l.reviewChildUntil(('${sunday.year}' == year ? monthDayText : yearMonthDayText)(sunday, locale));
      case ReviewView.year:
        return yearText(DateTime(own), locale);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final outcome = switch (child.outcome) {
      GoalOutcome.achieved => l.reviewGoalAchieved,
      GoalOutcome.missed => l.reviewGoalMissed,
      GoalOutcome.unconfirmed => l.reviewGoalUnconfirmed,
      GoalOutcome.ongoing => l.reviewGoalOngoing,
    };
    return MergeSemantics(
      child: Semantics(
        button: true,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
            child: _Spread(
              Text.rich(TextSpan(
                style: AppText.body.copyWith(color: c.textPrimary),
                children: [
                  TextSpan(text: '${_when(context)} ', style: AppText.caption.copyWith(color: c.textSecondary)),
                  TextSpan(text: child.title),
                ],
              )),
              Text('$outcome ›', style: AppText.caption.copyWith(color: c.textSecondary)),
            ),
          ),
        ),
      ),
    );
  }
}

/// 一左一右；放不下时右边那个折到下一行
class _Spread extends StatelessWidget {
  const _Spread(this.start, this.end);

  final Widget start;
  final Widget end;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: double.infinity,
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          children: [start, end],
        ),
      );
}
