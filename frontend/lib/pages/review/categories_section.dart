import 'dart:math';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/monthly_review.dart';
import '../../models/review_categories.dart';
import '../../providers/billing_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../theme/app_theme.dart';
import '../billing/open_billing.dart';
import 'goal_marks.dart';
import 'review_section.dart';

/// 发布途中后端失败或退回旧版时没有这些接口
bool _noSuchRoute(Object error) => error is DioException && error.response?.statusCode == 404;

/// 内置大类按语言写；自定义的原样写
String _majorText(AppLocalizations l, String? major) => switch (major) {
      null => l.reviewCategoriesUnsorted,
      'work' => l.reviewCategoriesWork,
      'growth' => l.reviewCategoriesGrowth,
      'health' => l.reviewCategoriesHealth,
      'mind' => l.reviewCategoriesMind,
      'family' => l.reviewCategoriesFamily,
      'social' => l.reviewCategoriesSocial,
      'finance' => l.reviewCategoriesFinance,
      'chores' => l.reviewCategoriesChores,
      'leisure' => l.reviewCategoriesLeisure,
      'other' => l.reviewCategoriesOther,
      _ => major,
    };

String _timeText(AppLocalizations l, int minutes) {
  final h = minutes ~/ 60, m = minutes % 60;
  if (h == 0) return l.reviewCategoriesMinutes(m);
  return m == 0 ? l.reviewCategoriesHours(h) : l.reviewCategoriesHoursMinutes(h, m);
}

// 0 分钟（都没写时长）只写件数
String _sumText(AppLocalizations l, int count, int minutes) =>
    minutes == 0 ? l.reviewCategoriesCount(count) : l.reviewCategoriesSum(count, _timeText(l, minutes));

/// 「时间花在哪」：这一期打勾的事按目标、按分类看；点了才让 AI 归类。没取到、没归成都只影响这一块。
/// 用周期编号做 key，一期一个：换了周期，归类就停了，报错和晚到的结果也不会带过来
class CategoriesSection extends ConsumerStatefulWidget {
  const CategoriesSection({super.key, required this.review});

  /// 这一期的复盘。换成重取过的一份时，这一块也跟着重取
  final PeriodReview review;

  @override
  ConsumerState<CategoriesSection> createState() => _CategoriesSectionState();
}

class _CategoriesSectionState extends ConsumerState<CategoriesSection> {
  CategoryView? _data;
  Object? _loadError; // 第一次就没取到，是为什么
  bool _retrying = false;
  bool _sorting = false;
  Object? _sortError; // 上一次为什么没归成
  bool _saving = false; // 正在认可、否掉、改分类
  bool _byGoal = true;
  final _open = <String>{}; // 点开了哪几组
  int _asked = 0; // 第几次去要
  int _got = 0; // 用上的是第几次的，比它早的都不要了
  bool _stale = false; // 归类途中别处改过，归完要补着取一次

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(CategoriesSection old) {
    super.didUpdateWidget(old);
    if (identical(widget.review, old.review)) return;
    _sortError = null; // 内容要换了，上次没归成的原因过时了
    _refresh();
  }

  Future<void> _refresh() {
    if (_sorting) _stale = true; // 在路上的那一批可能是改之前算的
    return _load(quiet: true);
  }

  /// [quiet] 已经画过、重取用：没取到就留着现在的样子
  Future<void> _load({bool quiet = false}) async {
    final turn = ++_asked;
    try {
      final data = await ApiService().getReviewCategories(widget.review.period);
      if (!mounted || turn < _got) return;
      _got = turn;
      setState(() {
        _data = data;
        _loadError = null;
      });
    } catch (e) {
      debugPrint('取归类失败: $e');
      if (mounted && !quiet) setState(() => _loadError = e);
    }
  }

  Future<void> _retry() async {
    setState(() => _retrying = true);
    await _load();
    if (mounted) setState(() => _retrying = false);
  }

  /// 这一页上面是不是盖了别的页面（任务详情、充值）。自己的弹层、确认框不是页面，不算
  bool get _covered {
    Route<dynamic>? top;
    // 只为看一眼最上面是哪个：第一个就返回 true，什么都不会关掉
    Navigator.of(context).popUntil((route) {
      top = route;
      return true;
    });
    return top is PageRoute && top != ModalRoute.of(context);
  }

