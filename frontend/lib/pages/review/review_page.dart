import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/app_language.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/date_text.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/chat_context.dart';
import '../../models/monthly_review.dart';
import '../../providers/app_return_provider.dart';
import '../../providers/chat_provider.dart';
import '../../services/analytics/usage.dart';
import '../../services/analytics/usage_events.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../theme/app_theme.dart';
import '../chat/widgets/inline_chat.dart';
import 'advice_section.dart';
import 'goals_section.dart';
import 'review_section.dart';

/// 之前到期、在这一页上标过的目标：原来排第几个
typedef _Marked = ({ReviewGoal goal, int index});

/// 按周、月、季、年复盘：安排和打勾了多少、目标达成没有、什么时段最容易做完、延期最多的任务、秘书的建议。
/// 数字都是服务端给的；目标的结果能在页面上点，也能在底部的聊天框里跟秘书说
class ReviewPage extends ConsumerStatefulWidget {
  const ReviewPage({super.key});

  @override
  ConsumerState<ReviewPage> createState() => _ReviewPageState();
}

class _ReviewPageState extends ConsumerState<ReviewPage> {
  PeriodReview? _review;
  String? _error;

  ReviewView _view = ReviewView.month;

  /// 正在看的那一期；第一次打开、刚切换时为空，由服务端按用户时区给当前这一期
  String? _period;
  /// 当月的编号，算使用统计里隔了几个月用
  String? _thisMonth;
  int _asked = 0; // 第几次去取
  int _got = 0; // 用上的是第几次的，比它早的都不要了

  // 之前到期的标完就不在任何一组了，停在这一期时放回原来的位置，好接着写原因、点错了撤回。切换、翻页、进过详情就不留
  final _marked = <String, _Marked>{};
  int _visit = 0; // 第几回停下来看，早先那回发出去的结果回来了也不算

  @override
  void initState() {
    super.initState();
    _load();
  }

  /// [quiet] 从任务详情返回、秘书回复完、记完结果、切回来时用：不转圈，没取到就留着原来的内容
  Future<void> _load({bool quiet = false}) async {
    final turn = ++_asked;
    final view = _view, period = _period;
    if (!quiet) {
      _got = turn; // 切换、翻页、重试是从头来，以前去取的晚到了也不要
      setState(() {
        _review = null;
        _error = null;
      });
    }
    try {
      // 第一次打开什么都不带；有编号时服务端看编号就知道是哪种视图
      final review = await ApiService().getReview(
          view: period != null || (view == ReviewView.month && _thisMonth == null) ? null : view, period: period);
      if (!mounted || turn < _got) return;
      _got = turn;
      setState(() {
        _review = review;
        _view = review.view;
        _period = review.period;
        _error = null;
      });
      if (review.view == ReviewView.month) {
        if (review.isNow) _thisMonth = review.period;
        if (!quiet) _recordView(review.period);
      }
    } catch (e) {
      debugPrint('取复盘失败: $e');
      if (!mounted || turn < _got || quiet) return;
      setState(() => _error = errorMessageOf(e, fallback: currentL10n().taskDetailLoadFailed));
    }
  }

  Future<void> _refresh() => _load(quiet: true);

  /// 切换视图（[period] 为空，看那一种的当前这一期）、翻页
  void _go(ReviewView view, [String? period]) {
    _forget();
    _view = view;
    _period = period;
    _load();
  }

  void _forget() {
    _marked.clear();
    _visit++;
  }

  // 只有按月看时记
  void _recordView(String month) {
    final now = _thisMonth;
    if (now == null) return;
    int count(String key) => int.parse(key.substring(0, 4)) * 12 + int.parse(key.substring(5));
    Usage.record(UsageEvent.reviewViewed, {'month_offset': count(now) - count(month)});
  }

  Future<void> _openTask(String id) async {
    await context.push('/task/$id');
    if (!mounted) return;
    setState(_forget);
    await _refresh();
  }

