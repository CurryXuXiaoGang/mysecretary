import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/chat_context.dart';
import '../models/chat_message.dart';
import '../models/plugin_page.dart';
import '../services/api_service.dart';
import 'auth_provider.dart';
import 'calendar_provider.dart';

typedef ChatSendStream = Stream<Map<String, dynamic>> Function(String content,
    {int inputType, ChatContext? context, String entry});

class ChatState {
  final List<ChatMessage> messages;
  final bool isLoading;
  final bool isStreaming;
  final String streamingContent;
  final String? error;
  final String? errorCode; // e.g. 'insufficient_credits'
  final bool hasMore;
  final String? pendingSpeech; // 流式完成后待播报的文字，消费后置 null
  final String? statusMessage; // 联网搜索等进度提示，只在流式期间显示在顶部状态行
  // 每次回复结束（正常、出错、异常）加一，只增不减。日历页和详情页靠它知道「助手可能改了任务，该刷新了」
  final int completedReplies;

  const ChatState({
    this.messages = const [],
    this.isLoading = false,
    this.isStreaming = false,
    this.streamingContent = '',
    this.error,
    this.errorCode,
    this.hasMore = true,
    this.pendingSpeech,
    this.statusMessage,
    this.completedReplies = 0,
  });

  // 顶部状态行文案：thinking/ready 由调用方传入本地化字符串，服务端下发的 statusMessage 原样显示
  String headerStatusLabel(String thinking, String ready) =>
      isStreaming ? (statusMessage ?? thinking) : ready;

  ChatState copyWith({
    List<ChatMessage>? messages,
    bool? isLoading,
    bool? isStreaming,
    String? streamingContent,
    String? error,
    String? errorCode,
    bool? hasMore,
    String? pendingSpeech,
    String? statusMessage,
    int? completedReplies,
    bool clearPendingSpeech = false,
    bool clearError = false,
    bool clearStatus = false,
  }) =>
      ChatState(
        messages: messages ?? this.messages,
        isLoading: isLoading ?? this.isLoading,
        isStreaming: isStreaming ?? this.isStreaming,
        streamingContent: streamingContent ?? this.streamingContent,
        error: clearError ? null : error,
        errorCode: clearError ? null : errorCode,
        hasMore: hasMore ?? this.hasMore,
        pendingSpeech: clearPendingSpeech ? null : (pendingSpeech ?? this.pendingSpeech),
        statusMessage: clearStatus ? null : (statusMessage ?? this.statusMessage),
        completedReplies: completedReplies ?? this.completedReplies,
      );
}

class ChatNotifier extends StateNotifier<ChatState> {
  ChatNotifier({this.onMessageDone, this.onTestAccountReset, ChatSendStream? sendStream})
      : _sendStream = sendStream ?? ApiService().sendMessage,
        super(const ChatState());

  final _api = ApiService();
  final Future<void> Function()? onMessageDone;
  // 测试账户在聊天里说「清理数据」、reset_test_account 成功之后，让点数、日历、插件重新加载
  final Future<void> Function()? onTestAccountReset;
  final ChatSendStream _sendStream;
  Future<void> _loading = Future.value(); // 最近一次取历史

  Future<void> loadHistory({bool refresh = false}) =>
      state.isLoading ? Future.value() : _loading = _loadHistory(refresh);

  Future<void> _loadHistory(bool refresh) async {
    final before = state.messages.length;
    state = state.copyWith(isLoading: true);
    try {
      final beforeId = refresh ? null : (state.messages.isEmpty ? null : state.messages.first.id);
      final msgs = await _api.getChatHistory(beforeId: beforeId);
      if (refresh) {
        // 取的时候又说了话（从通知打开 App 就答）：历史接在前面，刚说的、正在来的回复都留着
        state = state.copyWith(
          messages: [...msgs, ...state.messages.skip(before)],
          isLoading: false,
          hasMore: msgs.length >= 20,
          clearPendingSpeech: true,
          clearError: true,
        );
      } else {
        state = state.copyWith(
          messages: [...msgs, ...state.messages],
          isLoading: false,
          hasMore: msgs.length >= 20,
        );
      }
    } catch (e) {
      state = state.copyWith(isLoading: false, error: e.toString());
    }
  }