  /// 一批一批地归，剩下的件数变少就接着来；离开这一页、换了周期就停
  Future<void> _sort() async {
    if (_sorting) return; // 同一帧里连点两下，按钮还没来得及变灰
    final billing = ref.read(billingProvider.notifier); // 归完时可能已经离开这一页，先拿着
    final period = widget.review.period;
    setState(() {
      _sorting = true;
      _sortError = null;
    });
    var left = _data!.pending;
    Object? error;
    try {
      while (mounted) {
        final data = await ApiService().classifyReviewCategories(period);
        if (!mounted) break;
        _got = ++_asked;
        setState(() => _data = data);
        if (data.pending <= 0 || data.pending >= left || _covered) break;
        left = data.pending;
      }
    } catch (e) {
      debugPrint('归类失败: $e');
      error = e;
    }
    billing.load(); // 没归成的也重取：断网时服务端可能其实归好、扣过点了
    if (!mounted) return;
    setState(() {
      _sorting = false;
      _sortError = error;
    });
    // 没归成的再取一次，看看是不是其实归好了；点数不够的不用取
    if (_stale || (error != null && !isOutOfCredits(error))) _load(quiet: true);
    _stale = false;
  }

  /// 认可、否掉、改分类：发出去再重取，没成也取，请求可能已经在服务端生效
  Future<void> _save(Future<void> Function() send) async {
    if (_saving) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() {
      _saving = true;
      _sortError = null;
    });
    try {
      await send();
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(failureReasonOf(e))));
    }
    if (!mounted) return;
    await _refresh();
    if (mounted) setState(() => _saving = false);
  }

  Future<void> _change(CategoryItem item) async {
    final picked = await showModalBottomSheet<({String major, String? sub})>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _LabelSheet(item: item, majors: _data!.majors, subs: _data!.subs),
    );
    if (picked == null || !mounted) return;
    await _save(() => ApiService().setReviewLabel(item.taskIds.first, picked.major, picked.sub));
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final data = _data;
    final error = _loadError;
    // 还在取、服务端没有这个接口、内容看不懂、没有打勾的事：不画
    if (data == null ? error is! DioException || _noSuchRoute(error) : data.count == 0) return const SizedBox.shrink();
    final weak = AppText.caption.copyWith(color: c.textWeak);
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 4, bottom: 8),
            child: Text(l.reviewCategoriesTitle, style: AppText.captionStrong.copyWith(color: c.textWeak)),
          ),
          if (data == null)
            Card(
              margin: EdgeInsets.zero,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: ReviewReason(errorMessageOf(error!, fallback: l.taskDetailLoadFailed),
                    action: l.commonRetry, onAction: _retrying ? null : _retry),
              ),
            )
          else ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 0, 4, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // 组多了按钮会被顶出屏幕，进度在这里也写一遍；读屏只念按钮那一处
                  if (_sorting) ExcludeSemantics(child: Text(l.reviewCategoriesSorting(data.pending), style: weak)),
                  Text(
                      data.minutes == 0
                          ? l.reviewCategoriesTotalCount(data.count)
                          : l.reviewCategoriesTotal(data.count, _timeText(l, data.minutes)),
                      style: weak),
                  if (data.untimed > 0) Text(l.reviewCategoriesUntimed(data.untimed), style: weak),
                ],
              ),
            ),
            _tabs(context),
            const SizedBox(height: 8),
            if (_byGoal && data.shared > 0)
              Padding(
                padding: const EdgeInsets.fromLTRB(4, 0, 4, 8),
                child: Text(l.reviewTimeShared(data.shared), style: weak),
              ),
            _card(context, data),
            ..._sortArea(context, data),
          ],
        ],
      ),
    );
  }

  Widget _tabs(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return SegmentedButton<bool>(
      showSelectedIcon: false,
      // 和上面周、月、季、年那一排一个样子
      style: SegmentedButton.styleFrom(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        selectedBackgroundColor: c.primarySoft,
        selectedForegroundColor: c.primary,
        foregroundColor: c.textPrimary,
        side: BorderSide(color: c.border),
      ),
      segments: [
        for (final (value, label) in [(true, l.reviewCategoriesByGoal), (false, l.reviewCategoriesByCategory)])
          ButtonSegment(value: value, label: FittedBox(fit: BoxFit.scaleDown, child: Text(label))),
      ],
      selected: {_byGoal},
      onSelectionChanged: (picked) => setState(() => _byGoal = picked.first),
    );
  }

  Widget _card(BuildContext context, CategoryView data) {
    final groups = _byGoal ? [...data.goals, ...data.others] : data.categories;
    // 横条按列出来的几组里最长的算；时长全是 0 时按件数
    final byMinutes = groups.any((g) => g.minutes > 0);
    int size(CategoryGroup g) => byMinutes ? g.minutes : g.count;
    final most = groups.fold(1, (m, g) => max(m, size(g)));
    return Card(
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (i, group) in groups.indexed) ...[
            if (i > 0) const Divider(height: 1),
            ..._group(context, group, size(group) / most),
          ],
        ],
      ),
    );
  }

  List<Widget> _group(BuildContext context, CategoryGroup group, double share) {
    final c = context.colors;
    final l = context.l10n;
    // 自定义大类可能起任何名字，没归类的用不会撞上的写法
    final id = group.goalId != null ? 'goal-${group.goalId}' : (group.major == null ? 'unsorted' : 'major-${group.major}');
    final key = '${_byGoal ? 'goal' : 'category'}/$id';
    final open = _open.contains(key);
    return [
      MergeSemantics(
        child: Semantics(
          button: true,
          expanded: open,
          child: InkWell(
            onTap: () => setState(() => open ? _open.remove(key) : _open.add(key)),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // 放得下时名字在左、件数和时间在右；放不下折到下一行
                  Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 8,
                    children: [
                      Text.rich(TextSpan(
                        text: group.goalId != null ? group.title : _majorText(l, group.major),
                        style: AppText.bodyStrong.copyWith(color: c.textPrimary),
                        children: [
                          if (group.level case final level?)
                            TextSpan(text: '  ${goalKindText(l, level)}', style: AppText.caption.copyWith(color: c.textWeak)),
                        ],
                      )),
                      Text(_sumText(l, group.count, group.minutes),
                          style: AppText.caption.copyWith(color: c.textWeak)),
                    ],
                  ),
                  const SizedBox(height: 6),
                  ReviewMeter(key: ValueKey('category-meter-$id'), share: share),
                ],
              ),
            ),
          ),
        ),
      ),
      if (open)
        for (final item in group.items) _item(context, item),
    ];
  }

  Widget _item(BuildContext context, CategoryItem item) {
    final c = context.colors;
    final l = context.l10n;
    final goal = item.goal;
    final guessed = goal != null && goal.guessed;
    final meta = [
      _sumText(l, item.count, item.minutes),
      if (_byGoal && item.major != null) _majorText(l, item.major),
      if (item.sub case final sub?) sub,
      // 按分类看时没有目标那一层：算在几个目标里的写第一个加个数；猜的得写出是哪一个，不然不知道在认可什么
      if (!_byGoal && goal != null)
        if (item.goalCount > 1) l.reviewTimeGoalMore(goal.title, item.goalCount) else if (guessed) goal.title,
    ].join(' · ');
    Widget button(String text, VoidCallback run) => TextButton(
          style: TextButton.styleFrom(minimumSize: const Size(44, 44), textStyle: AppText.captionStrong),
          onPressed: _saving ? null : run,
          child: Text(text),
        );
    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 0, 8, 8),
      // 按钮放得下时在右边，放不下折到下一行
      child: SizedBox(
        width: double.infinity,
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          children: [
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(item.title, style: AppText.body.copyWith(color: c.textPrimary)),
                Wrap(
                  spacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Text(meta, style: AppText.caption.copyWith(color: c.textWeak)),
                    if (guessed)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 1),
                        decoration: BoxDecoration(color: c.primarySoft, borderRadius: AppRadius.full),
                        child: Text(l.reviewCategoriesGuess, style: AppText.caption.copyWith(color: c.primary)),
                      ),
                  ],
                ),
              ],
            ),
            Wrap(
              children: [
                if (guessed) ...[
                  button(l.reviewCategoriesYes,
                      () => _save(() => ApiService().answerReviewGoal(item.taskIds, goal.goalId, true))),
                  button(l.reviewCategoriesNo,
                      () => _save(() => ApiService().answerReviewGoal(item.taskIds, goal.goalId, false))),
                ],
                if (item.major != null) button(l.reviewCategoriesChange, () => _change(item)),
              ],
            ),
          ],
        ),
      ),
    );
  }

  /// 「AI 归类」按钮、没归成的原因和扣点说明
  List<Widget> _sortArea(BuildContext context, CategoryView data) {
    final c = context.colors;
    final l = context.l10n;
    final error = _sortError;
    final button = _sorting || data.pending > 0;
    return [
      if (error != null) ...[
        const SizedBox(height: 8),
        ReviewReason(
          _noSuchRoute(error) ? l.errorGeneric : failureReasonOf(error),
          action: isOutOfCredits(error) ? l.settingsTopUp : null,
          onAction: () {
            setState(() => _sortError = null); // 充值回来，不能还写着点数不足
            openBilling(context, from: 'banner');
          },
        ),
      ],
      if (button) ...[
        const SizedBox(height: 8),
        OutlinedButton(
          style: OutlinedButton.styleFrom(
            minimumSize: const Size(0, 44),
            disabledForegroundColor: c.textWeak,
            side: BorderSide(color: c.border),
            shape: const RoundedRectangleBorder(borderRadius: AppRadius.md),
          ),
          onPressed: _sorting ? null : _sort,
          child: Text(_sorting ? l.reviewCategoriesSorting(data.pending) : l.reviewCategoriesSort(data.pending),
              textAlign: TextAlign.center),
        ),
        const SizedBox(height: 8),
        Text(l.reviewCategoriesCost(data.estimatedPoints), style: AppText.caption.copyWith(color: c.textWeak)),
      ],
    ];
  }
}