  /// 之前到期那一组：服务端给的，加上刚标过、服务端不再给的
  List<ReviewGoal> _overdue(PeriodReview review) {
    final all = [...review.overdueGoals];
    final kept = _marked.values.toList()..sort((a, b) => a.index - b.index);
    for (final (:goal, :index) in kept) {
      // 服务端又给出来的（撤回了）以服务端的为准
      if (review.overdueGoals.every((x) => x.id != goal.id)) all.insert(index.clamp(0, all.length), goal);
    }
    return all;
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    ref.listen<int>(chatProvider.select((s) => s.completedReplies), (_, __) => _refresh());
    ref.listen<int>(appReturnsProvider, (_, __) => _refresh());
    return Scaffold(
      appBar: AppBar(title: Text(l.reviewTitle)),
      body: LayoutBuilder(
        builder: (context, constraints) => Column(
          children: [
            Expanded(child: SafeArea(top: false, bottom: false, child: _body(l))),
            // 这个页面没有底部导航栏，输入条要避开手机底部的手势条
            SafeArea(
              top: false,
              left: false,
              right: false,
              child: InlineChat(
                hintText: switch (_view) {
                  ReviewView.week => l.inlineChatHintReviewWeek,
                  ReviewView.month => l.inlineChatHintReview,
                  ReviewView.quarter => l.inlineChatHintReviewQuarter,
                  ReviewView.year => l.inlineChatHintReviewYear,
                },
                entry: 'review_inline',
                maxPanelHeight: constraints.maxHeight * 0.5,
                availableHeight: constraints.maxHeight - MediaQuery.paddingOf(context).bottom,
                contextBuilder: () {
                  final period = _period; // 一次都没取到时还不知道是哪一期，不带
                  return period == null ? null : ChatContext.review(period);
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _body(AppLocalizations l) {
    final review = _review;
    // 上面周、月、季、年和翻页两行跟着一起滚：键盘弹起、横屏时剩的地方很矮
    final bar = _PeriodBar(view: _view, period: review?.period ?? _period, review: review, onView: _go, onPage: (p) => _go(_view, p));
    if (review == null) {
      return CustomScrollView(
        slivers: [
          SliverToBoxAdapter(child: bar),
          SliverFillRemaining(
            hasScrollBody: false,
            child: _error == null ? const Center(child: CircularProgressIndicator()) : _failed(l),
          ),
        ],
      );
    }
    // 不用 ListView：它会拆掉滚出去的部分，写到一半的建议就丢了
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [bar, Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 32), child: _content(l, review))],
      ),
    );
  }

  Widget _failed(AppLocalizations l) => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(_error!, textAlign: TextAlign.center, style: AppText.body.copyWith(color: context.colors.textSecondary)),
              const SizedBox(height: 12),
              TextButton(onPressed: _load, child: Text(l.commonRetry)),
            ],
          ),
        ),
      );

  Widget _content(AppLocalizations l, PeriodReview review) {
    final view = review.view;
    final hasTasks = review.total.planned > 0;
    final hasGoals = review.goalCounts.total > 0;
    final overdue = _overdue(review);
    final overdueCount = review.overdueCount + overdue.length - review.overdueGoals.length; // 放回去的也算上
    final year = review.period.substring(0, 4);
    final visit = _visit;
    Widget goalsSection(String key, String title, List<ReviewGoal> goals, int total,
            {String? hint, int unconfirmed = 0, void Function(ReviewGoal goal, int index)? onMarked}) =>
        GoalsSection(
          key: ValueKey('goals-$key'),
          title: title,
          hint: hint,
          goals: goals,
          total: total,
          unconfirmed: unconfirmed,
          year: year,
          onOpen: _openTask,
          onSaved: _refresh,
          onMarked: onMarked,
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!hasTasks && !hasGoals && overdueCount == 0 && review.laterCount == 0) _Empty(view: view),
          if (hasTasks) _TotalCard(review: review),
          if (overdueCount > 0)
            goalsSection('overdue', l.reviewOverdueTitle, overdue, overdueCount, onMarked: (goal, index) {
              if (visit != _visit || !mounted) return;
              setState(() => _marked[goal.id] = (goal: goal, index: _marked[goal.id]?.index ?? index));
            }),
          if (hasGoals)
            goalsSection(
              'period',
              switch (view) {
                ReviewView.week => l.reviewGoalsTitleWeek,
                ReviewView.month => l.reviewGoalsTitle,
                ReviewView.quarter => l.reviewGoalsTitleQuarter,
                ReviewView.year => l.reviewGoalsTitleYear,
              }(review.goalCounts.achieved, review.goalCounts.total),
              review.goals,
              review.goalCounts.total,
              hint: view == ReviewView.week ? null : l.reviewGoalsNested,
              unconfirmed: review.goalCounts.unconfirmed,
            )
          else if (review.isNow)
            NoGoalsSection(view: view),
          if (review.laterCount > 0) goalsSection('later', l.reviewLaterTitle, review.laterGoals, review.laterCount),
          if (hasTasks) ...[
            ReviewSection(
              title: l.reviewPeriodsTitle,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  children: [
                    for (final (i, item) in review.periods.indexed) ...[
                      if (i > 0) const SizedBox(height: 14),
                      _PeriodRow(period: item.period, count: item.count),
                    ],
                  ],
                ),
              ),
            ),
            if (review.postponed.isNotEmpty)
              ReviewSection(
                title: l.reviewPostponedTitle,
                child: Column(
                  children: [
                    for (final (i, task) in review.postponed.indexed) ...[
                      if (i > 0) const Divider(height: 1, indent: 16, endIndent: 16),
                      _PostponedRow(task: task, onTap: () => _openTask(task.id)),
                    ],
                  ],
                ),
              ),
          ],
        if (hasTasks || hasGoals) AdviceSection(key: ValueKey(review.period), review: review),
      ],
    );
  }
}

