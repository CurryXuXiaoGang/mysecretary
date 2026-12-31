import 'dart:async';
import 'package:dio/dio.dart' show DioException;
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../l10n/app_language.dart';
import '../models/chat_context.dart';
import '../models/chat_message.dart';
import '../models/plugin_page.dart';
import '../services/api_error.dart';
import '../services/api_service.dart';
import 'auth_provider.dart';
import 'billing_provider.dart';
import 'calendar_provider.dart';
import 'chat_merge.dart';

typedef ChatSendStream = Stream<Map<String, dynamic>> Function(String content,
    {int inputType, ChatContext? context, String entry});

class ChatState {
  final List<ChatMessage> messages;
  final bool isLoading; // 第一次取记录、在取更早的
  final bool isStreaming;
  final String streamingContent;
  final String? lastSaid; // 最近在这里说的是哪一句（消息编号），存进服务端以后换成服务端的编号
  final String? error; // 那句为什么没得到回答，写给用户看的
  final String? errorCode; // e.g. 'insufficient_credits'，这种用横幅说明，error 是空的
  final String? loadError; // 最新的记录为什么没取到，取到就清掉
  final bool isRetrying; // 点了它的「重试」，还没有结果
  final String? olderError; // 更早的为什么没取到，取到就清掉
  final bool hasMore;
  final String? pendingSpeech; // 流式完成后待播报的文字，消费后置 null
  final String? statusMessage; // 联网搜索等进度提示，只在流式期间显示在顶部状态行
  // 每次回复结束（正常、出错、异常）加一，只增不减。日历页、详情页和复盘页靠它知道「助手可能改了任务，该刷新了」
  final int completedReplies;

  const ChatState({
    this.messages = const [],
    this.isLoading = false,
    this.isStreaming = false,
    this.streamingContent = '',
    this.lastSaid,
    this.error,
    this.errorCode,
    this.loadError,
    this.isRetrying = false,
    this.olderError,
    this.hasMore = true,
    this.pendingSpeech,
    this.statusMessage,
    this.completedReplies = 0,
  });

  /// 那句存进服务端了
  bool get lastReceived => messages.any((m) => m.id == lastSaid && !m.isLocal);

  /// 那句有回答了：紧跟在它后面的是秘书的话。别处说的话、别处的回答都不算
  bool get lastAnswered {
    final saved = messages.where((m) => !m.isLocal).toList();
    return replied(saved, saved.indexWhere((m) => m.id == lastSaid));
  }

  // 顶部状态行文案：thinking/ready 由调用方传入本地化字符串，服务端下发的 statusMessage 原样显示
  String headerStatusLabel(String thinking, String ready) =>
      isStreaming ? (statusMessage ?? thinking) : ready;

  ChatState copyWith({
    List<ChatMessage>? messages,
    bool? isLoading,
    bool? isStreaming,
    String? streamingContent,
    String? lastSaid,
    String? error,
    String? errorCode,
    String? loadError,
    bool? isRetrying,
    String? olderError,
    bool? hasMore,
    String? pendingSpeech,
    String? statusMessage,
    int? completedReplies,
    bool clearPendingSpeech = false,
    bool clearError = false,
    bool clearLoadError = false,
    bool clearOlderError = false,
    bool clearStatus = false,
  }) =>
      ChatState(
        messages: messages ?? this.messages,
        isLoading: isLoading ?? this.isLoading,
        isStreaming: isStreaming ?? this.isStreaming,
        streamingContent: streamingContent ?? this.streamingContent,
        lastSaid: lastSaid ?? this.lastSaid,
        error: clearError ? null : (error ?? this.error),
        errorCode: clearError ? null : (errorCode ?? this.errorCode),
        loadError: clearLoadError ? null : (loadError ?? this.loadError),
        isRetrying: isRetrying ?? this.isRetrying,
        olderError: clearOlderError ? null : (olderError ?? this.olderError),
        hasMore: hasMore ?? this.hasMore,
        pendingSpeech: clearPendingSpeech ? null : (pendingSpeech ?? this.pendingSpeech),
        statusMessage: clearStatus ? null : (statusMessage ?? this.statusMessage),
        completedReplies: completedReplies ?? this.completedReplies,
      );
}

