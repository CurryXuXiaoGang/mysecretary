import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../theme/app_theme.dart';
import 'builder_controller.dart';
import 'option_card.dart';

/// 第一步：你想让它帮你做什么？点一张卡直接进第 2 步
class PurposeStep extends StatelessWidget {
  const PurposeStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: 4),
          child: Text(
            context.l10n.pluginBuilderPurposeTitle,
            style: AppText.title.copyWith(color: context.colors.textPrimary),
          ),
        ),
        for (final p in controller.info.purposes)
          OptionCard(title: p.title, description: p.description, onTap: () => controller.choose(p)),
      ],
    );
  }
}