/// 最上面两行：周、月、季、年，和翻页箭头、这一期的标题
class _PeriodBar extends StatelessWidget {
  const _PeriodBar({required this.view, required this.period, required this.review, required this.onView, required this.onPage});

  final ReviewView view;

  /// 标题只看编号：还没取到时也能写出要去的那一期
  final String? period;
  final PeriodReview? review;
  final void Function(ReviewView view) onView;
  final void Function(String period) onPage;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final (previous, next) = switch (view) {
      ReviewView.week => (l.reviewPrevWeek, l.reviewNextWeek),
      ReviewView.month => (l.reviewPreviousMonth, l.reviewNextMonth),
      ReviewView.quarter => (l.reviewPrevQuarter, l.reviewNextQuarter),
      ReviewView.year => (l.reviewPrevYear, l.reviewNextYear),
    };
    Widget arrow(IconData icon, String tooltip, String? to) => IconButton(
          icon: Icon(icon),
          tooltip: tooltip,
          onPressed: to == null ? null : () => onPage(to),
        );
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            width: double.infinity,
            child: SegmentedButton<ReviewView>(
              showSelectedIcon: false,
              // 点已经选中的那个：回到当前这一期
              emptySelectionAllowed: true,
              // 选中的那个和结果按钮一个样子：默认的浅灰底在浅色下几乎看不出来
              style: SegmentedButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                selectedBackgroundColor: context.colors.primarySoft,
                selectedForegroundColor: context.colors.primary,
                foregroundColor: context.colors.textPrimary,
                side: BorderSide(color: context.colors.border),
              ),
              segments: [
                for (final (value, label) in [
                  (ReviewView.week, l.reviewViewWeek),
                  (ReviewView.month, l.reviewViewMonth),
                  (ReviewView.quarter, l.reviewViewQuarter),
                  (ReviewView.year, l.reviewViewYear),
                ])
                  // 窄屏加大字号时缩小，不折成几行
                  ButtonSegment(value: value, label: FittedBox(fit: BoxFit.scaleDown, child: Text(label))),
              ],
              selected: {view},
              onSelectionChanged: (picked) => onView(picked.firstOrNull ?? view),
            ),
          ),
          Row(
            children: [
              arrow(Icons.chevron_left_rounded, previous, review?.previous),
              Expanded(
                // 跨年的周带两个年份，一行放不下时缩小，不折行
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    period == null ? '' : _title(context, period!),
                    maxLines: 1,
                    style: AppText.heading.copyWith(color: context.colors.textPrimary),
                  ),
                ),
              ),
              arrow(Icons.chevron_right_rounded, next, review?.next),
            ],
          ),
        ],
      ),
    );
  }

  static String _title(BuildContext context, String key) {
    final l = context.l10n;
    final locale = Localizations.localeOf(context).languageCode;
    final year = int.parse(key.substring(0, 4));
    switch (ReviewView.of(key)) {
      case ReviewView.year:
        return yearText(DateTime(year), locale);
      case ReviewView.quarter:
        return l.reviewQuarterTitle(year, int.parse(key.substring(6)));
      case ReviewView.month:
        return yearMonthText(DateTime(year, int.parse(key.substring(5))), locale);
      case ReviewView.week:
        // 1 月 4 日总在第 1 周
        final monday = 4 - (DateTime(year, 1, 4).weekday - 1) + (int.parse(key.substring(5)) - 1) * 7;
        // 不是今年的周带上年份
        final text = year == DateTime.now().year ? monthDayText : yearMonthDayText;
        return l.reviewWeekTitle(text(DateTime(year, 1, monday), locale), text(DateTime(year, 1, monday + 6), locale));
    }
  }
}

class _TotalCard extends StatelessWidget {
  const _TotalCard({required this.review});

