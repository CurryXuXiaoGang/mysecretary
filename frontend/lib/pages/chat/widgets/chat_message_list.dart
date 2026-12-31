import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../models/chat_message.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../providers/chat_provider.dart';
import '../../../theme/app_theme.dart';
import 'message_bubble.dart';

// 聊天记录列表：最新的在底部，向上滑到头加载更早的，来了新消息自动滚到底。聊天页、提问页和日历页、详情页、复盘页的聊天面板共用
class ChatMessageList extends ConsumerWidget {
  const ChatMessageList({super.key, required this.controller, this.question});

  final ScrollController controller;
  // 提问页：插件在问的那句，还没回之前画在最下面
  final String? question;

  void _scrollToBottom() {
    // 被别的页面盖住、还没排过版的（从通知打开 App，聊天页在下面）没有地方可滚
    if (!controller.hasClients || !controller.position.hasContentDimensions) return;
    // reverse=true: position 0.0 is the bottom (newest message).
    controller.animateTo(0, duration: const Duration(milliseconds: 300), curve: Curves.easeOut);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(chatProvider);
    final chat = ref.read(chatProvider.notifier);
    ref.listen<String?>(chatProvider.select((s) => s.messages.isEmpty ? null : s.messages.last.id), (prev, next) {
      if (next != null && next != prev) WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom());
    });

    final messages = state.messages;
    // 没得到回答的是最近在这里说的那句，原因紧跟在它下面：后来的问候、每日卡片、在别处说的话在更下面
    final failed = state.error == null ? -1 : messages.indexWhere((m) => m.id == state.lastSaid);
    // reverse=true：第一行在最底下。插件在问的那句在最下面，往上是那句已经清空掉的原因、没取到最新记录的原因（正在回复时先不画）、
    // 正在来的回复、消息，最上面是转圈，或者没取到更早的原因
    final rows = <Widget Function()>[
      if (question case final asked?) () => MessageBubble(message: ChatMessage.asked(asked)),
      if (state.error case final reason? when failed < 0) () => _Reason(reason),
      if (state.loadError case final reason? when !state.isStreaming)
        () => _Reason(reason, busy: state.isRetrying, onRetry: chat.retryHistory),
      if (state.isStreaming)
        () => MessageBubble(message: ChatMessage.local(role: 2, content: state.streamingContent), isStreaming: true),
      for (var i = messages.length - 1; i >= 0; i--) ...[
        if (i == failed) () => _Reason(state.error!),
        () => MessageBubble(message: messages[i]),
      ],
      if (state.isLoading)
        () => const Padding(
              padding: EdgeInsets.all(12),
              child: Center(child: _Spinner()),
            )
      else if (state.olderError case final reason?)
        () => _Reason(reason, onRetry: chat.loadHistory),
    ];
    return NotificationListener<ScrollNotification>(
      onNotification: (n) {
        if (n is ScrollEndNotification &&
            controller.position.pixels >= controller.position.maxScrollExtent - 60 &&
            state.hasMore &&
            !state.isLoading) {
          chat.loadHistory();
        }
        return false;
      },
      child: ListView.builder(
        controller: controller,
        reverse: true,
        padding: const EdgeInsets.symmetric(vertical: 8),
        itemCount: rows.length,
        itemBuilder: (_, i) => rows[i](),
      ),
    );
  }
}

class _Spinner extends StatelessWidget {
  const _Spinner();

  @override
  Widget build(BuildContext context) => const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2));
}

/// 一句话没得到回答、聊天记录没取到的原因。前一种和用户的气泡右边对齐，后一种有「重试」，正在重试时换成转圈
class _Reason extends StatelessWidget {
  const _Reason(this.text, {this.onRetry, this.busy = false});

  final String text;
  final VoidCallback? onRetry;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final reason = Text(text, style: AppText.caption.copyWith(color: context.colors.danger));
    if (onRetry == null) {
      return Padding(padding: const EdgeInsets.fromLTRB(52, 0, 52, 4), child: Align(alignment: Alignment.centerRight, child: reason));
    }
    return Padding(
      padding: const EdgeInsets.only(left: 16, right: 4),
      child: Row(children: [
        Flexible(child: reason),
        // 上下各 14，和按钮一样高
        if (busy) const Padding(padding: EdgeInsets.all(14), child: _Spinner()) else TextButton(onPressed: onRetry, child: Text(context.l10n.commonRetry)),
      ]),
    );
  }
}
