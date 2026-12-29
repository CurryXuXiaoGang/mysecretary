import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../l10n/l10n_ext.dart';
import '../services/analytics/usage.dart';
import '../services/analytics/usage_events.dart';
import '../services/copy_hint.dart';
import '../theme/app_theme.dart';

/// 把文字放进剪贴板，并弹出约 1.5 秒的「已复制」；连续复制时先收掉上一条。
/// [what] 只说复制的是哪类文字（message、card、note、email），给使用统计用
Future<void> copyTextWithToast(BuildContext context, String text, {required String what}) =>
    _copyWithToast(ScaffoldMessenger.of(context), context.l10n.commonCopied, text, what);

Future<void> _copyWithToast(ScaffoldMessengerState messenger, String copiedLabel, String text, String what) async {
  await Clipboard.setData(ClipboardData(text: text));
  Usage.record(UsageEvent.textCopied, {'what': what});
  messenger
    ..clearSnackBars()
    ..showSnackBar(SnackBar(content: Text(copiedLabel), duration: const Duration(milliseconds: 1500)));
}

/// 一段文字下面看得见的「复制」：给 AI 写好、拿来就要用的内容，不用先知道能长按。
/// 点击区域不小于 40×40；外面包着长按复制，所以单独成一个语义节点，读屏才认得出这是按钮
class CopyTextLink extends StatelessWidget {
  const CopyTextLink({super.key, required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      container: true,
      button: true,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => copyTextWithToast(context, text, what: 'card'),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
          child: Align(
            alignment: Alignment.centerLeft,
            widthFactor: 1,
            heightFactor: 1,
            child: Text(context.l10n.commonCopy, style: AppText.captionStrong.copyWith(color: context.colors.primary)),
          ),
        ),
      ),
    );
  }
}

/// 长按 [child]，在手指按下的位置弹出只有「复制」一项的小菜单，点它复制 [text]。
/// [text] 为空或 [enabled] 为 false 时不接任何手势，原样显示 [child]。
class CopyOnLongPress extends StatelessWidget {
  const CopyOnLongPress({
    super.key,
    required this.text,
    required this.child,
    this.enabled = true,
    this.what = 'card',
  });

  final String? text;
  final bool enabled;
  /// 见 [copyTextWithToast]
  final String what;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final content = text;
    if (!enabled || content == null || content.isEmpty) return child;
    return GestureDetector(
      onLongPressStart: (details) => _openMenu(context, details.globalPosition, content),
      child: child,
    );
  }

  Future<void> _openMenu(BuildContext context, Offset at, String content) async {
    final c = context.colors;
    final overlay = Overlay.of(context).context.findRenderObject()! as RenderBox;
    // 菜单开着时这段内容可能被换掉（插件页收到了新页面），复制要用的先取好，不靠 context
    final messenger = ScaffoldMessenger.of(context);
    final copiedLabel = context.l10n.commonCopied;
    final page = ModalRoute.of(context);
    await HapticFeedback.selectionClick();
    if (!context.mounted) return;
    // 用户自己发现了长按复制，就不用再提示「长按可以复制」了
    unawaited(markCopyHintDone());
    final picked = await showMenu<bool>(
      context: context,
      position: RelativeRect.fromRect(at & Size.zero, Offset.zero & overlay.size),
      color: c.card,
      surfaceTintColor: Colors.transparent,
      shadowColor: Colors.transparent,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: AppRadius.md,
        side: BorderSide(color: c.border),
      ),
      items: [
        PopupMenuItem<bool>(
          value: true,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.content_copy_outlined, size: 18, color: c.textSecondary),
              const SizedBox(width: 8),
              Text(context.l10n.commonCopy, style: AppText.body.copyWith(color: c.textPrimary)),
            ],
          ),
        ),
      ],
    );
    if (picked != true || page?.isActive == false) return; // 没点「复制」，或者整页都不在了
    await _copyWithToast(messenger, copiedLabel, content, what);
  }
}
