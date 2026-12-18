import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../providers/calendar_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../models/task.dart';
import '../../theme/app_theme.dart';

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

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final detail = await ApiService().getTaskDetail(widget.taskId);
      if (!mounted) return;
      setState(() {
        // 任务已被删除时服务端返回 200 加 { error }，不是任务数据
        _detail = detail.containsKey('error') ? null : detail;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loadError = errorMessageOf(e, fallback: '加载失败，请稍后重试');
        _loading = false;
      });
    }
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
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('任务详情')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _loadError != null
              ? _buildLoadError()
              : _detail == null
                  ? const Center(child: Text('任务不存在'))
                  : SingleChildScrollView(
                      padding: const EdgeInsets.all(20),
                      child: _buildDetail(),
                    ),
    );
  }

  Widget _buildLoadError() {
    final c = context.colors;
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
            TextButton(onPressed: _retry, child: const Text('重试')),
          ],
        ),
      ),
    );
  }

  Widget _buildDetail() {
    final c = context.colors;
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
          Text('来源链路', style: AppText.caption.copyWith(color: c.textWeak)),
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
            '${task.levelName}级任务',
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
          _infoRow(Icons.access_time, '时间段', '${task.startTime} - ${task.endTime ?? ''}'),
        ],
        _infoRow(Icons.date_range, '覆盖日期', task.periodStart == task.periodEnd
            ? task.periodStart
            : '${task.periodStart} 至 ${task.periodEnd}'),
        if (task.estimatedDurationMin != null)
          _infoRow(Icons.timer_outlined, '预计耗时', '约 ${task.estimatedDurationMin} 分钟'),
        _infoRow(Icons.info_outline, '状态', task.displayStatus),
        if (task.description != null && task.description!.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text('备注', style: AppText.caption.copyWith(color: c.textWeak)),
          const SizedBox(height: 8),
          Text(task.description!),
        ],
        const SizedBox(height: 32),
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: c.subtle,
            borderRadius: AppRadius.md,
          ),
          child: Row(
            children: [
              Icon(Icons.info_outline, size: 16, color: c.textWeak),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '时间、标题等修改请通过聊天告知助手',
                  style: AppText.caption.copyWith(color: c.textWeak),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _completionRow(Task task) {
    final c = context.colors;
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
                  done ? '已完成' : '标记为已完成',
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
    final all = [...ancestors.reversed, current];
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
                '${e.value.levelName}: ${e.value.title}',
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
