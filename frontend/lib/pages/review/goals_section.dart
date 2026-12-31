import 'package:flutter/material.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/date_text.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/monthly_review.dart';
import '../../theme/app_theme.dart';
import 'review_section.dart';

/// 这个月到期的目标和结果。这里只看，不放改结果的按钮：在下面的聊天框里跟秘书说
class GoalsSection extends StatelessWidget {
  const GoalsSection({super.key, required this.review, required this.onOpen});

  final MonthlyReview review;
  final void Function(String goalId) onOpen;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final counts = review.goalCounts;
    if (counts.total == 0) return ReviewSection(title: l.reviewGoalsTitleNone, child: _Note(l.reviewGoalsHint));
    final omitted = counts.total - review.goals.length;
    final rows = [
      for (final goal in review.goals) _GoalRow(goal: goal, onTap: () => onOpen(goal.id)),
      if (omitted > 0) _Note(l.reviewGoalsMore(omitted)),
      if (counts.unconfirmed > 0) _Note(l.reviewGoalsUnconfirmed(counts.unconfirmed)),
    ];
    return ReviewSection(
      title: l.reviewGoalsTitle(counts.achieved, counts.total),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (i, row) in rows.indexed) ...[
            if (i > 0) const Divider(height: 1, indent: 16, endIndent: 16),
            row,
          ],
        ],
      ),
    );
  }
}

class _GoalRow extends StatelessWidget {
  const _GoalRow({required this.goal, required this.onTap});

  final ReviewGoal goal;
  final VoidCallback onTap;

  static const _gap = 16.0; // 左右留的边，也是标题和标签之间的

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final level = switch (goal.level) {
      1 => l.reviewGoalYear,
      2 => l.reviewGoalMonth,
      _ => l.reviewGoalWeek,
    };
    final date = monthDayText(goal.due, Localizations.localeOf(context).languageCode);
    final due = l.reviewGoalLine(level, date);
    final note = goal.note;
    // 原因最长 200 个字，这里最多写两行，点进详情看全部
    final line = Text(
      note == null ? due : l.reviewGoalLineNote(level, date, note),
      maxLines: 2,
      overflow: TextOverflow.ellipsis,
      style: AppText.caption,
    );
    final tag = _OutcomeTag(goal.outcome);
    // 一行念成一项。不写明的话，只有一个目标时，读屏会把底下的提示也并进这一行
    return MergeSemantics(
      child: LayoutBuilder(
        builder: (context, box) {
          // 层级、日期和标签在一行里放得下，标签才放右边；窄屏加大字号时折到说明下面，不然标题和原因没地方写
          final beside = _widthOf(context, due, AppText.caption) + tag.widthIn(context) + 3 * _gap <= box.maxWidth;
          return ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: _gap),
            horizontalTitleGap: _gap,
            minVerticalPadding: 12,
            title: Text(goal.title, maxLines: 2, overflow: TextOverflow.ellipsis),
            subtitle: beside
                ? line
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [line, const SizedBox(height: 4), tag],
                  ),
            trailing: beside ? tag : null,
            onTap: onTap,
          );
        },
      ),
    );
  }
}

/// 结果的标签。没做到不是出错，所以不用红色
class _OutcomeTag extends StatelessWidget {
  const _OutcomeTag(this.outcome);

  final GoalOutcome outcome;

  static const _padding = EdgeInsets.symmetric(horizontal: 8, vertical: 2);

  String _text(AppLocalizations l) => switch (outcome) {
        GoalOutcome.achieved => l.reviewGoalAchieved,
        GoalOutcome.missed => l.reviewGoalMissed,
        GoalOutcome.unconfirmed => l.reviewGoalUnconfirmed,
        GoalOutcome.ongoing => l.reviewGoalOngoing,
      };

  double widthIn(BuildContext context) => _widthOf(context, _text(context.l10n), AppText.micro) + _padding.horizontal;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Container(
      padding: _padding,
      decoration: BoxDecoration(
        color: switch (outcome) {
          GoalOutcome.achieved => c.successSoft,
          GoalOutcome.unconfirmed => c.warningSoft,
          GoalOutcome.missed || GoalOutcome.ongoing => c.subtle,
        },
        borderRadius: AppRadius.full,
      ),
      child: Text(_text(context.l10n), style: AppText.micro.copyWith(color: c.textSecondary)),
    );
  }
}

/// 一行字画出来有多宽
double _widthOf(BuildContext context, String text, TextStyle style) {
  final painter = TextPainter(
    text: TextSpan(text: text, style: DefaultTextStyle.of(context).style.merge(style)),
    textDirection: Directionality.of(context),
    textScaler: MediaQuery.textScalerOf(context),
  )..layout();
  final width = painter.width;
  painter.dispose();
  return width;
}

class _Note extends StatelessWidget {
  const _Note(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Text(text, style: AppText.caption.copyWith(color: context.colors.textSecondary)),
      );
}