  final PeriodReview review;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final total = review.total;
    final isNow = review.isNow;
    final small = AppText.caption.copyWith(color: c.textSecondary);
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (isNow)
              Text(
                  switch (review.view) {
                    ReviewView.week => l.reviewSoFarWeek,
                    ReviewView.month => l.reviewSoFar,
                    ReviewView.quarter => l.reviewSoFarQuarter,
                    ReviewView.year => l.reviewSoFarYear,
                  },
                  style: small),
            Text(l.reviewPercent(total.percent ?? 0), style: AppText.display.copyWith(color: c.textPrimary)),
            Text(l.reviewTotal(total.planned, total.done), style: AppText.body.copyWith(color: c.textPrimary)),
            const SizedBox(height: 12),
            _Meter(key: const ValueKey('meter-total'), percent: total.percent ?? 0),
            const SizedBox(height: 12),
            Text(isNow ? l.reviewHintNow : l.reviewHintPast, style: small),
          ],
        ),
      ),
    );
  }
}

class _PeriodRow extends StatelessWidget {
  const _PeriodRow({required this.period, required this.count});

  final ReviewPeriod period;
  final ReviewCount count;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final (name, hours) = switch (period) {
      ReviewPeriod.morning => (l.reviewMorning, l.reviewMorningHours),
      ReviewPeriod.afternoon => (l.reviewAfternoon, l.reviewAfternoonHours),
      ReviewPeriod.evening => (l.reviewEvening, l.reviewEveningHours),
      ReviewPeriod.untimed => (l.reviewUntimed, null),
    };
    final percent = count.percent ?? 0;
    return Semantics(
      container: true,
      label: l.reviewPeriodSpoken(
        hours == null ? name : l.reviewPeriodWithHours(name, hours),
        count.planned,
        count.done,
        percent,
      ),
      child: ExcludeSemantics(
        child: Column(
          children: [
            // 平时名字在左、数字在右；窄屏加大字号放不下时，数字折到下一行
            SizedBox(
              width: double.infinity,
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 8,
                children: [
                  Text.rich(TextSpan(
                    text: name,
                    style: AppText.body.copyWith(color: c.textPrimary),
                    children: [
                      if (hours != null) TextSpan(text: '  $hours', style: AppText.caption.copyWith(color: c.textWeak)),
                    ],
                  )),
                  Wrap(
                    spacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(l.reviewCount(count.done, count.planned), style: AppText.caption.copyWith(color: c.textSecondary)),
                      ConstrainedBox(
                        constraints: const BoxConstraints(minWidth: 44),
                        child: Text(l.reviewPercent(percent),
                            textAlign: TextAlign.end, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 6),
            _Meter(key: ValueKey('meter-${period.name}'), percent: percent),
          ],
        ),
      ),
    );
  }
}

/// 横条：底是主色的淡底，填充是主色。做得少不是出错，所以不换警告色
class _Meter extends StatelessWidget {
  const _Meter({super.key, required this.percent});

  final int percent;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return ClipRRect(
      borderRadius: AppRadius.full,
      child: Container(
        height: 8,
        color: c.primarySoft,
        alignment: AlignmentDirectional.centerStart,
        child: FractionallySizedBox(
          widthFactor: percent / 100,
          heightFactor: 1,
          child: DecoratedBox(decoration: BoxDecoration(color: c.primary, borderRadius: AppRadius.full)),
        ),
      ),
    );
  }
}

class _PostponedRow extends StatelessWidget {
  const _PostponedRow({required this.task, required this.onTap});

  final PostponedTask task;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final date = monthDayText(task.date, Localizations.localeOf(context).languageCode);
    return ListTile(
      title: Text(task.title, maxLines: 2, overflow: TextOverflow.ellipsis),
      subtitle: Text(
        task.done ? l.reviewPostponedLineDone(date, task.postponeCount) : l.reviewPostponedLine(date, task.postponeCount),
        style: AppText.caption,
      ),
      trailing: Icon(Icons.chevron_right, color: c.textWeak, size: 20),
      onTap: onTap,
    );
  }
}

class _Empty extends StatelessWidget {
  const _Empty({required this.view});

  final ReviewView view;
  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 72, 24, 24),
      child: Column(
        children: [
          Container(
            width: 72,
            height: 72,
            decoration: BoxDecoration(color: c.primarySoft, shape: BoxShape.circle),
            child: Icon(Icons.bar_chart_rounded, size: 36, color: c.primary),
          ),
          const SizedBox(height: 16),
          Text(
              switch (view) {
                ReviewView.week => l.reviewEmptyWeek,
                ReviewView.month => l.reviewEmpty,
                ReviewView.quarter => l.reviewEmptyQuarter,
                ReviewView.year => l.reviewEmptyYear,
              },
              textAlign: TextAlign.center, style: AppText.heading.copyWith(color: c.textPrimary)),
          const SizedBox(height: 6),
          Text(l.reviewEmptyHint, textAlign: TextAlign.center, style: AppText.caption.copyWith(color: c.textWeak)),
        ],
      ),
    );
  }
}
