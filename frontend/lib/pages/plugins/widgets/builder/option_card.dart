import 'package:flutter/material.dart';
import '../../../../theme/app_theme.dart';

/// 可以点的一张卡：名字加一行说明，选中时用主色边框
class OptionCard extends StatelessWidget {
  const OptionCard({super.key, required this.title, required this.description, required this.onTap, this.selected = false});

  final String title;
  final String description;
  final VoidCallback onTap;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Semantics(
      button: true,
      selected: selected,
      child: InkWell(
        onTap: onTap,
        borderRadius: AppRadius.md,
        child: Ink(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: selected ? c.primarySoft : c.card,
            border: Border.all(color: selected ? c.primary : c.border),
            borderRadius: AppRadius.md,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 2,
            children: [
              Text(title, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
              Text(description, style: AppText.caption.copyWith(color: c.textSecondary)),
            ],
          ),
        ),
      ),
    );
  }
}
