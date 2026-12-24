import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';

/// 步骤 0：从模板列表选一个起点（两列排开，仿 CSS grid-template-columns: 1fr 1fr）
class TemplateStep extends StatelessWidget {
  const TemplateStep({
    super.key,
    required this.templates,
    required this.selectedId,
    required this.onSelected,
  });

  final List<RecipeTemplateInfo> templates;
  final String? selectedId;
  final ValueChanged<RecipeTemplateInfo> onSelected;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.pluginBuilderTemplateTitle,
              style: AppText.title.copyWith(color: c.textPrimary)),
          const SizedBox(height: 16),
          // 两列 grid：每行两个等宽格
          for (int i = 0; i < templates.length; i += 2) ...[
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: _buildTile(context, templates[i], c)),
                const SizedBox(width: 8),
                Expanded(
                  child: i + 1 < templates.length
                      ? _buildTile(context, templates[i + 1], c)
                      : const SizedBox(),
                ),
              ],
            ),
            const SizedBox(height: 8),
          ],
        ],
      ),
    );
  }

  Widget _buildTile(BuildContext context, RecipeTemplateInfo tpl, AppColors c) {
    return GestureDetector(
      onTap: () => onSelected(tpl),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: tpl.id == selectedId ? c.primarySoft : c.card,
          border: Border.all(
            color: tpl.id == selectedId ? c.primary : c.border,
            width: tpl.id == selectedId ? 2 : 1,
          ),
          borderRadius: AppRadius.md,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(tpl.title,
                style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
            const SizedBox(height: 4),
            Text(tpl.description,
                style: AppText.caption.copyWith(color: c.textSecondary)),
          ],
        ),
      ),
    );
  }
}
