import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/app_language.dart';
import '../../l10n/date_text.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/chat_context.dart';
import '../../models/monthly_review.dart';
import '../../providers/app_return_provider.dart';
import '../../providers/calendar_provider.dart';
import '../../providers/chat_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../models/task.dart';
import '../../theme/app_theme.dart';
import '../chat/widgets/inline_chat.dart';
import '../review/goal_marks.dart';
import '../../widgets/copy_actions.dart';
import '../../widgets/notes_text.dart';

class TaskDetailPage extends ConsumerStatefulWidget {
  final String taskId;
  const TaskDetailPage({super.key, required this.taskId});

  @override
  ConsumerState<TaskDetailPage> createState() => _TaskDetailPageState();
}

class _TaskDetailPageState extends ConsumerState<TaskDetailPage> {
  Map<String, dynamic>? _detail;
  String? _loadError;
  bool _loading = true;
  bool _busy = false;
  int _asked = 0; // 第几次去取
  int _got = 0; // 用上的是第几次的
  int _toggledAt = 0; // 最近一次勾选，在第几次去取以后办完
  bool _missed = false; // 勾选还没办完时取回来过一份，没用上
  bool _deleting = false;
  bool _picking = false; // 正在存归属
  String? _goalError;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final turn = ++_asked;
    try {
      _use(await ApiService().getTaskDetail(widget.taskId), turn);
    } catch (e) {
      if (!mounted || turn < _got) return; // 后取的已经用上了
      setState(() {
        _loadError = errorMessageOf(e, fallback: currentL10n().taskDetailLoadFailed);
        _loading = false;
      });
    }
  }

  // 聊天回复结束、从后台切回来以后静默重取：成功就替换（包括从「任务不存在」恢复），失败就保留现在显示的内容，不切到加载中，也不显示整页错误
  Future<void> _refresh() async {
    final turn = ++_asked;
    try {
      _use(await ApiService().getTaskDetail(widget.taskId), turn);
    } catch (e) {
      debugPrint('刷新任务详情失败: $e');
    }
  }

  void _use(Map<String, dynamic> detail, int turn) {
    if (!mounted || turn < _got) return;
    // 正在勾选，或者去取以后才办完的，这份里可能还没算上：不要，办完再取一次
    if (_busy) {
      _missed = true;
      return;
    }
    if (turn < _toggledAt) {
      _refresh(); // ignore: discarded_futures
      return;
    }
    _got = turn;
    setState(() {
      // 任务已被删除时服务端返回 200 加 { error }，不是任务数据
      _detail = detail.containsKey('error') ? null : detail;
      _loadError = null;
      _loading = false;
    });
  }

  void _retry() {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    _load();
  }

  Future<void> _toggleCompletion(Task task) async {
    if (_busy) return;
    final target = !task.isCompleted;
    final previous = _detail!['status'];
    setState(() {
      _busy = true;
      _detail!['status'] = target ? 2 : 1;
    });
    try {
      await ref.read(calendarProvider.notifier).setTaskCompleted(widget.taskId, target);
    } catch (e) {
      if (mounted) {
        setState(() => _detail!['status'] = previous);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      }
    } finally {
      if (mounted) {
        setState(() => _busy = false);
        _toggledAt = ++_asked;
        if (_missed) _refresh(); // ignore: discarded_futures
        _missed = false;
      }
    }
  }

  // 页面上记完结果、选完目标：以前去取的晚到了也不能用
  Future<void> _reload() {
    _toggledAt = ++_asked;
    return _refresh();
  }

  Future<void> _pickGoal(List<Map<String, dynamic>> options, String? current) async {
    final l = context.l10n;
    final picked = await showModalBottomSheet<({String? id})>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (context) => SingleChildScrollView(
        padding: EdgeInsets.only(top: 8, bottom: MediaQuery.paddingOf(context).bottom + 8),
        child: RadioGroup<String>(
          groupValue: current ?? '',
          // 点已经选中的那个给的是 null：只关掉，不改
          onChanged: (id) => Navigator.pop(context, id == null ? null : (id: id == '' ? null : id)),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              RadioListTile(value: '', toggleable: true, title: Text(l.taskGoalNone)),
              for (final goal in options)
                RadioListTile(
                  value: goal['id'] as String,
                  toggleable: true,
                  title: Text([goal['title'] as String, goalKindText(l, goal['level'] as int), if (_outcomeText(goal) case final outcome?) outcome].join(' · ')),
                ),
            ],
          ),
        ),
      ),
    );
    if (picked == null || picked.id == current || !mounted || _picking) return;
    setState(() {
      _picking = true;
      _goalError = null;
    });
    try {
      await ApiService().setTaskGoal(widget.taskId, picked.id);
    } catch (e) {
      _goalError = failureReasonOf(e);
    }
    await _reload(); // 没成功也重取：请求可能已经在服务端生效
    if (mounted) setState(() => _picking = false);
  }

  // 只有日级任务能在这里直接删：目标会连带删下级，只能对助手说
  bool get _canDelete => _detail != null && _detail!['level'] == 4;

  // 点一下就删，不弹确认；成功回到上一页（日历页列表里已经没有它），失败留在这里提示原因
  Future<void> _delete() async {
    if (_deleting) return;
    setState(() => _deleting = true);
    final navigator = Navigator.of(context);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref.read(calendarProvider.notifier).deleteTask(widget.taskId);
      if (mounted) navigator.pop();
    } catch (e) {
      if (mounted) setState(() => _deleting = false);
      messenger.showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    ref.listen<int>(chatProvider.select((s) => s.completedReplies), (prev, next) {
      if (next != prev) _refresh();
    });
    ref.listen<int>(appReturnsProvider, (_, __) => _refresh());
    return Scaffold(
      appBar: AppBar(
        title: Text(l.taskDetailTitle),
        actions: [
          if (_canDelete)
            IconButton(
              key: const Key('task-delete'),
              icon: Icon(Icons.delete_outline_rounded, color: context.colors.danger),
              tooltip: l.taskDeleteTooltip,
              onPressed: _deleting ? null : _delete,
            ),
        ],
      ),
      body: LayoutBuilder(
        builder: (context, constraints) => Column(
          children: [
            Expanded(child: _buildContent()),
            // 这个页面没有底部导航栏，输入条要避开手机底部的手势条
            SafeArea(
              top: false,
              left: false,
              right: false,
              child: InlineChat(
                hintText: l.inlineChatHintTask,
                entry: 'task_inline',
                maxPanelHeight: constraints.maxHeight * 0.5,
                availableHeight: constraints.maxHeight - MediaQuery.paddingOf(context).bottom,
                contextBuilder: () => ChatContext.task(widget.taskId),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildContent() {
    final l = context.l10n;
    return _loading
        ? const Center(child: CircularProgressIndicator())
        : _loadError != null
            ? _buildLoadError()
            : _detail == null
                ? Center(child: Text(l.taskDetailNotFound))
                : SingleChildScrollView(
                    padding: const EdgeInsets.all(20),
                    child: _buildDetail(),
                  );
  }

  Widget _buildLoadError() {
    final c = context.colors;
    final l = context.l10n;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              _loadError!,
              textAlign: TextAlign.center,
              style: AppText.body.copyWith(color: c.textSecondary),
            ),
            const SizedBox(height: 16),
            TextButton(onPressed: _retry, child: Text(l.commonRetry)),
          ],
        ),
      ),
    );
  }

  Widget _buildDetail() {
    final c = context.colors;
    final l = context.l10n;
    final task = Task.fromJson(_detail!);
    final ancestors = (_detail!['ancestors'] as List<dynamic>? ?? [])
        .map((a) => Task.fromJson(a as Map<String, dynamic>))
        .where((a) => a.id != task.id)
        .toList();
    final isGoal = goalLevels.contains(task.level);
    final outcome = GoalOutcome.values.asNameMap()[_detail!['outcome']];
    final linked = _detail!['linked'] as Map<String, dynamic>?;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // 层级链路
        if (ancestors.isNotEmpty) ...[
          Text(l.taskDetailAncestorsLabel, style: AppText.caption.copyWith(color: c.textWeak)),
          const SizedBox(height: 8),
          _buildBreadcrumb(ancestors, task),
          const SizedBox(height: 20),
        ],
        // 标题
        Text(task.title, style: AppText.title.copyWith(color: c.textPrimary)),
        const SizedBox(height: 8),
        // 层级标签；目标写「月目标」，不拆任务的写明
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: c.primarySoft,
            borderRadius: AppRadius.sm,
          ),
          child: Text(
            isGoal
                ? [goalKindText(l, task.level), if (_detail!['split'] == false) l.reviewGoalNoSplit].join(' · ')
                : l.taskLevelTask(task.levelLabel(l)),
            style: AppText.caption.copyWith(color: c.primary),
          ),
        ),
        const SizedBox(height: 16),
        // 目标的结果；取消了的不记
        if (isGoal && outcome != null && !task.isCancelled) ...[
          GoalMarks(
            key: ValueKey('marks-${task.id}'),
            goalId: task.id,
            outcome: outcome,
            due: DateTime.parse(task.periodEnd),
            note: task.outcomeNote,
            practices: _detail!['practices'] as int? ?? 0,
            onSaved: _reload,
          ),
          const SizedBox(height: 16),
        ],
        // 勾选完成：只给未取消的日级任务
        if (task.level == 4 && !task.isCancelled) ...[
          _completionRow(task),
          const SizedBox(height: 16),
        ],
        // 时间信息
        if (task.startTime != null) ...[
          _infoRow(Icons.access_time, l.taskDetailTimeRange, clockRangeText(task.startTime!, task.endTime)),
        ],
        _infoRow(Icons.date_range, l.taskDetailPeriodLabel, task.periodStart == task.periodEnd
            ? task.periodStart
            : l.taskDetailPeriodRange(task.periodStart, task.periodEnd)),
        if (task.planStopped) ...[
          const SizedBox(height: 12),
          Text(
            l.taskDetailPlanStopped,
            style: AppText.body.copyWith(color: c.warning),
          ),
        ],
        if (task.estimatedDurationMin != null)
          _infoRow(Icons.timer_outlined, l.taskDetailEstimate, l.taskDetailEstimateValue(task.estimatedDurationMin!)),
        _infoRow(Icons.info_outline, l.taskDetailStatus, task.statusLabel(l)),
        if (task.level == 4) ..._goalRow(task),
        if (task.description != null && task.description!.isNotEmpty) ...[
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(child: Text(l.taskDetailNotes, style: AppText.caption.copyWith(color: c.textWeak))),
              IconButton(
                key: const Key('task-notes-copy'),
                icon: Icon(Icons.content_copy_outlined, size: 18, color: c.textSecondary),
                tooltip: l.commonCopy,
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
                onPressed: () => copyTextWithToast(context, task.description!, what: 'note'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          NotesText(task.description!),
        ],
        if (linked != null && linked['total'] != 0) ..._linked(linked),
      ],
    );
  }

  /// 标过结果的目标后面写达成了、没做到
  String? _outcomeText(Map<String, dynamic>? goal) => switch (goal?['outcome']) {
        'achieved' => context.l10n.reviewGoalAchieved,
        'missed' => context.l10n.reviewGoalMissed,
        _ => null,
      };

  /// 日级任务归在哪个目标下。从目标拆出来的固定属于它，只写名字；别的可以选、可以清掉。选不了的写明为什么
  List<Widget> _goalRow(Task task) {
    final c = context.colors;
    final l = context.l10n;
    final goal = _detail!['goal'] as Map<String, dynamic>?;
    final fixed = goal?['from'] == 'split';
    // 旧服务端没有这一项
    if (!_detail!.containsKey('goal')) return const [];
    final options = (_detail!['goalOptions'] as List<dynamic>? ?? const []).cast<Map<String, dynamic>>();
    final under = !fixed && task.parentId != null;
    final locked = fixed || under || options.isEmpty;
    final hint = fixed
        ? l.taskGoalFromSplit(goal!['title'] as String)
        : under
            ? l.taskGoalUnderTask
            : options.isEmpty
                ? l.taskGoalNoneCovering
                : l.taskGoalOnlyCovering;
    return [
      const SizedBox(height: 8),
      Material(
        key: const Key('task-goal'),
        color: c.subtle,
        borderRadius: AppRadius.md,
        child: InkWell(
          borderRadius: AppRadius.md,
          onTap: locked || _picking ? null : () => _pickGoal(options, goal?['id'] as String?),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Row(
                children: [
                  Text(l.taskGoal, style: AppText.body.copyWith(color: c.textWeak)),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(goal == null ? l.taskGoalNone : [goal['title'] as String, if (_outcomeText(goal) case final outcome?) outcome].join(' · '),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.end, style: AppText.body.copyWith(color: c.textPrimary)),
                  ),
                  if (!locked) Icon(Icons.chevron_right, size: 20, color: c.textWeak),
                ],
              ),
            ),
          ),
        ),
      ),
      const SizedBox(height: 6),
      Text(hint, style: AppText.caption.copyWith(color: c.textWeak)),
      if (_goalError case final error?) ...[
        const SizedBox(height: 8),
        Text(error, style: AppText.caption.copyWith(color: c.danger)),
      ],
    ];
  }

  /// 从它拆出来的和归到它的事。服务端最多给 20 条，件数是全部的
  List<Widget> _linked(Map<String, dynamic> linked) {
    final c = context.colors;
    final l = context.l10n;
    final locale = Localizations.localeOf(context).languageCode;
    final tasks = (linked['tasks'] as List<dynamic>).cast<Map<String, dynamic>>();
    return [
      const SizedBox(height: 20),
      Text(l.taskGoalLinked(linked['total'] as int, linked['done'] as int), style: AppText.captionStrong.copyWith(color: c.textWeak)),
      const SizedBox(height: 8),
      Card(
        margin: EdgeInsets.zero,
        clipBehavior: Clip.antiAlias,
        child: Column(
          children: [
            for (final (i, item) in tasks.indexed) ...[
              if (i > 0) const Divider(height: 1, indent: 16, endIndent: 16),
              ListTile(
                title: Text(
                  item['title'] as String,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: AppText.body.copyWith(
                    color: item['status'] == 2 ? c.textWeak : c.textPrimary,
                    decoration: item['status'] == 2 ? TextDecoration.lineThrough : null,
                  ),
                ),
                // 划掉的线读屏读不出来，另写一句
                subtitle: Semantics(
                  label: item['status'] == 2 ? l.taskStatusDone : null,
                  child: Text(monthDayText(DateTime.parse(item['periodStart'] as String), locale), style: AppText.caption),
                ),
                trailing: Icon(Icons.chevron_right, color: c.textWeak, size: 20),
                onTap: () async {
                  await context.push('/task/${item['id']}');
                  if (mounted) await _reload();
                },
              ),
            ],
          ],
        ),
      ),
    ];
  }

  Widget _completionRow(Task task) {
    final c = context.colors;
    final l = context.l10n;
    final done = task.isCompleted;
    return Semantics(
      button: true,
      checked: done,
      child: Material(
        color: done ? c.successSoft : c.subtle,
        borderRadius: AppRadius.md,
        child: InkWell(
          key: const Key('task-completion-toggle'),
          borderRadius: AppRadius.md,
          onTap: () => _toggleCompletion(task),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
            child: Row(
              children: [
                Icon(
                  done ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
                  color: done ? c.success : c.textWeak,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    done ? l.taskStatusDone : l.taskDetailMarkAsDone,
                    style: AppText.bodyStrong.copyWith(color: done ? c.success : c.textPrimary),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildBreadcrumb(List<Task> ancestors, Task current) {
    final c = context.colors;
    final l = context.l10n;
    final all = [...ancestors, current]; // 服务端给的就是大的在前
    return Wrap(
      spacing: 4,
      runSpacing: 4,
      children: all.asMap().entries.map((e) {
        final isLast = e.key == all.length - 1;
        return Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: isLast ? c.primarySoft : c.subtle,
                borderRadius: AppRadius.sm,
              ),
              child: Text(
                '${e.value.levelLabel(l)}: ${e.value.title}',
                style: AppText.caption.copyWith(color: isLast ? c.primary : c.textSecondary),
              ),
            ),
            if (!isLast)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 2),
                child: Icon(Icons.chevron_right, size: 16, color: c.textWeak),
              ),
          ],
        );
      }).toList(),
    );
  }

  Widget _infoRow(IconData icon, String label, String value) {
    final c = context.colors;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          Icon(icon, size: 18, color: c.textSecondary),
          const SizedBox(width: 12),
          Text('$label：', style: AppText.body.copyWith(color: c.textWeak)),
          Expanded(child: Text(value, style: AppText.body.copyWith(color: c.textPrimary))),
        ],
      ),
    );
  }
}
