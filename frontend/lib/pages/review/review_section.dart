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
