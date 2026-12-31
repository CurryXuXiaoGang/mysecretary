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

/// 按月复盘：安排和打勾了多少、这个月的目标达成没有、什么时段最容易做完、延期最多的任务、秘书的建议。
/// 数字都是服务端给的；目标的结果在底部的聊天框里跟秘书说，页面上不能直接改
class ReviewPage extends ConsumerStatefulWidget {
  const ReviewPage({super.key});

  @override
  ConsumerState<ReviewPage> createState() => _ReviewPageState();
}

class _ReviewPageState extends ConsumerState<ReviewPage> {
  MonthlyReview? _review;
  String? _error;

  /// 正在看的月份；第一次打开时为空，由服务端按用户时区决定当月
  DateTime? _month;
  /// 第一次取到的那个月，就是当月
  DateTime? _thisMonth;
  int _asked = 0; // 第几次去取
  int _got = 0; // 用上的是第几次的，比它早的都不要了

  @override
  void initState() {
    super.initState();
    _load(null);
  }

  /// [quiet] 从任务详情返回、秘书回复完、切回来时用：不转圈，没取到就留着原来的内容
  Future<void> _load(DateTime? month, {bool quiet = false}) async {
    final turn = ++_asked;
    _month = month;
    if (!quiet) {
      _got = turn; // 翻月、重试是从头来，以前去取的晚到了也不要
      setState(() {
        _review = null;
        _error = null;
      });
    }
    try {
      final review = await ApiService().getMonthlyReview(month);
      if (!mounted || turn < _got) return;
      _got = turn;
      setState(() {
        _review = review;
        _month = review.month;
        _error = null;
      });
      _thisMonth ??= review.month;
      if (!quiet) _recordView(review.month);
    } catch (e) {
      debugPrint('取复盘失败: $e');
      if (!mounted || turn < _got || quiet) return;
      setState(() => _error = errorMessageOf(e, fallback: currentL10n().taskDetailLoadFailed));
    }
  }

  Future<void> _refresh() => _load(_month, quiet: true);

  void _recordView(DateTime month) {
    final now = _thisMonth!;
    Usage.record(UsageEvent.reviewViewed, {'month_offset': (now.year - month.year) * 12 + now.month - month.month});
  }

  Future<void> _openTask(String id) async {
    await context.push('/task/$id');
    if (mounted) await _refresh();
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
                hintText: l.inlineChatHintReview,
                entry: 'review_inline',
                maxPanelHeight: constraints.maxHeight * 0.5,
                availableHeight: constraints.maxHeight - MediaQuery.paddingOf(context).bottom,
                contextBuilder: () {
                  final month = _month; // 一次都没取到时还不知道是哪个月，不带
                  return month == null ? null : ChatContext.review(month);
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _body(AppLocalizations l) {
    final c = context.colors;
    final review = _review;
    if (_error != null) {
      return Center(
        // 键盘弹起、展开对话时上面只剩一点地方，放不下就能滚
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(_error!, textAlign: TextAlign.center, style: AppText.body.copyWith(color: c.textSecondary)),
              const SizedBox(height: 12),
              TextButton(onPressed: () => _load(_month), child: Text(l.commonRetry)),
            ],
          ),
        ),
      );
    }
    if (review == null) return const Center(child: CircularProgressIndicator());
    final hasTasks = review.total.planned > 0;
    final hasGoals = review.goalCounts.total > 0;
    // 不用 ListView：它会拆掉滚出去的部分，写到一半的建议就丢了
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _MonthBar(review: review, onPick: _load),
          const SizedBox(height: 12),
          if (!hasTasks && !hasGoals) const _Empty(),
          if (hasTasks) _TotalCard(review: review),
          if (hasGoals || review.isNow) GoalsSection(review: review, onOpen: _openTask),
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
          if (hasTasks || hasGoals) AdviceSection(key: ValueKey(review.month), review: review),
        ],
      ),
    );
  }
}

class _MonthBar extends StatelessWidget {
  const _MonthBar({required this.review, required this.onPick});

  final MonthlyReview review;
  final void Function(DateTime month) onPick;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    Widget arrow(IconData icon, String tooltip, DateTime? month) => IconButton(
          icon: Icon(icon),
          tooltip: tooltip,
          onPressed: month == null ? null : () => onPick(month),
        );
    return Row(
      children: [
        arrow(Icons.chevron_left_rounded, l.reviewPreviousMonth, review.previousMonth),
        Expanded(
          child: Text(
            yearMonthText(review.month, Localizations.localeOf(context).languageCode),
            textAlign: TextAlign.center,
            style: AppText.heading.copyWith(color: context.colors.textPrimary),
          ),
        ),
        arrow(Icons.chevron_right_rounded, l.reviewNextMonth, review.nextMonth),
      ],
    );
  }
}

class _TotalCard extends StatelessWidget {
  const _TotalCard({required this.review});

  final MonthlyReview review;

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
            if (isNow) Text(l.reviewSoFar, style: small),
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
  const _Empty();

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
          Text(l.reviewEmpty, textAlign: TextAlign.center, style: AppText.heading.copyWith(color: c.textPrimary)),
          const SizedBox(height: 6),
          Text(l.reviewEmptyHint, textAlign: TextAlign.center, style: AppText.caption.copyWith(color: c.textWeak)),
        ],
      ),
    );
  }
}
