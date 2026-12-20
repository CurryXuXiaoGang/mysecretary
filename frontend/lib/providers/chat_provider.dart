import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/chat_message.dart';
import '../models/plugin_page.dart';
import '../services/api_service.dart';
import 'calendar_provider.dart';

class ChatState {
  final List<ChatMessage> messages;
  final bool isLoading;
  final bool isStreaming;
  final String streamingContent;
  final String? error;
  final String? errorCode; // e.g. 'insufficient_credits'
  final bool hasMore;
  final String? pendingSpeech; // 流式完成后待播报的文字，消费后置 null

  const ChatState({
    this.messages = const [],
    this.isLoading = false,
    this.isStreaming = false,
    this.streamingContent = '',
    this.error,
    this.errorCode,
    this.hasMore = true,
    this.pendingSpeech,
  });

  ChatState copyWith({
    List<ChatMessage>? messages,
    bool? isLoading,
    bool? isStreaming,
    String? streamingContent,
    String? error,
    String? errorCode,
    bool? hasMore,
    String? pendingSpeech,
    bool clearPendingSpeech = false,
    bool clearError = false,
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
      );
}

class ChatNotifier extends StateNotifier<ChatState> {
  ChatNotifier({this.onMessageDone}) : super(const ChatState());

  final _api = ApiService();
  final Future<void> Function()? onMessageDone;

  Future<void> loadHistory({bool refresh = false}) async {
    if (state.isLoading) return;
    state = state.copyWith(isLoading: true);
    try {
      final beforeId = refresh ? null : (state.messages.isEmpty ? null : state.messages.first.id);
      final msgs = await _api.getChatHistory(beforeId: beforeId);
      if (refresh) {
        state = ChatState(messages: msgs, hasMore: msgs.length >= 20);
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

  Future<void> sendMessage(String content, {int inputType = 1}) async {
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
      messages: [...state.messages, userMsg],
      isStreaming: true,
      streamingContent: '',
    );

    String accumulated = '';
    try {
      await for (final chunk in _api.sendMessage(content, inputType: inputType)) {
        if (chunk['type'] == 'text') {
          accumulated += chunk['content'] as String? ?? '';
          state = state.copyWith(streamingContent: accumulated);
        } else if (chunk['type'] == 'error') {
          final code = chunk['code'] as String?;
          state = state.copyWith(
            isStreaming: false,
            streamingContent: '',
            error: chunk['message'] as String?,
            errorCode: code,
          );
          return;
        } else if (chunk['type'] == 'done') {
          // 停止流式，记录待播报内容，再刷新历史
          state = state.copyWith(
            isStreaming: false,
            streamingContent: '',
            pendingSpeech: accumulated.isNotEmpty ? accumulated : null,
            clearError: true,
          );
          await loadHistory(refresh: true);
          await onMessageDone?.call();
          return;
        }
      }
    } catch (e) {
      state = state.copyWith(
        isStreaming: false,
        streamingContent: '',
        error: e.toString(),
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
  );
});
