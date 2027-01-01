import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:table_calendar/table_calendar.dart';
import '../../l10n/date_text.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/chat_context.dart';
import '../../providers/app_return_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/calendar_provider.dart';
import '../../providers/chat_provider.dart';
import '../../models/task.dart';
import '../../services/analytics/usage.dart';
import '../../services/analytics/usage_events.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';
import '../chat/widgets/inline_chat.dart';

class CalendarPage extends ConsumerStatefulWidget {
  const CalendarPage({super.key});

  @override
  ConsumerState<CalendarPage> createState() => _CalendarPageState();
}

class _CalendarPageState extends ConsumerState<CalendarPage> {
  DateTime _focusedDay = DateTime.now();
  Timer? _flip; // 翻月停下来才换下面那一天，连着翻时中间的月份不取不闪

  @override
  void initState() {
    super.initState();
    Usage.record(UsageEvent.calendarViewed, {'view': 'month'});
    WidgetsBinding.instance.addPostFrameCallback((_) => _init());
  }

  @override
  void dispose() {
    _flip?.cancel();
    super.dispose();
  }

  void _init() {
    if (mounted) ref.read(calendarProvider.notifier).init(marksMonth: _focusedDay);
  }

  void _retry() => ref.read(calendarProvider.notifier).retry(marksMonth: _focusedDay);

