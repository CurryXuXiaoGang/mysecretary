import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../providers/chat_provider.dart';
import '../../../services/copy_hint.dart';

// 没有界面的宿主：用户第一次在聊天页看到秘书正常答完一条回复时，弹一次「长按可以复制」。
// 只挂在聊天页：内嵌聊天框三处共用一份聊天状态，每处都挂会重复提示、抢那一次机会；
// 聊天页被别的页面盖住时（TickerMode 关闭）不动手，也不用掉机会，和 ChatSpeaker 一样
class CopyHintHost extends ConsumerWidget {
  const CopyHintHost({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.listen<int>(chatProvider.select((s) => s.completedReplies), (prev, next) {
      if (next <= (prev ?? 0)) return; // 变回 0 是换了账户、登录失效，聊天整个重来了
      // 出错结束的回复也会让 completedReplies 加一，靠 error、errorCode（点数不足）区分
      final chat = ref.read(chatProvider);
      if (chat.error != null || chat.errorCode != null) return;
      if (!TickerMode.valuesOf(context).enabled) return;
      unawaited(_showOnce(context));
    });
    return child;
  }

  Future<void> _showOnce(BuildContext context) async {
    if (!await shouldShowCopyHint()) return;
    if (!context.mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    final hint = context.l10n.copyHint;
    // 先记下再弹：万一很快又来一条回复，不会弹两次
    await markCopyHintDone();
    messenger.showSnackBar(SnackBar(content: Text(hint), duration: const Duration(seconds: 3)));
  }
}
