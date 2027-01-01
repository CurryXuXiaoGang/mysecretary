import 'package:flutter/material.dart';
import '../../theme/app_theme.dart';

/// 复盘页的一块：小标题下面一张卡片
class ReviewSection extends StatelessWidget {
  const ReviewSection({super.key, required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.only(left: 4, bottom: 8),
              child: Text(title, style: AppText.captionStrong.copyWith(color: context.colors.textWeak)),
            ),
            Card(margin: EdgeInsets.zero, clipBehavior: Clip.antiAlias, child: child),
          ],
        ),
      );
}

/// 横条：底是主色的淡底，填充是主色，占几分之几。做得少不是出错，所以不换警告色
class ReviewMeter extends StatelessWidget {
  const ReviewMeter({super.key, required this.share});

  final double share;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return ClipRRect(
      borderRadius: AppRadius.full,
      child: Container(
        height: 8,
        color: c.primarySoft,
        alignment: AlignmentDirectional.centerStart,
        child: FractionallySizedBox(
          widthFactor: share,
          heightFactor: 1,
          child: DecoratedBox(decoration: BoxDecoration(color: c.primary, borderRadius: AppRadius.full)),
        ),
      ),
    );
  }
}

/// 没取到、没办成的原因，后面是能做的事；一行放不下时折行
class ReviewReason extends StatelessWidget {
  const ReviewReason(this.text, {super.key, required this.action, required this.onAction});

  final String text;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        children: [
          Text(text, style: AppText.caption.copyWith(color: context.colors.danger)),
          if (action case final label?) TextButton(onPressed: onAction, child: Text(label)),
        ],
      );
}
