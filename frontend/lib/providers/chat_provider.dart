import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/chat_context.dart';
import '../models/chat_message.dart';
import '../models/plugin_page.dart';
import '../services/api_service.dart';
import 'auth_provider.dart';
import 'calendar_provider.dart';
import 'chat_merge.dart';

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
  bool _loaded = false; // 取到过记录
  int _asked = 0; // 第几次取最新记录
  int _got = 0; // 用上的是第几次的
  final _later = <ChatMessage>[]; // 正在回复时来的问候、每日卡片：回复完了再加，不插在问题和回答中间

  /// refresh：取最新的一页并进来；否则取更早的一页接在前面
  Future<void> loadHistory({bool refresh = false}) => refresh ? _open() : _loadOlder();

  Future<void> _open() async {
    if (!_loaded) state = state.copyWith(isLoading: true);
    try {
      await _loadLatest();
    } catch (e) {
      if (mounted) state = state.copyWith(error: e.toString());
    } finally {
      if (mounted) state = state.copyWith(isLoading: false);
    }
  }

  Future<void> _loadLatest() async {
    final turn = ++_asked;
    final List<ChatMessage> page;
    try {
      page = await _api.getChatHistory(limit: chatPageSize);
    } catch (_) {
      if (_got > turn) return; // 后发的已经取到了：先发的晚到，没取到、取到旧的都不算
      rethrow;
    }
    if (_got > turn || !mounted) return;
    _got = turn;
    final merged = mergeLatest(state.messages, page, initial: !_loaded);
    _loaded = true;
    state = state.copyWith(messages: merged.messages, hasMore: merged.reset ? page.length >= chatPageSize : null);
  }

  Future<void> _loadOlder() async {
    final first = state.messages.where((m) => !m.isLocal).firstOrNull;
    if (state.isLoading || first == null) return;
    state = state.copyWith(isLoading: true);
    try {
      final page = await _api.getChatHistory(beforeId: first.id, limit: chatPageSize);
      // 等的时候列表整段换过：这一页接不上了
      if (!mounted || state.messages.where((m) => !m.isLocal).firstOrNull?.id != first.id) return;
      state = state.copyWith(messages: [...page, ...state.messages], hasMore: page.length >= chatPageSize);
    } catch (e) {
      if (mounted) state = state.copyWith(error: e.toString());
    } finally {
      if (mounted) state = state.copyWith(isLoading: false);
    }
  }

  Future<void> sendMessage(String content,
      {int inputType = 1, ChatContext? context, String entry = 'chat'}) async {
    if (state.isStreaming) return;
    state = state.copyWith(
      // 先乐观地添加用户消息
      messages: [
        ...state.messages,
        if (context?.question case final question?) ChatMessage.asked(question),
        ChatMessage.local(role: 1, content: content, inputType: inputType),
      ],
      isStreaming: true,
      streamingContent: '',
      clearStatus: true,
    );

    var text = '';
    var reset = false; // 秘书执行了清空测试数据
    Future<void>? ended;
    try {
      await for (final chunk in _sendStream(content, inputType: inputType, context: context, entry: entry)) {
        final type = chunk['type'];
        if (type == 'text') {
          text += chunk['content'] as String? ?? '';
          if (mounted) state = state.copyWith(streamingContent: text, clearStatus: true);
        } else if (type == 'status') {
          final message = chunk['message'] as String?;
          if (mounted && message != null && message.isNotEmpty) state = state.copyWith(statusMessage: message);
        } else if (type == 'tool_result') {
          // 服务端只在工具成功执行后才下发 tool_result
          if (chunk['tool'] == 'reset_test_account') reset = true;
        } else if (type == 'error') {
          ended = _end(text, reset: reset, error: chunk['message'] as String?, errorCode: chunk['code'] as String?);
          break;
        } else if (type == 'done') {
          ended = _end(text, reset: reset, finished: true);
          break;
        }
      }
    } catch (e) {
      ended ??= _end(text, reset: reset, error: e.toString());
    }
    await ended;
  }

  /// 一句话有了结果
  Future<void> _end(String text, {required bool reset, bool finished = false, String? error, String? errorCode}) async {
    if (!mounted) return; // 换了账户：别再替原来的聊天去取新账户的
    final replied = finished && text.isNotEmpty;
    // 清空了测试数据的，以前的整段不要，下面按服务端现有的重读
    if (reset) {
      _loaded = false;
      _later.clear();
    }
    state = state.copyWith(
      // 先把回复留在列表里，重取失败也看得见
      messages: reset ? const [] : [...state.messages, if (replied) ChatMessage.local(role: 2, content: text)],
      isStreaming: false,
      streamingContent: '',
      pendingSpeech: replied ? text : null,
      error: error,
      errorCode: errorCode,
      clearStatus: true,
      completedReplies: state.completedReplies + 1,
    );
    if (finished || reset) {
      await _open();
      try {
        await onMessageDone?.call();
      } catch (e) {
        debugPrint('回复结束后同步日历失败: $e'); // 回复本身没有问题，不算没得到回答
      }
      if (reset) await onTestAccountReset?.call();
    }
    if (!mounted || state.isStreaming) return; // 重取时又问了一句，等那一句
    _add(_later.toList());
    _later.clear();
  }

  void consumePendingSpeech() {
    state = state.copyWith(clearPendingSpeech: true);
  }

  void _add(List<ChatMessage> messages) {
    if (messages.isEmpty) return;
    if (state.isStreaming) {
      _later.addAll(messages);
    } else {
      state = state.copyWith(messages: [...state.messages, ...messages]);
    }
  }

  void addProactiveGreeting(String content) => _add([ChatMessage.local(role: 2, content: content, greeting: true)]);

  /// 每日卡片：每张卡片作为独立的本地助手消息加入列表，不设 pendingSpeech，TTS 不会播报
  void addPluginDailyCards(List<PluginCardRecord> cards) =>
      _add([for (final card in cards) ChatMessage.local(role: 2, dailyCard: card)]);
}

final chatProvider = StateNotifierProvider<ChatNotifier, ChatState>((ref) {
  ref.watch(authProvider.select((s) => s.user?.id)); // 换了人就整个重来：列表里有只在本机的消息，不能留给下一个人
  return ChatNotifier(
    onMessageDone: () async {
      await ref.read(calendarProvider.notifier).syncToday();
    },
    onTestAccountReset: () => ref.read(authProvider.notifier).afterTestDataReset(),
  );
});
