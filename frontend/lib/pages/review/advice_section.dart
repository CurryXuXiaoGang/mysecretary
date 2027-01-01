import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/monthly_review.dart';
import '../../models/review_advice.dart';
import '../../providers/billing_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../theme/app_theme.dart';
import '../billing/open_billing.dart';
import 'review_section.dart';

/// 发布途中后端失败或退回旧版时没有这个接口，它答的 404 是英文原话，不能拿给用户看
bool _noSuchRoute(Object? error) => error is DioException && error.response?.statusCode == 404;

/// 秘书对这一期的建议：存着的直接显示，点了才写、写成了才扣点。没取到、没写成都只影响这一块。
/// 用周期编号做 key，一期一个：上一期的「正在写」、报错和晚到的结果，翻页以后都不会带过来
class AdviceSection extends ConsumerStatefulWidget {
  const AdviceSection({super.key, required this.review});

  /// 这一期的复盘。换成重取过的一份时，建议也跟着重取：数字变了，它可能过时了
  final PeriodReview review;

  @override
  ConsumerState<AdviceSection> createState() => _AdviceSectionState();
}

class _AdviceSectionState extends ConsumerState<AdviceSection> {
  bool _loaded = false; // 取到过，知道写没写过了
  ReviewAdvice? _advice; // 没写过时为空
  Object? _loadError; // 第一次就没取到，是为什么
  bool _retrying = false;
  bool _writing = false;
  Object? _writeError; // 上一次为什么没写成
  bool _missed = false; // 写的时候复盘重取过，写完要补着取一次

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(AdviceSection old) {
    super.didUpdateWidget(old);
    if (identical(widget.review, old.review)) return;
    if (_writing) {
      _missed = true;
    } else {
      _load(quiet: true);
    }
  }

  /// [quiet] 复盘重取以后、没写成以后用：没取到就留着现在的样子
  Future<void> _load({bool quiet = false}) async {
    try {
      final advice = await ApiService().getReviewAdvice(widget.review.period);
      if (!mounted) return;
      final shown = _advice;
      // 刚写好之前就去取的，晚到了：比手上的旧，不用
      if (shown != null && (advice == null || advice.writtenAt.isBefore(shown.writtenAt))) return;
      setState(() {
        _loaded = true;
        // 比手上的新：以为没写成的那次，其实写好了
        if (advice?.writtenAt != shown?.writtenAt) _writeError = null;
        _advice = advice;
      });
    } catch (e) {
      debugPrint('取建议失败: $e');
      if (mounted && !quiet) setState(() => _loadError = e);
    }
  }

  Future<void> _retry() async {
    setState(() => _retrying = true);
    await _load();
    if (mounted) setState(() => _retrying = false);
  }

  Future<void> _write() async {
    if (_writing) return; // 同一帧里连点两下，按钮还没来得及变灰
    final billing = ref.read(billingProvider.notifier); // 写完时可能已经离开这一页，先拿着
    setState(() {
      _writing = true;
      _writeError = null;
    });
    try {
      _advice = await ApiService().writeReviewAdvice(widget.review.period, seen: _advice?.writtenAt);
    } catch (e) {
      debugPrint('写建议失败: $e');
      _writeError = e;
    }
    billing.load(); // 没写成的也重取：断网时服务端可能其实写好、扣过点了
    if (!mounted) return;
    setState(() => _writing = false);
    // 没写成的再取一次，看看是不是其实写好了；点数不够的不会存下新的，不用取
    final error = _writeError;
    if (_missed || (error != null && !isOutOfCredits(error))) _load(quiet: true);
    _missed = false;
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final error = _loadError;
    // 还在取，或者服务端没有这个接口：不画
    if (!_loaded && (error == null || _noSuchRoute(error))) return const SizedBox.shrink();
    return ReviewSection(
      title: l.reviewAdviceTitle,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: _loaded
            ? _content(context)
            : _Reason(
                errorMessageOf(error!, fallback: l.taskDetailLoadFailed),
                action: l.commonRetry,
                onAction: _retrying ? null : _retry,
              ),
      ),
    );
  }

  Widget _content(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final advice = _advice;
    final error = _writeError;
    final body = AppText.body.copyWith(color: c.textPrimary);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (advice == null)
          Text(
              switch (widget.review.view) {
                ReviewView.week => l.reviewAdviceIntroWeek,
                ReviewView.month => l.reviewAdviceIntro,
                ReviewView.quarter => l.reviewAdviceIntroQuarter,
                ReviewView.year => l.reviewAdviceIntroYear,
              },
              style: body)
        else ...[
          for (final (i, line) in advice.text.split('\n').indexed) ...[
            if (i > 0) const SizedBox(height: 10),
            Text(line, style: body),
          ],
          if (advice.outdated) ...[
            const SizedBox(height: 12),
            Text(l.reviewAdviceOutdated, style: AppText.caption.copyWith(color: c.textSecondary)),
          ],
        ],
        const SizedBox(height: 12),
        if (error != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _Reason(
              _noSuchRoute(error) ? l.errorGeneric : failureReasonOf(error),
              action: isOutOfCredits(error) ? l.settingsTopUp : null,
              onAction: () {
                setState(() => _writeError = null); // 充值回来，不能还写着点数不足
                openBilling(context, from: 'banner');
              },
            ),
          ),
        OutlinedButton(
          style: OutlinedButton.styleFrom(
            minimumSize: const Size(0, 44),
            disabledForegroundColor: c.textWeak,
            side: BorderSide(color: c.border),
            shape: const RoundedRectangleBorder(borderRadius: AppRadius.md),
          ),
          onPressed: _writing ? null : _write,
          child: Text(_writing
              ? l.reviewAdviceWriting
              : advice == null
                  ? l.reviewAdviceWrite
                  : l.reviewAdviceRewrite),
        ),
        const SizedBox(height: 8),
        Text(l.reviewAdviceCost, style: AppText.caption.copyWith(color: c.textWeak)),
      ],
    );
  }
}

/// 没取到、没写成的原因，后面是能做的事；一行放不下时折行
class _Reason extends StatelessWidget {
  const _Reason(this.text, {required this.action, required this.onAction});

  final String text;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        children: [
          Text(text, style: AppText.caption.copyWith(color: context.colors.danger)),
          if (action case final label?) TextButton(onPressed: onAction, child: Text(label)),
        ],
      );
}
