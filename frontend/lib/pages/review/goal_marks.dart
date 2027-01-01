import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/monthly_review.dart';
import '../../providers/calendar_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../theme/app_theme.dart';

/// 目标的层级：季是后加的，编号 5
const goalLevels = {1, 5, 2, 3};

String goalKindText(AppLocalizations l, int level) => switch (level) {
      1 => l.reviewGoalYear,
      5 => l.reviewGoalQuarter,
      2 => l.reviewGoalMonth,
      _ => l.reviewGoalWeek,
    };

/// 进行中（过了到期日写还没确认）、达成了、没做到，三个选一个；没做到时能写原因。复盘页和目标详情共用。
/// 不先改界面：记上了重取，没记上写原因、还是原来的样子
class GoalMarks extends ConsumerStatefulWidget {
  const GoalMarks({
    super.key,
    required this.goalId,
    required this.outcome,
    required this.due,
    required this.note,
    required this.practices,
    required this.onSaved,
    this.onMarked,
  });

  final String goalId;
  final GoalOutcome outcome;

  /// 哪天到期：标过结果的目标，靠它决定第一项写进行中还是还没确认
  final DateTime due;
  final String? note;

  /// 记成没做到会一起删掉几次练习
  final int practices;

  /// 存完重取，没存上也取：请求可能已经在服务端生效
  final Future<void> Function() onSaved;

  /// 记上了，重取之前先告诉外面记成了什么
  final void Function(int status, String? note)? onMarked;

  @override
  ConsumerState<GoalMarks> createState() => _GoalMarksState();
}

class _GoalMarksState extends ConsumerState<GoalMarks> {
  bool _busy = false;
  String? _error;

  Future<void> _save(int status, {String? note}) async {
    if (_busy) return; // 同一帧里连点两下，按钮还没来得及变灰
    // 存的途中可能翻页、离开了这一页，要用的先拿着
    final onSaved = widget.onSaved, onMarked = widget.onMarked;
    final calendar = status == 4 && widget.practices > 0 ? ref.read(calendarProvider.notifier) : null;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ApiService().setGoalOutcome(widget.goalId, status, note: note);
      onMarked?.call(status, note);
    } catch (e) {
      _error = failureReasonOf(e);
    }
    // 练习删掉了，系统日历和提醒跟着清
    if (calendar != null) {
      unawaited(calendar.syncTodayIfNeeded(ask: false));
      unawaited(calendar.refreshSelectedDay());
    }
    await onSaved();
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _miss() async {
    // 照计划排的目标记成没做到会连带删练习，先说清楚
    if (widget.practices > 0) {
      final l = context.l10n;
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          content: Text(l.reviewGoalDropConfirm(widget.practices)),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: Text(l.commonCancel)),
            TextButton(onPressed: () => Navigator.pop(context, true), child: Text(l.commonConfirm)),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
    }
    return _save(4);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final achieved = widget.outcome == GoalOutcome.achieved;
    final missed = widget.outcome == GoalOutcome.missed;
    // 没标结果的照服务端说的写；标过的按到期日和今天比
    final today = DateUtils.dateOnly(DateTime.now());
    final overdue = widget.outcome == GoalOutcome.unconfirmed || ((achieved || missed) && widget.due.isBefore(today));
    // 点已经选中的不做任何事
    Widget button(String label, bool on, VoidCallback run) => MergeSemantics(
          child: Semantics(
            selected: on,
            inMutuallyExclusiveGroup: true,
            child: OutlinedButton(
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(88, 44),
                backgroundColor: on ? c.primarySoft : null,
                foregroundColor: on ? c.primary : c.textPrimary,
                disabledForegroundColor: c.textWeak,
                side: BorderSide(color: on ? c.primary : c.border),
                shape: const RoundedRectangleBorder(borderRadius: AppRadius.md),
              ),
              onPressed: _busy ? null : (on ? () {} : run),
              child: Text(label),
            ),
          ),
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            button(overdue ? l.reviewGoalUnconfirmed : l.reviewGoalOngoing, !achieved && !missed, () => _save(1)),
            button(l.reviewGoalAchieved, achieved, () => _save(2)),
            button(l.reviewGoalMissed, missed, _miss),
          ],
        ),
        if (missed) ...[
          const SizedBox(height: 12), // 原因框的小标题骑在边框上，离按钮远一点
          // 服务端的原因变了就换一份新的输入框
          _NoteForm(key: ValueKey(widget.note), initial: widget.note ?? '', onSave: _busy ? null : (note) => _save(4, note: note)),
        ],
        if (_error case final error?) ...[
          const SizedBox(height: 8),
          Text(error, style: AppText.caption.copyWith(color: c.danger)),
        ],
      ],
    );
  }
}

class _NoteForm extends StatefulWidget {
  const _NoteForm({super.key, required this.initial, required this.onSave});

  final String initial;
  final void Function(String note)? onSave;

  @override
  State<_NoteForm> createState() => _NoteFormState();
}

class _NoteFormState extends State<_NoteForm> {
  late final _note = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  void _submit() => widget.onSave?.call(_note.text.trim());

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return Row(
      children: [
        Expanded(
          child: TextField(
            controller: _note,
            maxLength: 200,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => _submit(),
            // 键盘弹起时连同下面留的边一起滚出来
            scrollPadding: const EdgeInsets.all(32),
            decoration: InputDecoration(labelText: l.reviewGoalNote, counterText: ''),
          ),
        ),
        const SizedBox(width: 8),
        TextButton(onPressed: widget.onSave == null ? null : _submit, child: Text(l.commonSave)),
      ],
    );
  }
}
