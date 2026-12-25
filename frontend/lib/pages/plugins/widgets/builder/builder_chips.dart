import 'package:flutter/material.dart';
import '../../../../theme/app_theme.dart';

/// 一排选择标签，选一个；选中的用主色
class BuilderChips<T> extends StatelessWidget {
  const BuilderChips({super.key, required this.options, required this.selected, required this.onSelected});

  final List<(T, String)> options;
  final T selected;
  final ValueChanged<T> onSelected;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Wrap(
      spacing: 8,
      children: [
        for (final (value, label) in options)
          ChoiceChip(
            label: Text(label),
            selected: value == selected,
            showCheckmark: false,
            labelStyle: AppText.caption.copyWith(color: value == selected ? c.primary : c.textPrimary),
            selectedColor: c.primarySoft,
            side: BorderSide(color: value == selected ? c.primary : c.border),
            onSelected: (_) => onSelected(value),
          ),
      ],
    );
  }
}