/// 改分类的底部弹层：大类单选，内置的、用过的自定义大类，或者新起一个名字；小类可填
class _LabelSheet extends StatefulWidget {
  const _LabelSheet({required this.item, required this.majors, required this.subs});

  /// 大类一定有：没归类的事没有「改分类」
  final CategoryItem item;

  /// 已有的自定义大类
  final List<String> majors;

  /// 各大类已有的小类
  final Map<String, List<String>> subs;

  @override
  State<_LabelSheet> createState() => _LabelSheetState();
}

class _LabelSheetState extends State<_LabelSheet> {
  late String? _major = widget.item.major; // 空是在起新大类的名字
  final _name = TextEditingController();
  late final _sub = TextEditingController(text: widget.item.sub);

  @override
  void dispose() {
    _name.dispose();
    _sub.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final label = AppText.captionStrong.copyWith(color: c.textWeak);
    final media = MediaQuery.of(context);
    final major = _major ?? _name.text.trim(); // 要发出去的大类
    // 换了大类，原来的小类不跟过去；换回来再填上。点已经选中的不动填好的小类
    Widget chip(String text, String? value) => ChoiceChip(
        label: Text(text),
        selected: value == _major,
        onSelected: (_) {
          if (value == _major) return;
          setState(() => _major = value);
          _sub.text = value == widget.item.major ? widget.item.sub ?? '' : '';
        });
    // 键盘那一段留在滚动区外面：滚动区跟着变矮，点中的输入框才会滚到键盘上面。
    // 取消、保存也在滚动区外面：大类多、键盘弹起时一直看得见
    return Padding(
      padding: EdgeInsets.only(bottom: media.viewInsets.bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(widget.item.title, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
                  const SizedBox(height: 12),
                  Text(l.reviewCategoriesMajor, style: label),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    children: [
                      for (final key in reviewMajors) chip(_majorText(l, key), key),
                      for (final name in widget.majors) chip(name, name),
                      chip(l.reviewCategoriesNewMajor, null),
                    ],
                  ),
                  if (_major == null) ...[
                    const SizedBox(height: 8),
                    TextField(
                      key: const Key('category-major'),
                      controller: _name,
                      // 键盘弹起时连同下面的字数一起滚出来
                      scrollPadding: const EdgeInsets.all(48),
                      maxLength: 20,
                      autofocus: true,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(hintText: l.reviewCategoriesNameIt),
                    ),
                ],
                const SizedBox(height: 16),
                TextField(
                  key: const Key('category-sub'),
                  controller: _sub,
                  // 键盘弹起时连同下面的字数一起滚出来
                  scrollPadding: const EdgeInsets.all(48),
                  maxLength: 20,
                  decoration: InputDecoration(labelText: l.reviewCategoriesSub),
                ),
                if (widget.subs[major] case final subs?)
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    children: [for (final sub in subs) ActionChip(label: Text(sub), onPressed: () => _sub.text = sub)],
                  ),
                Text(widget.item.sameName > 1 ? l.reviewCategoriesSameName(widget.item.sameName) : l.reviewCategoriesSameLater,
                    style: AppText.caption.copyWith(color: c.textWeak)),
                ],
              ),
            ),
          ),
          Padding(
            padding: EdgeInsets.fromLTRB(16, 8, 16, 16 + media.padding.bottom),
            child: OverflowBar(
              alignment: MainAxisAlignment.end,
              spacing: 8,
              children: [
                TextButton(onPressed: () => Navigator.pop(context), child: Text(l.commonCancel)),
                TextButton(
                  onPressed: major.isEmpty
                      ? null
                      : () {
                          final sub = _sub.text.trim();
                          Navigator.pop(context, (major: major, sub: sub.isEmpty ? null : sub));
                        },
                  child: Text(l.commonSave),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