  // 这天的任务没取到、也没有旧的可看：和任务详情没取到时一样
  Widget _failed(String reason) => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(reason, textAlign: TextAlign.center, style: AppText.body.copyWith(color: context.colors.textSecondary)),
              const SizedBox(height: 16),
              TextButton(onPressed: _retry, child: Text(context.l10n.commonRetry)),
            ],
          ),
        ),
      );

  // 旧的还在，只是没取到新的：在列表上面写一行
  Widget _failedLine(String reason) => Padding(
        padding: const EdgeInsets.only(left: 16, right: 8, bottom: 4),
        child: Row(
          children: [
            Expanded(child: Text(reason, style: AppText.caption.copyWith(color: context.colors.textSecondary))),
            TextButton(onPressed: _retry, child: Text(context.l10n.commonRetry)),
          ],
        ),
      );

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(calendarProvider);
    final now = DateTime.now();
    final selected = state.selectedDate;
    final c = context.colors;
    final l = context.l10n;
    final locale = Localizations.localeOf(context).languageCode;
    final weekdayStyle = AppText.captionStrong.copyWith(color: c.textWeak);

    ref.listen<int>(chatProvider.select((s) => s.completedReplies), (prev, next) {
      // 变回 0 是换了账户、登录失效，聊天整个重来了
      if (next > (prev ?? 0)) ref.read(calendarProvider.notifier).refreshSelectedDay(marksMonth: _focusedDay);
    });
    ref.listen<int>(appReturnsProvider, (_, __) => ref.read(calendarProvider.notifier).refreshSelectedDay(marksMonth: _focusedDay));
    // 过了零点，选中的「今天」换成新的一天：月历停在原来那个月的，跟着翻过去
    ref.listen<DateTime>(calendarProvider.select((s) => s.selectedDate), (before, now) {
      if (!ref.read(authProvider).isLoggedIn) return;
      if (before == null || _focusedDay.year != before.year || _focusedDay.month != before.month) return;
      setState(() => _focusedDay = now);
      if (now.month != before.month) ref.read(calendarProvider.notifier).loadMonthMarks(month: now);
    });
    // 停在这一页时换了账户、清空了测试数据：日历整个重来，什么都还没取
    ref.listen(calendarProvider.notifier, (_, __) {
      _flip?.cancel();
      if (!ref.read(authProvider).isLoggedIn) return; // 登录失效了，马上去登录页
      setState(() => _focusedDay = DateTime.now());
      WidgetsBinding.instance.addPostFrameCallback((_) => _init());
    });

    final first = DateTime.now().subtract(const Duration(days: 365));
    final last = DateTime.now().add(const Duration(days: 365));

    String headerText;
    if (isSameDay(selected, now)) {
      headerText = l.calendarToday;
    } else {
      headerText = monthDayText(selected, locale);
    }

    final taskCount = state.selectedDateTasks.length;
    final completedCount = state.selectedDateTasks.where((t) => t.isCompleted).length;

    final content = CustomScrollView(
        slivers: [
          SliverAppBar(
            expandedHeight: 76,
            pinned: true,
            flexibleSpace: FlexibleSpaceBar(
              background: SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            yearMonthText(now, locale),
                            style: AppText.caption.copyWith(color: c.textWeak),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            l.calendarTitle,
                            style: AppText.title.copyWith(color: c.textPrimary),
                          ),
                        ],
                      ),
                      const Spacer(),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                        decoration: BoxDecoration(
                          color: c.primarySoft,
                          borderRadius: AppRadius.full,
                        ),
                        child: Row(children: [
                          Icon(Icons.calendar_today_rounded, size: 14, color: c.primary),
                          const SizedBox(width: 6),
                          Text(
                            monthDayText(now, locale),
                            style: AppText.captionStrong.copyWith(color: c.primary),
                          ),
                        ]),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),

          SliverToBoxAdapter(
            child: Column(
              children: [
                // Calendar card
                Card(
                  margin: const EdgeInsets.all(16),
                  child: TableCalendar<Task>(
                    locale: locale,
                    // 自带的 16 放不下中文，系统字号调大了也要跟着高；格子窄、放不下一行的，整个缩小
                    daysOfWeekHeight: (MediaQuery.textScalerOf(context).scale(weekdayStyle.fontSize!) * weekdayStyle.height!).ceilToDouble() + 4,
                    firstDay: first,
                    lastDay: last,
                    focusedDay: _focusedDay,
                    selectedDayPredicate: (day) => isSameDay(day, state.selectedDate),
                    calendarFormat: CalendarFormat.month,
                    availableCalendarFormats: const {CalendarFormat.month: 'Month'},
                    // 只收左右滑（翻月）。缺省连上下滑也收，手指放在月历上就滚不动整页
                    availableGestures: AvailableGestures.horizontalSwipe,
                    onDaySelected: (selected, focused) {
                      _flip?.cancel(); // 自己点了，以点的为准
                      Usage.record(UsageEvent.calendarViewed, {'view': 'day'});
                      setState(() => _focusedDay = focused);
                      ref.read(calendarProvider.notifier).selectDate(selected);
                    },
                    onPageChanged: (focusedDay) {
                      // 不是用户翻的，是这里换了日子、月历自己翻过来的：圆点已经在取了
                      if (focusedDay.year == _focusedDay.year && focusedDay.month == _focusedDay.month) return;
                      Usage.record(UsageEvent.calendarViewed, {'view': 'month'});
                      setState(() => _focusedDay = focusedDay);
                      ref.read(calendarProvider.notifier).loadMonthMarks(month: focusedDay);
                      _flip?.cancel();
                      _flip = Timer(const Duration(milliseconds: 300), () {
                        if (mounted) ref.read(calendarProvider.notifier).selectSameDayIn(focusedDay, first: first, last: last);
                      });
                    },
                    eventLoader: (day) {
                      final dateStr = '${day.year}-${day.month.toString().padLeft(2, '0')}-${day.day.toString().padLeft(2, '0')}';
                      final count = state.calendarMarks[dateStr] ?? 0;
                      return List.generate(count > 3 ? 3 : count, (_) => Task(
                        id: '', userId: '', level: 4, title: '',
                        periodStart: dateStr, periodEnd: dateStr,
                        status: 1, source: 1, syncedToSystemCalendar: false,
                        createdAt: DateTime.now(), updatedAt: DateTime.now(),
                      ));
                    },
                    headerStyle: HeaderStyle(
                      formatButtonVisible: false,
                      titleCentered: true,
                      titleTextStyle: AppText.heading.copyWith(color: c.textPrimary),
                      leftChevronIcon: Container(
                        padding: const EdgeInsets.all(6),
                        decoration: BoxDecoration(color: c.subtle, shape: BoxShape.circle),
                        child: Icon(Icons.chevron_left_rounded, size: 20, color: c.textSecondary),
                      ),
                      rightChevronIcon: Container(
                        padding: const EdgeInsets.all(6),
                        decoration: BoxDecoration(color: c.subtle, shape: BoxShape.circle),
                        child: Icon(Icons.chevron_right_rounded, size: 20, color: c.textSecondary),
                      ),
                    ),
                    calendarBuilders: CalendarBuilders(
                      // 和自带的一样，不念给读屏听：点日子时会念是星期几
                      dowBuilder: (_, day) => ExcludeSemantics(
                        child: Center(
                          child: FittedBox(fit: BoxFit.scaleDown, child: Text(DateFormat.E(locale).format(day), style: weekdayStyle)),
                        ),
                      ),
                    ),
                    calendarStyle: CalendarStyle(
                      outsideDaysVisible: false,
                      selectedDecoration: BoxDecoration(
                        color: c.primary,
                        shape: BoxShape.circle,
                      ),
                      todayDecoration: BoxDecoration(
                        color: c.primarySoft,
                        shape: BoxShape.circle,
                      ),
                      todayTextStyle: AppText.bodyStrong.copyWith(color: c.primary),
                      selectedTextStyle: AppText.bodyStrong.copyWith(color: c.onPrimary),
                      weekendTextStyle: AppText.body.copyWith(color: c.textWeak),
                      markerDecoration: BoxDecoration(
                        color: c.primary,
                        shape: BoxShape.circle,
                      ),
                      markersMaxCount: 3,
                      markerSize: 5,
                      markerMargin: const EdgeInsets.symmetric(horizontal: 1),
                      cellMargin: const EdgeInsets.all(4),
                    ),
                  ),
                ),

                // Selected day summary bar
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(headerText, style: AppText.heading.copyWith(color: c.textPrimary)),
                            if (taskCount > 0)
                              Text(l.calendarProgress(completedCount, taskCount),
                                  style: AppText.caption.copyWith(color: c.textWeak)),
                          ],
                        ),
                      ),
                      if (taskCount > 0)
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                          decoration: BoxDecoration(
                            color: taskCount == completedCount ? c.successSoft : c.primarySoft,
                            borderRadius: AppRadius.full,
                          ),
                          child: Text(
                            taskCount == completedCount ? l.calendarAllDone : l.calendarTaskCount(taskCount),
                            style: AppText.captionStrong.copyWith(
                              color: taskCount == completedCount ? c.success : c.primary,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
              ],
            ),
          ),

          // Task list
          if (state.error case final reason? when taskCount > 0) SliverToBoxAdapter(child: _failedLine(reason)),
          if (state.error case final reason? when taskCount == 0)
            SliverFillRemaining(hasScrollBody: false, child: _failed(reason))
          else if (!state.selectedDateLoaded)
            const SliverFillRemaining(hasScrollBody: false, child: Center(child: CircularProgressIndicator()))
          else if (taskCount == 0)
            SliverFillRemaining(
              hasScrollBody: false,
              child: Center(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Container(
                      width: 72,
                      height: 72,
                      decoration: BoxDecoration(
                        color: c.primarySoft,
                        shape: BoxShape.circle,
                      ),
                      child: Icon(Icons.event_available_rounded, size: 36, color: c.primary),
                    ),
                    const SizedBox(height: 16),
                    Text(l.calendarEmpty, style: AppText.heading.copyWith(color: c.textPrimary)),
                    const SizedBox(height: 6),
                    Text(l.calendarEmptyHint, style: AppText.caption.copyWith(color: c.textWeak)),
                  ],
                ),
              ),
            )
          else
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
              sliver: SliverList(
                delegate: SliverChildBuilderDelegate(
                  (ctx, i) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: _SwipeToDelete(task: state.selectedDateTasks[i], child: _TaskCard(task: state.selectedDateTasks[i])),
                  ),
                  childCount: state.selectedDateTasks.length,
                ),
              ),
            ),
        ],
      );

    return Scaffold(
      body: LayoutBuilder(
        builder: (context, constraints) => Column(
          children: [
            Expanded(child: content),
            InlineChat(
              hintText: l.inlineChatHintCalendar,
              entry: 'calendar_inline',
              keepsDraft: true,
              maxPanelHeight: constraints.maxHeight * 0.5,
              availableHeight: constraints.maxHeight,
              contextBuilder: () => ChatContext.calendar(ref.read(calendarProvider).selectedDate),
            ),
          ],
        ),
      ),
    );
  }
}

