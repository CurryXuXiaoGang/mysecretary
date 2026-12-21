import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/providers/chat_provider.dart';

class SentMessage {
  const SentMessage(this.content, this.inputType, this.context);
  final String content;
  final int inputType;
  final ChatContext? context;
}

// 不连服务端的聊天状态：记下发了什么、拉了几次历史，状态由测试直接设置
class FakeChatNotifier extends ChatNotifier {
  FakeChatNotifier([ChatState initial = const ChatState()]) {
    state = initial;
  }

  final sent = <SentMessage>[];
  int loadHistoryCalls = 0;

  void emit(ChatState next) => state = next;

  @override
  Future<void> loadHistory({bool refresh = false}) async {
    loadHistoryCalls++;
  }

  @override
  Future<void> sendMessage(String content, {int inputType = 1, ChatContext? context}) async {
    sent.add(SentMessage(content, inputType, context));
  }
}

ChatMessage chatMessage(String id, String content, {int role = 2}) => ChatMessage(
      id: id,
      userId: 'u1',
      role: role,
      content: content,
      inputType: 1,
      isProactiveGreeting: false,
      countedInQuota: false,
      createdAt: DateTime(2026, 12, 22, 15, 30),
    );
