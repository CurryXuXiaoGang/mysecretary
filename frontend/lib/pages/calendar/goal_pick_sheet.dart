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

/// 单子里的保存：连点只发一次；存上了收起单子，没存上原因写在单子里
mixin _SheetSaving<T extends StatefulWidget> on State<T> {
  bool _saving = false;
  String? _error;

  Future<void> _save(List<String> add, List<String> remove, Future<String?> Function(List<String>, List<String>) save) async {
    if (_saving) return; // 同一帧里连点两下，按钮还没来得及变灰
    if (add.isEmpty && remove.isEmpty) return Navigator.pop(context);
    setState(() {
      _saving = true;
      _error = null;
    });
    final reason = await save(add, remove);
    if (!mounted) return;
    // 存的途中单子被关掉、还在收起：不能再 pop，会把下面的页面关掉
    if (reason == null && ModalRoute.of(context)!.isCurrent) return Navigator.pop(context);
    setState(() {
      _saving = false;
      _error = reason;
    });
  }

  /// 标题在上，说明和选项一起滚（大字号下说明很高），取消、保存固定在底部。[onSave] 空是存不了
  Widget _frame({required String title, required String hint, required List<Widget> rows, String? error, VoidCallback? onSave}) {
    final c = context.colors;
    final l = context.l10n;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
          child: Text(title, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
        ),
        const Divider(height: 1),
        Flexible(
          child: ListView(
            shrinkWrap: true,
            padding: EdgeInsets.zero,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
                child: Text(hint, style: AppText.caption.copyWith(color: c.textWeak)),
              ),
              ...rows,
            ],
          ),
        ),
        const Divider(height: 1),
        Padding(
          padding: EdgeInsets.fromLTRB(16, 8, 16, 12 + MediaQuery.paddingOf(context).bottom),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(error, style: AppText.caption.copyWith(color: c.danger)),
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
                      onPressed: _saving ? null : onSave,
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
}

class _GoalPickSheetState extends State<GoalPickSheet> with _SheetSaving {
  late final _current = {for (final goal in widget.goals) goal['id'] as String: goal};
  late final _checked = {..._current.keys};

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final ids = [for (final goal in widget.options) goal['id'] as String];
    // 只发变化的：单子开着时别处加的、去掉的不会被盖掉
    final add = [for (final id in ids) if (_checked.contains(id) && !_current.containsKey(id)) id];
    final remove = [for (final id in ids) if (!_checked.contains(id) && _current.containsKey(id)) id];
    final over = _checked.length > _maxGoals && add.isNotEmpty; // 只减不加的总能存
    return _frame(
      title: l.taskGoalPick,
      hint: l.taskGoalOnlyCovering,
      rows: [for (final goal in widget.options) _row(goal)],
      error: over ? l.taskGoalTooMany(_checked.length) : _error,
      onSave: over ? null : () => _save(add, remove, widget.save),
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

/// 目标算在哪个更大的目标里：单选的底部单子
class UpperGoalSheet extends StatefulWidget {
  const UpperGoalSheet({super.key, required this.upper, required this.options, required this.save});

  /// 打开单子时的上级和可选项
  final Map<String, dynamic>? upper;
  final List<Map<String, dynamic>> options;

  /// 发出去并重取详情；没存上给出原因
  final Future<String?> Function(List<String> add, List<String> remove) save;

  @override
  State<UpperGoalSheet> createState() => _UpperGoalSheetState();
}

class _UpperGoalSheetState extends State<UpperGoalSheet> with _SheetSaving {
  late final _oldId = widget.upper?['id'] as String?;
  late String _picked = _oldId ?? ''; // 空是不算在任何目标里

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final weak = AppText.caption.copyWith(color: context.colors.textWeak);
    final changed = _picked != (_oldId ?? '');
    // 换一个只要加新的，服务端会换掉原来的
    final add = [if (changed && _picked.isNotEmpty) _picked];
    final remove = [if (changed && _picked.isEmpty) _oldId!];
    return _frame(
      title: l.taskUpperPick,
      hint: l.taskUpperHint,
      rows: [
        RadioGroup<String>(
          groupValue: _picked,
          onChanged: (id) {
            if (!_saving) setState(() => _picked = id!);
          },
          child: Column(
            children: [
              RadioListTile<String>(value: '', title: Text(l.taskUpperClear)),
              for (final goal in widget.options)
                RadioListTile<String>(
                  value: goal['id'] as String,
                  title: Text(goal['title'] as String),
                  subtitle: Text(goalMetaText(l, goal, split: false), style: weak),
                ),
            ],
          ),
        ),
      ],
      error: _error,
      onSave: () => _save(add, remove, widget.save),
    );
  }
}