// 向左滑动删除：滑过卡片宽度的 40% 松手就删，不弹确认；失败时任务回到原来的位置并提示原因。
// 卡片在松手那一刻就要从列表里消失（Dismissible 的要求），所以 deleteTask 先本地移除、再发请求
class _SwipeToDelete extends ConsumerStatefulWidget {
  final Task task;
  final Widget child;
  const _SwipeToDelete({required this.task, required this.child});

  @override
  ConsumerState<_SwipeToDelete> createState() => _SwipeToDeleteState();
}

class _SwipeToDeleteState extends ConsumerState<_SwipeToDelete> {
  // 删除失败要把卡片放回去。失败可能快到和松手发生在同一帧里：那时旧的 Dismissible 还留在树里（已经缩成高度 0），
  // key 不变它就会被原样复用，卡片永远看不见；换一个 key 才能把它换掉
  int _epoch = 0;

  Future<void> _delete() async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref.read(calendarProvider.notifier).deleteTask(widget.task.id);
    } catch (e) {
      if (mounted) setState(() => _epoch++);
      messenger.showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Dismissible(
      key: ValueKey('task-dismiss-${widget.task.id}-$_epoch'),
      direction: DismissDirection.endToStart,
      dismissThresholds: const {DismissDirection.endToStart: 0.4},
      background: Container(
        decoration: BoxDecoration(color: c.danger, borderRadius: AppRadius.md),
        alignment: Alignment.centerRight,
        padding: const EdgeInsets.only(right: 20),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.delete_outline_rounded, color: c.onPrimary),
            const SizedBox(width: 6),
            Text(context.l10n.taskDeleteAction, style: AppText.bodyStrong.copyWith(color: c.onPrimary)),
          ],
        ),
      ),
      onDismissed: (_) => _delete(),
      child: widget.child,
    );
  }
}

