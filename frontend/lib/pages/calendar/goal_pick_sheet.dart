import 'package:flutter/material.dart';
import '../../l10n/app_localizations.dart';
import '../../l10n/l10n_ext.dart';
import '../../theme/app_theme.dart';
import '../review/goal_marks.dart';

/// 一条任务最多算在几个目标里
const _maxGoals = 10;

/// 标过结果的目标后面写达成了、没做到；从它拆出来的写明
String goalMetaText(AppLocalizations l, Map<String, dynamic> goal, {required bool split}) => [
      goalKindText(l, goal['level'] as int),
      if (goal['outcome'] == 'achieved') l.reviewGoalAchieved,
      if (goal['outcome'] == 'missed') l.reviewGoalMissed,
      if (split) l.taskGoalFromIt,
    ].join(' · ');

/// 勾几个目标的底部单子：整行可点，目标多时自己滚，取消、保存固定在底部
class GoalPickSheet extends StatefulWidget {
  const GoalPickSheet({super.key, required this.goals, required this.options, required this.save});

  /// 打开单子时算着的目标和可选项
  final List<Map<String, dynamic>> goals, options;

  /// 发出去并重取详情；没存上给出原因
  final Future<String?> Function(List<String> add, List<String> remove) save;

  @override
  State<GoalPickSheet> createState() => _GoalPickSheetState();
}

class _GoalPickSheetState extends State<GoalPickSheet> {
  late final _current = {for (final goal in widget.goals) goal['id'] as String: goal};
  late final _checked = {..._current.keys};
  bool _saving = false;
  String? _error;

  Future<void> _save(List<String> add, List<String> remove) async {
    if (_saving) return; // 同一帧里连点两下，按钮还没来得及变灰
    if (add.isEmpty && remove.isEmpty) return Navigator.pop(context);
    setState(() {
      _saving = true;
      _error = null;
    });
    final reason = await widget.save(add, remove);
    if (!mounted) return;
    // 存的途中单子被关掉、还在收起：不能再 pop，会把下面的页面关掉
    if (reason == null && ModalRoute.of(context)!.isCurrent) return Navigator.pop(context);
    setState(() {
      _saving = false;
      _error = reason;
    });
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final weak = AppText.caption.copyWith(color: c.textWeak);
    final ids = [for (final goal in widget.options) goal['id'] as String];
    // 只发变化的：单子开着时别处加的、去掉的不会被盖掉
    final add = [for (final id in ids) if (_checked.contains(id) && !_current.containsKey(id)) id];
    final remove = [for (final id in ids) if (!_checked.contains(id) && _current.containsKey(id)) id];
    final over = _checked.length > _maxGoals && add.isNotEmpty; // 只减不加的总能存
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(l.taskGoalPick, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
              const SizedBox(height: 4),
              Text(l.taskGoalOnlyCovering, style: weak),
            ],
          ),
        ),
        const Divider(height: 1),
        Flexible(
          child: ListView(
            shrinkWrap: true,
            padding: EdgeInsets.zero,
            children: [
              for (final goal in widget.options) _row(goal),
            ],
          ),
        ),
        const Divider(height: 1),
        Padding(
          padding: EdgeInsets.fromLTRB(16, 8, 16, 12 + MediaQuery.paddingOf(context).bottom),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (over || _error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(over ? l.taskGoalTooMany(_checked.length) : _error!, style: AppText.caption.copyWith(color: c.danger)),
                  ),
                ),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(minimumSize: const Size(0, 48)),
                      onPressed: _saving ? null : () => Navigator.pop(context),
                      child: Text(l.commonCancel),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FilledButton(
                      style: FilledButton.styleFrom(minimumSize: const Size(0, 48)),
                      onPressed: _saving || over ? null : () => _save(add, remove),
                      child: Text(l.commonSave),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _row(Map<String, dynamic> goal) {
    final l = context.l10n;
    final weak = AppText.caption.copyWith(color: context.colors.textWeak);
    final id = goal['id'] as String;
    // 照计划排的练习的原目标：勾着且不能去掉
    final locked = _current[id]?['locked'] == true;
    return CheckboxListTile(
      controlAffinity: ListTileControlAffinity.leading,
      value: _checked.contains(id),
      onChanged: locked || _saving ? null : (on) => setState(() => on! ? _checked.add(id) : _checked.remove(id)),
      title: Text(goal['title'] as String),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(goalMetaText(l, goal, split: _current[id]?['from'] == 'split'), style: weak),
          if (locked) Text(l.taskGoalLockedWhy, style: weak),
        ],
      ),
    );
  }
}
