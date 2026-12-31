import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/app_language.dart';
import '../../l10n/date_text.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/chat_context.dart';
import '../../providers/app_return_provider.dart';
import '../../providers/calendar_provider.dart';
import '../../providers/chat_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../models/task.dart';
import '../../theme/app_theme.dart';
import '../chat/widgets/inline_chat.dart';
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

  // 只有日级任务能在这里直接删：年、月、周目标会连带删下级，只能对助手说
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
        // 层级标签
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: c.primarySoft,
            borderRadius: AppRadius.sm,
          ),
          child: Text(
            l.taskLevelTask(task.levelLabel(l)),
            style: AppText.caption.copyWith(color: c.primary),
          ),
        ),
        const SizedBox(height: 16),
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
      ],
    );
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
                Text(
                  done ? l.taskStatusDone : l.taskDetailMarkAsDone,
                  style: AppText.bodyStrong.copyWith(color: done ? c.success : c.textPrimary),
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
    final all = [...ancestors, current]; // 服务端给的就是年、月、周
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
