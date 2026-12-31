import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../theme/app_theme.dart';
import 'builder_chips.dart';
import 'builder_controller.dart';
import 'builder_input.dart';

// 几类用途的步骤都用的小块

/// 一步里竖着排的内容，间隔 12
class StepColumn extends StatelessWidget {
  const StepColumn({super.key, this.title, required this.children});

  final String? title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          if (title != null) Text(title!, style: AppText.title.copyWith(color: context.colors.textPrimary)),
          ...children,
        ],
      );
}

/// 白底、细边、圆角的一块（样式在主题的 cardTheme 里）
class BuilderCard extends StatelessWidget {
  const BuilderCard({super.key, required this.padding, required this.child, this.semanticContainer = true});

  final EdgeInsets padding;
  final Widget child;
  /// 里面有好几个框的给 false：不然标签都并到卡片上一起念，读屏分不清哪个框是哪个
  final bool semanticContainer;

  @override
  Widget build(BuildContext context) => Card(
        margin: EdgeInsets.zero,
        semanticContainer: semanticContainer,
        child: Padding(padding: padding, child: child),
      );
}

/// 浅色的一行说明
class StepNote extends StatelessWidget {
  const StepNote(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Text(text, style: AppText.caption.copyWith(color: context.colors.textWeak));
}

/// 现成的例子，点一个后面几步都填好；只有一个例子时不显示
class ExampleChips extends StatelessWidget {
  const ExampleChips(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final examples = controller.examples;
    if (examples.length < 2) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          context.l10n.pluginBuilderExamplesHint,
          style: AppText.caption.copyWith(color: context.colors.textSecondary),
        ),
        BuilderChips(
          options: [for (final e in examples) (e.id, e.label)],
          selected: controller.exampleId,
          onSelected: controller.chooseExample,
        ),
      ],
    );
  }
}

/// 说法下面的一行说明。以前建的插件没写过例句、用的是当时设的"什么时候用"：说清楚还在用，别说"替你写好了"
class TalkNote extends StatelessWidget {
  const TalkNote(this.controller, this.text, {super.key});

  final BuilderController controller;
  final String text;

  @override
  Widget build(BuildContext context) {
    final old = controller.draft.abilities.any((a) => a.example.trim().isEmpty && a.when.isNotEmpty);
    return StepNote(old ? context.l10n.pluginBuilderTalkOld : text);
  }
}

/// 第 index 项本事"你会怎么跟秘书说"
class TalkInput extends StatelessWidget {
  const TalkInput(this.controller, this.index, {super.key, this.label, this.inputKey, this.hint});

  final BuilderController controller;
  final int index;
  final String? label;
  final String? inputKey;
  final String? hint;

  @override
  Widget build(BuildContext context) => BuilderInput(
        label: label,
        inputKey: inputKey,
        hint: hint,
        value: controller.draft.abilities[index].example,
        issue: controller.issueAt('abilities.$index.example'),
        onChanged: (v) => controller.say(index, v),
      );
}
