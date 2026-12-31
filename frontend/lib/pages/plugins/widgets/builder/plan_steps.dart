import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../theme/app_theme.dart';
import 'basics_fields.dart';
import 'builder_controller.dart';
import 'builder_flow.dart';
import 'builder_input.dart';
import 'builder_parts.dart';
import 'plan_stages.dart';

// 按周练习

/// 第 2 步：写一句想练什么让 AI 起草，或者自己写。起草到一半走开，控制器会断开请求
class PlanWishStep extends StatelessWidget {
  const PlanWishStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final c = controller;
    final l = context.l10n;
    final max = c.info.limits['planWish'];
    final planned = c.draft.plan != null;
    return StepColumn(
      title: l.pluginBuilderPlanTitle,
      children: [
        ExampleChips(c),
        BuilderInput(
          inputKey: 'input-wish',
          value: c.wish,
          note: l.pluginBuilderPlanHint,
          minLines: 3,
          maxLines: 10,
          // 太长只是不能起草，不挡着自己写，所以这一步的检查里没有
          issue: max != null && c.wish.trim().length > max ? StepIssue('wish', BuilderProblem.tooLong, max: max) : null,
          onChanged: (v) => c.wish = v,
        ),
        if (c.draftError != null) Text(c.draftError!, style: AppText.caption.copyWith(color: context.colors.danger)),
        OutlinedButton(
          // "重新起草"那句英文多半要折成两行，上下留点空
          style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8)),
          onPressed: c.canDraft ? c.draftPlan : null,
          child: Text(
            c.drafting ? l.pluginBuilderPlanDrafting : planned ? l.pluginBuilderPlanRedraft : l.pluginBuilderPlanDraft,
            textAlign: TextAlign.center,
          ),
        ),
        // 已经有一份时没有这个：点了会悄悄换掉写好的，要改就去下一步
        if (!planned)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: c.drafting ? null : c.writeOwnPlan,
              child: Text(l.pluginBuilderPlanOwn, style: AppText.captionStrong),
            ),
          ),
      ],
    );
  }
}

/// 第 3 步：名字，一段一段的计划，想开始时怎么说；编辑时从这一步开始
class PlanStagesStep extends StatelessWidget {
  const PlanStagesStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) => StepColumn(
        children: [
          if (controller.hadPlan) StepNote(context.l10n.pluginBuilderPlanEditNote(controller.draft.name.trim())),
          BasicsFields(controller),
          TapGuard(builder: (act) => PlanFields(controller, act: act)),
        ],
      );
}