class _TaskCard extends StatelessWidget {
  final Task task;
  const _TaskCard({required this.task});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final isDone = task.isCompleted;
    final isCancelled = task.isCancelled;
    final l = context.l10n;

    return Card(
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => context.push('/task/${task.id}'),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              Container(
                width: 4,
                height: 52,
                decoration: BoxDecoration(
                  color: isDone
                      ? c.success
                      : isCancelled
                          ? c.disabled
                          : c.primary,
                  borderRadius: AppRadius.full,
                ),
              ),
              const SizedBox(width: 4),
              _CompletionCircle(task: task),
              const SizedBox(width: 4),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      task.title,
                      style: AppText.bodyStrong.copyWith(
                        color: isDone || isCancelled ? c.textWeak : c.textPrimary,
                        decoration: isDone ? TextDecoration.lineThrough : null,
                        decorationColor: c.textWeak,
                      ),
                    ),
                    if (task.startTime != null) ...[
                      const SizedBox(height: 5),
                      Row(
                        children: [
                          Icon(Icons.access_time_rounded, size: 12, color: c.textWeak),
                          const SizedBox(width: 4),
                          Text(
                            clockRangeText(task.startTime!, task.endTime),
                            style: AppText.caption.copyWith(color: c.textWeak),
                          ),
                          if (task.estimatedDurationMin != null) ...[
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                              decoration: BoxDecoration(
                                color: c.primarySoft,
                                borderRadius: AppRadius.sm,
                              ),
                              child: Text(
                                l.calendarAbout(task.estimatedDurationMin!),
                                style: AppText.micro.copyWith(color: c.primary),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: c.disabled, size: 20),
            ],
          ),
        ),
      ),
    );
  }
}

// 卡片左侧的勾选圈：圈本身 26px，可点击范围 44px，边框颜色表示未确认/进行中/未开始
class _CompletionCircle extends ConsumerWidget {
  final Task task;
  const _CompletionCircle({required this.task});

  Future<void> _toggle(BuildContext context, WidgetRef ref) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref.read(calendarProvider.notifier).setTaskCompleted(task.id, !task.isCompleted);
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final l = context.l10n;

    if (task.isCancelled) {
      return SizedBox(
        key: ValueKey('task-cancelled-${task.id}'),
        width: 44,
        height: 44,
        child: Icon(Icons.block_rounded, size: 22, color: c.disabled),
      );
    }

    final done = task.isCompleted;
    final kind = task.statusKind;
    final ring = kind == TaskStatusKind.unconfirmed
        ? c.warning
        : kind == TaskStatusKind.notStarted
            ? c.textWeak
            : c.primary;

    return Semantics(
      button: true,
      checked: done,
      label: done ? l.calendarCheckDone(task.title) : l.calendarCheckUndo(task.title),
      child: GestureDetector(
        key: ValueKey('task-check-${task.id}'),
        behavior: HitTestBehavior.opaque,
        onTap: () => _toggle(context, ref),
        child: SizedBox(
          width: 44,
          height: 44,
          child: Center(
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 150),
              width: 26,
              height: 26,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: done ? c.success : Colors.transparent,
                border: Border.all(color: done ? c.success : ring, width: 2),
              ),
              child: done ? Icon(Icons.check_rounded, size: 16, color: c.onPrimary) : null,
            ),
          ),
        ),
      ),
    );
  }
}