class ChatNotifier extends StateNotifier<ChatState> {
  ChatNotifier({this.onMessageDone, this.onReplyEnded, this.onTestAccountReset, ChatSendStream? sendStream})
      : _sendStream = sendStream ?? ApiService().sendMessage,
        super(const ChatState());

  final _api = ApiService();
  // ask：能不能弹权限请求。切走时断的、回来补看到回答的不能
  final Future<void> Function({required bool ask})? onMessageDone;
  // 每次回复结束，出错的也算：点数可能刚好用完
  final void Function({required bool outOfCredits})? onReplyEnded;
  // 测试账户在聊天里说「清理数据」、reset_test_account 成功之后，让点数、日历、插件重新加载
  final Future<void> Function()? onTestAccountReset;
  final ChatSendStream _sendStream;
  bool _loaded = false; // 取到过记录
  int _asked = 0; // 第几次取最新记录
  int _got = 0; // 用上的是第几次的
  final _later = <ChatMessage>[]; // 正在回复时来的问候、每日卡片：回复完了再加，不插在问题和回答中间
  bool _behind = false; // 正在回复时切走过：断了的，服务端可能其实回好了
  Completer<void>? _away; // 到后台去了，回来时完成
  int _resets = 0;

  /// 清空过几次测试数据：在那之前去取的问候、每日卡片，晚到了也不能再加
  int get resets => _resets;

  /// refresh：重新打开聊天页，取最新的一页并进来；否则取更早的一页接在前面
  Future<void> loadHistory({bool refresh = false}) {
    if (!refresh) return _loadOlder();
    if (!state.isStreaming) state = state.copyWith(clearError: true); // 上一句的原因收起来
    return _reload();
  }

  /// 最新的记录没取到，点了「重试」
  Future<void> retryHistory() async {
    if (state.isRetrying) return;
    state = state.copyWith(isRetrying: true);
    await _reload();
    if (mounted) state = state.copyWith(isRetrying: false);
  }

  /// App 到后台去了
  void goingAway() {
    _away ??= Completer();
    if (state.isStreaming) _behind = true;
  }

  /// 又回来了
  void cameBack() {
    _away?.complete();
    _away = null;
  }

  /// 切回来以后悄悄取最新的，没取到就还是原来的，不提示。正在回复时不取，回复完了会取
  Future<void> refresh() => _refreshed = _refresh();

  /// 最近一次切回来取的，聊天页等它取完再问候
  Future<void> get refreshed => _refreshed;
  Future<void> _refreshed = Future.value();

  Future<void> _refresh() async {
    if (state.isStreaming) {
      _behind = true;
      return;
    }
    try {
      await _loadLatest();
    } catch (e) {
      debugPrint('切回来重取聊天记录失败: $e');
    }
  }

