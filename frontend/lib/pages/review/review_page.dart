import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/app_language.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/date_text.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/monthly_review.dart';
import '../../services/analytics/usage.dart';
import '../../services/analytics/usage_events.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../theme/app_theme.dart';

/// 按月复盘：安排和打勾了多少、什么时段最容易做完、延期最多的任务。数字都是服务端给的
class ReviewPage extends StatefulWidget {
  const ReviewPage({super.key});

  @override
  State<ReviewPage> createState() => _ReviewPageState();
}

class _ReviewPageState extends State<ReviewPage> {
  MonthlyReview? _review;
  String? _error;

  /// 正在看的月份；第一次打开时为空，由服务端按用户时区决定当月
  DateTime? _month;
  /// 第一次取到的那个月，就是当月
  DateTime? _thisMonth;
  int _loads = 0;

  @override
  void initState() {
    super.initState();
    _load(null);
  }

  /// [quiet] 从任务详情返回时用：不转圈，没取到就留着原来的数字
  Future<void> _load(DateTime? month, {bool quiet = false}) async {
    // 返回后重取的还没回来就翻月，会有两个请求叠在一起，只认最后一次的
    final turn = ++_loads;
    _month = month;
    if (!quiet) {
      setState(() {
        _review = null;
        _error = null;
      });
    }
    try {
      final review = await ApiService().getMonthlyReview(month);
      if (!mounted || turn != _loads) return;
      setState(() {
        _review = review;
        _month = review.month;
      });
      _thisMonth ??= review.month;
      if (!quiet) _recordView(review.month);
    } catch (e) {
      debugPrint('取复盘失败: $e');
      if (!mounted || turn != _loads || quiet) return;
      setState(() => _error = errorMessageOf(e, fallback: currentL10n().taskDetailLoadFailed));
    }
  }

  void _recordView(DateTime month) {
    final now = _thisMonth!;
    Usage.record(UsageEvent.reviewViewed, {'month_offset': (now.year - month.year) * 12 + now.month - month.month});
  }

  Future<void> _openTask(String id) async {
    await context.push('/task/$id');
    if (mounted) await _load(_month, quiet: true);
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return Scaffold(
      appBar: AppBar(title: Text(l.reviewTitle)),
      // 底边不让出来：列表铺到屏幕最底下，手势条那一段留在列表的内边距里
      body: SafeArea(top: false, bottom: false, child: _body(l)),
    );
  }

  Widget _body(AppLocalizations l) {
    final c = context.colors;
    final review = _review;
    if (_error != null) {
      return Center(
        child: Padding(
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
    return ListView(
      padding: EdgeInsets.fromLTRB(16, 0, 16, 32 + MediaQuery.paddingOf(context).bottom),
      children: [
        _MonthBar(review: review, onPick: _load),
        const SizedBox(height: 12),
        if (review.total.planned == 0)
          const _Empty()
        else ...[
          _TotalCard(review: review),
          _Section(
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
            _Section(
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
      ],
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
    // 后面没有可翻的月份，看的就是当月
    final isNow = review.nextMonth == null;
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

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(left: 4, bottom: 8),
              child: Text(title, style: AppText.captionStrong.copyWith(color: context.colors.textWeak)),
            ),
            Card(margin: EdgeInsets.zero, clipBehavior: Clip.antiAlias, child: child),
          ],
        ),
      );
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
