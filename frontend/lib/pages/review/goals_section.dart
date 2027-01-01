import 'package:flutter/material.dart';
import '../../l10n/date_text.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/monthly_review.dart';
import '../../theme/app_theme.dart';
import 'goal_marks.dart';
import 'review_section.dart';

/// 一组目标：之前到期还没确认、这一期到期的、以后到期
class GoalsSection extends StatelessWidget {
  const GoalsSection({
    super.key,
    required this.title,
    required this.goals,
    required this.total,
    required this.year,
    required this.onOpen,
    required this.onSaved,
    this.unconfirmed = 0,
    this.onMarked,
  });

  final String title;

  final List<ReviewGoal> goals;

  /// 服务端数的：每组最多只列 20 个
  final int total;
  final int unconfirmed;

  /// 正在看的那一期是哪一年：到期日不在这一年的写上年份
  final String year;
  final void Function(String goalId) onOpen;
  final Future<void> Function() onSaved;

  /// 记上了，重取之前先告诉外面记成了什么、原来排第几个
  final void Function(ReviewGoal goal, int index)? onMarked;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final more = total - goals.length;
    final rows = [
      for (final (i, goal) in goals.indexed)
        GoalRow(
          key: ValueKey('goal-${goal.id}'),
          goal: goal,
          year: year,
          onOpen: () => onOpen(goal.id),
          onSaved: onSaved,
          onMarked: onMarked == null ? null : (status, note) => onMarked!(goal.marked(status, note), i),
        ),
      if (more > 0) GoalsNote(l.reviewGoalsMore(more)),
      if (unconfirmed > 0) GoalsNote(l.reviewGoalsUnconfirmed(unconfirmed)),
    ];
    return ReviewSection(
      title: title,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (i, row) in rows.indexed) ...[
            // 分隔线不带 key，带 key 的行挪了位置也认得出来
            if (i > 0) const Divider(height: 1, indent: 16, endIndent: 16),
            row,
          ],
        ],
      ),
    );
  }
}

/// 当前这一期一个目标都没有：写一句怎么定
class NoGoalsSection extends StatelessWidget {
  const NoGoalsSection({super.key, required this.view});

  final ReviewView view;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final (title, hint) = switch (view) {
      ReviewView.week => (l.reviewGoalsTitleWeekNone, l.reviewGoalsHintWeek),
      ReviewView.month => (l.reviewGoalsTitleNone, l.reviewGoalsHint),
      ReviewView.quarter => (l.reviewGoalsTitleQuarterNone, l.reviewGoalsHintQuarter),
      ReviewView.year => (l.reviewGoalsTitleYearNone, l.reviewGoalsHintYear),
    };
    return ReviewSection(title: title, child: GoalsNote(hint));
  }
}

/// 一个目标：标题（点进详情）、一行说明、算在哪个目标里、三个结果按钮
class GoalRow extends StatelessWidget {
  const GoalRow({
    super.key,
    required this.goal,
    required this.year,
    required this.onOpen,
    required this.onSaved,
    this.onMarked,
    this.onOpenUpper,
  });

  final ReviewGoal goal;
  final String year;
  final VoidCallback onOpen;
  final Future<void> Function() onSaved;
  final void Function(int status, String? note)? onMarked;
  final void Function(String goalId)? onOpenUpper;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final locale = Localizations.localeOf(context).languageCode;
    final date = '${goal.due.year}' == year ? monthDayText(goal.due, locale) : yearMonthDayText(goal.due, locale);
    final level = goalKindText(l, goal.level);
    // 结果从下面的三个按钮上看得出来，说明里只写没做到的原因
    final extra = [
      if (!goal.split) l.reviewGoalNoSplit,
      if (goal.outcome == GoalOutcome.missed) goal.note,
    ].nonNulls.join(' · ');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // 标题和说明念成一项，不和下面的按钮混在一起
        MergeSemantics(
          child: InkWell(
            onTap: onOpen,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(goal.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: AppText.body.copyWith(color: c.textPrimary)),
                  const SizedBox(height: 2),
                  // 原因最长 200 个字，这里最多写两行，下面的原因框和详情里看全部
                  Text(
                    extra.isEmpty ? l.reviewGoalLine(level, date) : l.reviewGoalLineNote(level, date, extra),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: AppText.caption.copyWith(color: c.textSecondary),
                  ),
                ],
              ),
            ),
          ),
        ),
        if (goal.upper case final upper?)
          InkWell(
            onTap: () => onOpenUpper?.call(upper.id),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Text(l.reviewGoalUpper(upper.title), style: AppText.caption.copyWith(color: c.textSecondary)),
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
          child: GoalMarks(
            goalId: goal.id,
            outcome: goal.outcome,
            due: goal.due,
            note: goal.note,
            practices: goal.practices,
            onSaved: onSaved,
            onMarked: onMarked,
          ),
        ),
      ],
    );
  }
}

/// 卡片里的一句说明
class GoalsNote extends StatelessWidget {
  const GoalsNote(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Text(text, style: AppText.caption.copyWith(color: context.colors.textSecondary)),
      );
}
