import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import 'basics_fields.dart';
import 'builder_controller.dart';
import 'builder_parts.dart';

/// 先存着，回头再安排：第 2 步，名字和两句话；都预填好了，可以什么都不改
class InboxSetupStep extends StatelessWidget {
  const InboxSetupStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return StepColumn(
      children: [
        BasicsFields(controller),
        TalkInput(controller, 0, label: l.pluginBuilderSayStore),
        TalkInput(controller, 1, label: l.pluginBuilderSayPlan),
        TalkNote(controller, l.pluginBuilderInboxHint),
      ],
    );
  }
}
