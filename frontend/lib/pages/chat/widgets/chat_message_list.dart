import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../models/chat_message.dart';
import '../../../providers/chat_provider.dart';
import 'message_bubble.dart';

// 聊天记录列表：最新的在底部，向上滑到头加载更早的，来了新消息自动滚到底。聊天页、提问页和日历页、详情页的聊天面板共用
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
    ref.listen<String?>(chatProvider.select((s) => s.messages.isEmpty ? null : s.messages.last.id), (prev, next) {
      if (next != null && next != prev) WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom());
    });

    final messages = state.messages;
    // reverse=true: index 0 = newest (visually at bottom).
    // The plugin's question comes first, then the streaming bubble; the loading spinner is last.
    // Load-more triggers when user scrolls to the visual top (pixels <= 60
    // in reverse means the old-messages end, i.e. maxScrollExtent end).
    final asked = question == null ? null : ChatMessage.asked(question!);
    final streamingAt = asked == null ? 0 : 1;
    final messagesAt = streamingAt + (state.isStreaming ? 1 : 0);
    final itemCount = messages.length + messagesAt + (state.isLoading ? 1 : 0);
    return NotificationListener<ScrollNotification>(
      onNotification: (n) {
        if (n is ScrollEndNotification &&
            controller.position.pixels >= controller.position.maxScrollExtent - 60 &&
            state.hasMore &&
            !state.isLoading) {
          ref.read(chatProvider.notifier).loadHistory();
        }
        return false;
      },
      child: ListView.builder(
        controller: controller,
        reverse: true,
        padding: const EdgeInsets.symmetric(vertical: 8),
        itemCount: itemCount,
        itemBuilder: (ctx, i) {
          // i=0 is the newest item (visually at bottom)
          if (asked != null && i == 0) return MessageBubble(message: asked);
          if (state.isStreaming && i == streamingAt) {
            return MessageBubble(
              message: ChatMessage(
                id: 'streaming',
                userId: '',
                role: 2,
                content: state.streamingContent,
                inputType: 1,
                isProactiveGreeting: false,
                countedInQuota: false,
                createdAt: DateTime.now(),
              ),
              isStreaming: true,
            );
          }
          final msgIndex = messages.length - 1 - (i - messagesAt);
          if (msgIndex >= 0 && msgIndex < messages.length) {
            return MessageBubble(message: messages[msgIndex]);
          }
          // loading indicator at the visual top
          return const Padding(
            padding: EdgeInsets.all(12),
            child: Center(child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))),
          );
        },
      ),
    );
  }
}
