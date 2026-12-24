import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import 'basics_fields.dart';
import 'builder_chips.dart';
import 'builder_controller.dart';
import 'builder_input.dart';
import 'builder_parts.dart';
import 'option_card.dart';
import 'try_panel.dart';

// 每天给我一条

/// 自己写好的内容：一行一条，空行不算
List<String> splitLines(String raw) =>
    raw.split('\n').map((s) => s.trim()).where((s) => s.isNotEmpty).toList();

/// 第 2 步：名字，每天的内容从哪来
class DailySetupStep extends StatelessWidget {
  const DailySetupStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final byAi = controller.draft.daily == RecipeDailySource.model;
    // 自己写好的，点开插件能看到全部；AI 现写的没有可列的
    void choose(RecipeDailySource source) => controller.edit((d) => d
      ..daily = source
      ..page = source == RecipeDailySource.pool ? RecipePageShow.pool : RecipePageShow.none);
    return StepColumn(
      children: [
        BasicsFields(controller),
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 8,
          children: [
            Text(
              l.pluginBuilderSourceTitle,
              style: AppText.captionStrong.copyWith(color: context.colors.textSecondary),
            ),
            OptionCard(
              title: l.pluginBuilderSourceOwn,
              description: l.pluginBuilderSourceOwnHint,
              selected: !byAi,
              onTap: () => choose(RecipeDailySource.pool),
            ),
            OptionCard(
              title: l.pluginBuilderSourceAi,
              description: l.pluginBuilderSourceAiHint,
              selected: byAi,
              onTap: () => choose(RecipeDailySource.model),
            ),
          ],
        ),
      ],
    );
  }
}

/// 第 3 步：按上一步选的，写内容和怎么出，或者写给 AI 的要求
class DailyContentStep extends StatelessWidget {
  const DailyContentStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    if (controller.draft.daily == RecipeDailySource.model) {
      return StepColumn(
        title: l.pluginBuilderRequestTitle,
        children: [DailyRequestInput(controller), TryPanel(controller, daily: true)],
      );
    }
    return StepColumn(
      title: l.pluginBuilderLinesTitle,
      children: [
        LinesInput(controller),
        Text(l.pluginBuilderOrderTitle, style: AppText.captionStrong.copyWith(color: context.colors.textSecondary)),
        OrderChips(controller),
      ],
    );
  }
}

class LinesInput extends StatelessWidget {
  const LinesInput(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final lines = controller.draft.pool;
    final issue = controller.issues.where((i) => i.path.startsWith('daily.pool')).firstOrNull;
    return BuilderInput(
      inputKey: 'input-lines',
      value: lines.join('\n'),
      same: (text, value) => listEquals(splitLines(text), splitLines(value)),
      minLines: 4,
      maxLines: 12,
      note: lines.isEmpty ? l.pluginBuilderLinesHint : l.pluginBuilderLinesCount(lines.length),
      issue: issue,
      onChanged: (v) => controller.edit((d) => d.pool = splitLines(v)),
    );
  }
}

class OrderChips extends StatelessWidget {
  const OrderChips(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) => BuilderChips(
        options: [
          ('sequential', context.l10n.pluginBuilderPoolOrderSequential),
          ('random', context.l10n.pluginBuilderOrderShuffled),
        ],
        selected: controller.draft.poolOrder,
        onSelected: (v) => controller.edit((d) => d.poolOrder = v),
      );
}

/// 每天现写的：写给 AI 的要求
class DailyRequestInput extends StatelessWidget {
  const DailyRequestInput(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final request = controller.draft.dailyPrompt;
    return BuilderInput(
      inputKey: 'input-request',
      value: request,
      hint: l.pluginBuilderRequestHint,
      note: l.pluginBuilderRequestDailyNote(request.trim().length, controller.info.limits['prompt'] ?? 0),
      minLines: 3,
      maxLines: 8,
      issue: controller.issueAt('daily.prompt'),
      onChanged: (v) => controller.edit((d) => d.dailyPrompt = v),
    );
  }
}