  Future<void> _reload() async {
    if (!_loaded && !state.isRetrying) state = state.copyWith(isLoading: true);
    try {
      await _loadLatest();
    } catch (e) {
      if (mounted) state = state.copyWith(loadError: failureReasonOf(e));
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
    final next = state.copyWith(
      messages: merged.messages,
      lastSaid: merged.matches[state.lastSaid],
      hasMore: merged.reset ? page.length >= chatPageSize : null,
      clearLoadError: true,
      clearOlderError: merged.reset,
    );
    // 断在半路的那句，后来取到了回答：原因过时了
    state = !next.isStreaming && next.lastAnswered ? next.copyWith(clearError: true) : next;
  }

  Future<void> _loadOlder() async {
    String? oldest() => state.messages.where((m) => !m.isLocal).firstOrNull?.id;
    final first = oldest();
    if (state.isLoading || first == null) return;
    state = state.copyWith(isLoading: true);
    try {
      final page = await _api.getChatHistory(beforeId: first, limit: chatPageSize);
      // 等的时候列表整段换过：这一页接不上了
      if (!mounted || oldest() != first) return;
      state = state.copyWith(
        messages: [...page, ...state.messages],
        hasMore: page.length >= chatPageSize,
        clearOlderError: true,
      );
    } catch (e) {
      if (mounted && oldest() == first) state = state.copyWith(olderError: failureReasonOf(e));
    } finally {
      if (mounted) state = state.copyWith(isLoading: false);
    }
  }

  Future<void> sendMessage(String content,
      {int inputType = 1, ChatContext? context, String entry = 'chat'}) async {
    if (state.isStreaming) return;
    final mine = ChatMessage.local(role: 1, content: content, inputType: inputType);
    state = state.copyWith(
      // 先乐观地添加用户消息
      messages: [
        ...state.messages,
        if (context?.question case final question?) ChatMessage.asked(question),
        mine,
      ],
      isStreaming: true,
      streamingContent: '',
      lastSaid: mine.id,
      clearStatus: true,
      clearError: true,
      clearPendingSpeech: true, // 上一句没人读走的不留着，不然这句回的一字不差时看不出是新的
    );

    var text = '';
    var reset = false; // 秘书执行了清空测试数据
    Future<void>? ended;
    Future<void> end({bool finished = false, bool dropped = false, String? error, String? errorCode}) =>
        _end(text, at: mine.createdAt, reset: reset, finished: finished, dropped: dropped, error: error, errorCode: errorCode);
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
          final code = chunk['code'] as String?;
          final reason = code == 'insufficient_credits' ? null : chunk['message'] as String? ?? currentL10n().errorGeneric;
          ended = end(error: reason, errorCode: code);
          break;
        } else if (type == 'done') {
          ended = end(finished: true);
          break;
        }
      }
    } catch (e) {
      ended ??= end(dropped: e is! DioException || e.response == null, error: failureReasonOf(e));
    }
    await (ended ?? end(dropped: true, error: currentL10n().errorNetwork)); // 断在半路，没有说回完了
  }

  /// 切走过、连接断了的：服务端照样会回完，多看几次。还没收到这句的看几秒（刚切回来网络常常还没通），
  /// 收到了的多等一阵：回答常常要十几秒
  Future<bool> _answeredAnyway() async {
    for (var seconds = 0; seconds < (state.lastReceived ? 30 : 8); seconds += 2) {
      if (seconds > 0) await Future<void>.delayed(const Duration(seconds: 2));
      await _away?.future; // 还在后台、又切走了的，等回来再看
      if (!mounted) return false;
      try {
        await _loadLatest().timeout(const Duration(seconds: 3)); // 连不上时一次要等 10 秒，不能一直显示正在思考
      } on TimeoutException {
        seconds += 3;
      } catch (_) {}
      if (!mounted) return false;
      if (state.lastAnswered) return true;
    }
    return false;
  }

  /// 一句话有了结果。at：什么时候问的；dropped：连接断了，不知道服务端回好没有
  Future<void> _end(String text,
      {required DateTime at, required bool reset, required bool finished, required bool dropped, String? error, String? errorCode}) async {
    if (!mounted) return; // 换了账户：别再替原来的聊天去取新账户的
    final behind = _behind;
    final answered = dropped && !reset && (state.lastAnswered || behind && await _answeredAnyway());
    _behind = false;
    if (!mounted) return;
    if (answered) error = null;
    final spoke = finished && text.isNotEmpty;
    // 清空了测试数据的，以前的整段不要，下面按服务端现有的重读
    if (reset) {
      _loaded = false;
      _got = ++_asked; // 清空以前就去取的，晚到了也不用
      _resets++;
      _later.clear();
    }
    state = state.copyWith(
      // 先把回复留在列表里，重取失败也看得见；回复途中取记录时已经有了的不再加。
      // 可能过了很久才读到，按问的那一刻算，才认得出服务端存的
      messages: reset
          ? const []
          : [...state.messages, if (spoke && !state.lastAnswered) ChatMessage.local(role: 2, content: text, at: at)],
      isStreaming: false,
      streamingContent: '',
      pendingSpeech: spoke ? text : null,
      error: error,
      errorCode: errorCode,
      clearStatus: true,
      completedReplies: state.completedReplies + 1,
    );
    onReplyEnded?.call(outOfCredits: errorCode == 'insufficient_credits');
    if (finished || reset) {
      await _reload();
    } else if (behind && !dropped) {
      await _refresh(); // 服务端明说出错的：切走时在别处说的话，补上
    }
    if (finished || reset || answered) {
      try {
        await onMessageDone?.call(ask: !answered);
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
    onMessageDone: ({required ask}) => ref.read(calendarProvider.notifier).syncFromChat(ask: ask),
    onReplyEnded: ({required outOfCredits}) {
      final billing = ref.read(billingProvider.notifier);
      if (outOfCredits) billing.markEmpty();
      billing.load(); // ignore: discarded_futures
    },
    onTestAccountReset: () => ref.read(authProvider.notifier).afterTestDataReset(),
  );
});
