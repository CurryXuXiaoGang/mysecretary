import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin_page.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_chat_card_view.dart';
import 'builder_controller.dart';
import 'builder_input.dart';
import 'builder_parts.dart';

/// 试写一次：真的按现在的要求写一遍，约扣 1 点，可以不点；结果不保存
class TryPanel extends StatelessWidget {
  const TryPanel(this.controller, {super.key, required this.daily});

  final BuilderController controller;
  /// 每天现写的：没有材料，要求就在同一步
  final bool daily;

  @override
  Widget build(BuildContext context) {
    final c = controller;
    final l = context.l10n;
    final colors = context.colors;
    final result = c.tried;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        if (!daily) ...[
          Text(l.pluginBuilderTryTitle, style: AppText.captionStrong.copyWith(color: colors.textSecondary)),
          BuilderInput(
            inputKey: 'input-material',
            hint: l.pluginBuilderMaterialHint,
            value: c.material,
            minLines: 2,
            maxLines: 8,
            onChanged: (v) => c.material = v,
          ),
        ],
        OutlinedButton(
          onPressed: c.canTry ? c.tryWrite : null,
          child: Text(c.trying ? l.pluginBuilderTrying : l.pluginBuilderTry),
        ),
        if (c.tryError != null) Text(c.tryError!, style: AppText.caption.copyWith(color: colors.danger)),
        if (result != null) ...[
          PluginChatCardView(
            record: PluginCardRecord(
              pluginId: '',
              pluginName: c.draft.name,
              card: PluginChatCard(blocks: [TextBlock(text: result)]),
            ),
          ),
          StepNote(daily ? l.pluginBuilderTryAgainHere : l.pluginBuilderTryAgain),
        ],
      ],
    );
  }
}