  Future<void> sendMessage(String content,
      {int inputType = 1, ChatContext? context, String entry = 'chat'}) async {
    if (state.isStreaming) return;

    // 先乐观地添加用户消息
    final userMsg = ChatMessage(
      id: 'temp_${DateTime.now().millisecondsSinceEpoch}',
      userId: '',
      role: 1,
      content: content,
      inputType: inputType,
      isProactiveGreeting: false,
      countedInQuota: true,
      createdAt: DateTime.now(),
    );

    state = state.copyWith(
      messages: [
        ...state.messages,
        if (context?.question case final question?) ChatMessage.asked(question),
        userMsg,
      ],
      isStreaming: true,
      streamingContent: '',
      clearStatus: true,
    );

    String accumulated = '';
    var testAccountReset = false;
    try {
      await for (final chunk in _sendStream(content, inputType: inputType, context: context, entry: entry)) {
        final type = chunk['type'];
        if (type == 'text') {
          accumulated += chunk['content'] as String? ?? '';
          state = state.copyWith(streamingContent: accumulated, clearStatus: true);
        } else if (type == 'status') {
          final message = chunk['message'] as String?;
          if (message != null && message.isNotEmpty) state = state.copyWith(statusMessage: message);
        } else if (type == 'tool_result') {
          // 服务端只在工具成功执行后才下发 tool_result
          if (chunk['tool'] == 'reset_test_account') testAccountReset = true;
        } else if (type == 'error') {
          final code = chunk['code'] as String?;
          state = state.copyWith(
            isStreaming: false,
            streamingContent: '',
            error: chunk['message'] as String?,
            errorCode: code,
            clearStatus: true,
            completedReplies: state.completedReplies + 1,
          );
          return;
        } else if (type == 'done') {
          // 停止流式，记录待播报内容，再刷新历史
          state = state.copyWith(
            isStreaming: false,
            streamingContent: '',
            pendingSpeech: accumulated.isNotEmpty ? accumulated : null,
            clearError: true,
            clearStatus: true,
            completedReplies: state.completedReplies + 1,
          );
          await _loading; // 还有没取完的：那一次里没有这条回复，等它到了再取
          await loadHistory(refresh: true);
          await onMessageDone?.call();
          if (testAccountReset) await onTestAccountReset?.call();
          return;
        }
      }
    } catch (e) {
      state = state.copyWith(
        isStreaming: false,
        streamingContent: '',
        error: e.toString(),
        clearStatus: true,
        completedReplies: state.completedReplies + 1,
      );
    }
  }

  void consumePendingSpeech() {
    state = state.copyWith(clearPendingSpeech: true);
  }

  void addProactiveGreeting(String content) {
    final msg = ChatMessage(
      id: 'greeting_${DateTime.now().millisecondsSinceEpoch}',
      userId: '',
      role: 2,
      content: content,
      inputType: 1,
      isProactiveGreeting: true,
      countedInQuota: false,
      createdAt: DateTime.now(),
    );
    state = state.copyWith(messages: [...state.messages, msg]);
  }

  /// 每日卡片：每张卡片作为独立的本地助手消息加入列表，不设 pendingSpeech，TTS 不会播报
  void addPluginDailyCards(List<PluginCardRecord> cards) {
    if (cards.isEmpty) return;
    final messages = cards
        .map((record) => ChatMessage(
              id: 'daily_card_${record.pluginId}_${DateTime.now().millisecondsSinceEpoch}',
              userId: '',
              role: 2,
              content: '',
              inputType: 1,
              isProactiveGreeting: false,
              isPluginDailyCard: true,
              pluginCards: [record],
              countedInQuota: false,
              createdAt: DateTime.now(),
            ))
        .toList();
    state = state.copyWith(messages: [...state.messages, ...messages]);
  }
}

final chatProvider = StateNotifierProvider<ChatNotifier, ChatState>((ref) {
  return ChatNotifier(
    onMessageDone: () async {
      await ref.read(calendarProvider.notifier).syncToday();
    },
    onTestAccountReset: () => ref.read(authProvider.notifier).afterTestDataReset(),
  );
});
