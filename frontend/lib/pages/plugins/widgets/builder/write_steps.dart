import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import 'basics_fields.dart';
import 'builder_controller.dart';
import 'builder_input.dart';
import 'builder_parts.dart';
import 'try_panel.dart';

// 帮我写东西

/// 第 2 步：点一个现成的例子，改名字和要求
class WriteSetupStep extends StatelessWidget {
  const WriteSetupStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final request = controller.draft.abilities.first.prompt;
    return StepColumn(
      children: [
        ExampleChips(controller),
        BasicsFields(controller),
        BuilderInput(
          label: l.pluginBuilderRequestLabel,
          value: request,
          hint: l.pluginBuilderRequestHint,
          note: l.pluginBuilderRequestNote(request.trim().length, controller.info.limits['prompt'] ?? 0),
          minLines: 3,
          maxLines: 10,
          issue: controller.issueAt('abilities.0.prompt'),
          onChanged: (v) => controller.edit((d) => d.abilities.first.prompt = v),
        ),
      ],
    );
  }
}

/// 第 3 步：怎么跟秘书说，试写一次
class WriteTalkStep extends StatelessWidget {
  const WriteTalkStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) => StepColumn(
        title: context.l10n.pluginBuilderTalkTitle,
        children: [TalkInput(controller, 0, inputKey: 'input-talk'), TryPanel(controller, daily: false)],
      );
}
