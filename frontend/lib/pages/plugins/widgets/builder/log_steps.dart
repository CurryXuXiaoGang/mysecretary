import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin_page.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_chat_card_view.dart';
import 'basics_fields.dart';
import 'builder_controller.dart';
import 'builder_parts.dart';
import 'record_fields.dart';

// 记东西，回头看

/// 第 2 步：点一个现成的例子，改名字和每次记什么
class LogSetupStep extends StatelessWidget {
  const LogSetupStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) => StepColumn(
        children: [ExampleChips(controller), BasicsFields(controller), RecordFields(controller)],
      );
}

/// 第 3 步：记的时候、问的时候怎么说
class LogTalkStep extends StatelessWidget {
  const LogTalkStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return StepColumn(
      title: l.pluginBuilderTalkTitle,
      children: [
        TalkInput(controller, 0, label: l.pluginBuilderSaySave),
        TalkInput(controller, 1, label: l.pluginBuilderSayAsk),
        TalkNote(controller, l.pluginBuilderTalkHint),
      ],
    );
  }
}

/// 第 4 步：每天要不要看一眼，打开时画出那张卡片的样子
class LogDailyStep extends StatelessWidget {
  const LogDailyStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final colors = context.colors;
    final draft = controller.draft;
    final on = draft.daily == RecipeDailySource.recordsSummary;
    final sample = controller.scenes?.whereType<DailyScene>().firstOrNull;
    return StepColumn(
      title: l.pluginBuilderGlanceTitle,
      children: [
        BuilderCard(
          padding: const EdgeInsets.fromLTRB(12, 4, 8, 4),
          child: Row(
            spacing: 8,
            children: [
              Expanded(child: Text(l.pluginBuilderGlance, style: AppText.body.copyWith(color: colors.textPrimary))),
              Switch(
                value: on,
                onChanged: (v) => controller
                    .edit((d) => d.daily = v ? RecipeDailySource.recordsSummary : RecipeDailySource.none),
              ),
            ],
          ),
        ),
        if (on && sample != null)
          PluginChatCardView(record: PluginCardRecord(pluginId: '', pluginName: draft.name, card: sample.card)),
      ],
    );
  }
}
