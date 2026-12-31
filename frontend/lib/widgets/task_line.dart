import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// 秘书回复里的一条任务：左边一道主色竖线，任务名，后面是时间。聊天气泡和新建插件的最后一步共用
class TaskLine extends StatelessWidget {
  const TaskLine({super.key, required this.title, this.time});

  final String title;
  final String? time;

  static const _gap = 8.0;

  /// 连着的一串英文、数字，中间不能折行；汉字哪里都能折
  static final _word = RegExp(r'[^\s\u2e80-\uffef]+');

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final nameStyle = AppText.body.copyWith(color: c.textPrimary, fontWeight: FontWeight.w500);
    final timeStyle = AppText.captionStrong.copyWith(color: c.primary);
    final name = Text(title, style: nameStyle);
    final when = [if (time != null) Text(time!, style: timeStyle)];
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: c.subtle,
        borderRadius: AppRadius.sm,
        border: Border(
          left: BorderSide(color: c.primary, width: 3),
        ),
      ),
      child: LayoutBuilder(
        builder: (context, box) {
          final twoLetters = 2 * MediaQuery.textScalerOf(context).scale(nameStyle.fontSize!);
          // 一个词一行，量出来就是最长的那个
          final longestWord = _widthOf(context, _word.allMatches(title).map((m) => m[0]).join('\n'), nameStyle);
          // 时间旁边留不下两个字、或者最长的那个词，就写到任务名下面
          final below = box.maxWidth - _gap - _widthOf(context, time ?? '', timeStyle) < math.max(twoLetters, longestWord);
          return below
              ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [name, ...when])
              : Row(spacing: _gap, children: [Expanded(child: name), ...when]);
        },
      ),
    );
  }

  static double _widthOf(BuildContext context, String text, TextStyle style) {
    final painter = TextPainter(
      text: TextSpan(text: text, style: DefaultTextStyle.of(context).style.merge(style)),
      textDirection: Directionality.of(context),
      textScaler: MediaQuery.textScalerOf(context),
    )..layout();
    final width = painter.width;
    painter.dispose();
    return width;
  }
}
