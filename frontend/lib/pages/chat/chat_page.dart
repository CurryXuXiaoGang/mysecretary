import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../l10n/app_language.dart';
import '../../l10n/l10n_ext.dart';
import '../../providers/chat_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/billing_provider.dart';
import '../../providers/calendar_provider.dart';
import '../../models/chat_message.dart';
import '../../services/api_service.dart';
import '../../config/app_config.dart';
import '../../widgets/avatar_widget.dart';
import '../../theme/app_theme.dart';
import '../../widgets/main_scaffold.dart';
import 'assistant_title.dart';
import 'greetings.dart';
import 'voice_locale.dart';
import 'widgets/message_bubble.dart';
import 'widgets/plugin_drawer.dart';
import '../../providers/plugins_provider.dart';
import '../../services/plugin_daily_cards.dart';
import '../../services/voice/audio_capture.dart';
import '../../services/voice/voice_connection.dart';
import '../../services/voice/voice_draft.dart';
import '../../services/voice/voice_input_controller.dart';
import '../../services/voice/voice_protocol.dart';
import '../../services/voice/voice_tokens.dart';
import 'widgets/voice_mic_button.dart';
import 'widgets/voice_message.dart';
import 'widgets/voice_status_line.dart';

class ChatPage extends ConsumerStatefulWidget {
  const ChatPage({super.key});

  @override
  ConsumerState<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends ConsumerState<ChatPage> with WidgetsBindingObserver {
  final _scrollController = ScrollController();
  final _textController = TextEditingController();
  final _tts = FlutterTts();
  final _capture = RecordAudioCapture();
  late final VoiceInputController _voice;
  StreamSubscription<VoiceOutcome>? _voiceOutcomes;
  final _draft = VoiceDraft();
  final _inputAreaKey = GlobalKey();
  bool _voiceEnabled = true;
  bool _historyLoaded = false;
  bool _suppressLoadMore = false; // true when programmatically scrolling to bottom

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _initTts();
    _voice = VoiceInputController(
      capture: _capture,
      connector: WebSocketVoiceConnector(voiceSocketUri(AppConfig.apiBaseUrl)),
      tokens: ApiVoiceTokens(),
    );
    _voice.state.addListener(_onVoiceState);
    _voiceOutcomes = _voice.outcomes.listen(_onVoiceOutcome);
    _textController.addListener(() => _draft.onTextChanged(_textController.text));
    chatTabSelectedNotifier.addListener(_onChatTabSelected);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _onPageOpen();
    });
  }

  void _onChatTabSelected() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _scrollToBottom();
    });
  }

  @override
  void dispose() {
    chatTabSelectedNotifier.removeListener(_onChatTabSelected);
    WidgetsBinding.instance.removeObserver(this);
    _scrollController.dispose();
    _voice.state.removeListener(_onVoiceState);
    _voiceOutcomes?.cancel();
    _voice.dispose();
    _capture.dispose();
    _textController.dispose();
    _tts.stop();
    super.dispose();
  }

  Future<void> _initTts() async {
    await _tts.setLanguage(speechLocaleOf(AppLanguage.current));
    await _tts.setSpeechRate(0.55);
    await _tts.awaitSpeakCompletion(true);
    if (Platform.isIOS) await _configureTtsAudioSession();
    // user 可能还未加载，在 _onPageOpen 里再同步一次
    _voiceEnabled = ref.read(authProvider).user?.voiceReplyEnabled ?? true;
  }

  // 录音会改动 iOS 的音频会话，每次录音结束后重设一次，朗读才能继续正常发声
  Future<void> _configureTtsAudioSession() async {
    await _tts.setSharedInstance(true);
    await _tts.setIosAudioCategory(
      IosTextToSpeechAudioCategory.playback,
      [
        IosTextToSpeechAudioCategoryOptions.allowBluetooth,
        IosTextToSpeechAudioCategoryOptions.allowBluetoothA2DP,
        IosTextToSpeechAudioCategoryOptions.mixWithOthers,
        IosTextToSpeechAudioCategoryOptions.defaultToSpeaker,
      ],
      IosTextToSpeechAudioMode.defaultMode,
    );
  }

  Future<void> _onPageOpen() async {
    final chat = ref.read(chatProvider.notifier);
    await chat.loadHistory(refresh: true);
    _historyLoaded = true;

    // 用户加载完后同步语音开关状态
    final user = ref.read(authProvider).user;
    if (mounted) setState(() => _voiceEnabled = user?.voiceReplyEnabled ?? true);

    // 触发日历同步
    ref.read(calendarProvider.notifier).syncTodayIfNeeded();

    // 三段式时间感知问候
    await _checkAndSendGreeting();

    // 每日插件卡片（问候之后，失败不影响聊天）
    await _loadPluginDailyCards();
  }

  Future<void> _checkAndSendGreeting() async {
    final l = context.l10n;
    final prefs = await SharedPreferences.getInstance();
    final today = _todayStr();
    final user = ref.read(authProvider).user;
    if (user == null) return;

    final now = TimeOfDay.now();
    final morningParts = user.morningGreetingTime.split(':');
    final nightParts = user.nightSummaryTime.split(':');
    final morningH = int.parse(morningParts[0]);
    final morningM = int.parse(morningParts[1].split(':')[0]);
    final nightH = int.parse(nightParts[0]);

    final nowMinutes = now.hour * 60 + now.minute;
    final morningMinutes = morningH * 60 + morningM;
    final nightMinutes = nightH * 60;

    final dayGreetingKey = 'day_greeting_$today';
    final nightGreetingKey = 'night_greeting_$today';
    final dayGreetingDone = prefs.getBool(dayGreetingKey) ?? false;
    final nightGreetingDone = prefs.getBool(nightGreetingKey) ?? false;

    if (nowMinutes < morningMinutes) {
      // 阈值之前，不触发问候
      return;
    }

    if (nowMinutes >= nightMinutes && !nightGreetingDone) {
      // 晚间总结问候
      await prefs.setBool(nightGreetingKey, true);
      ref.read(chatProvider.notifier).addProactiveGreeting(eveningGreeting(l));
    } else if (!dayGreetingDone && nowMinutes >= morningMinutes) {
      // 日间首次问候
      await prefs.setBool(dayGreetingKey, true);
      final tasks = await ApiService().getTodayTasks();
      if (tasks.isEmpty) {
        ref.read(chatProvider.notifier).addProactiveGreeting(morningEmptyGreeting(l));
      } else {
        ref.read(chatProvider.notifier).addProactiveGreeting(morningGreeting(l, tasks));
      }
    } else if (dayGreetingDone && !nightGreetingDone && nowMinutes >= morningMinutes) {
      // 日间进展问候，每 2 小时最多触发一次
      final progressKey = 'progress_greeting_${today}_${now.hour ~/ 2}';
      final progressDone = prefs.getBool(progressKey) ?? false;
      if (!progressDone) {
        await prefs.setBool(progressKey, true);
        ref.read(chatProvider.notifier).addProactiveGreeting(progressGreeting(l));
      }
    }
  }

  /// 加载插件每日卡片：先刷新插件列表，有每日卡片插件才请求，同一天只显示一次
  Future<void> _loadPluginDailyCards() async {
    // 刷新插件列表，失败忽略
    try {
      await ref.read(pluginsProvider.notifier).load();
    } catch (_) {}

    if (!mounted) return;
    if (!ref.read(pluginsProvider).hasDailyCardPlugin) return;

    final loader = PluginDailyCardsLoader(
      fetch: ApiService().getPluginDailyCards,
      prefs: SharedPreferences.getInstance,
      today: _todayStr,
    );

    final cards = await loader.loadIfDue();
    if (!mounted) return;
    if (cards.isNotEmpty) {
      ref.read(chatProvider.notifier).addPluginDailyCards(cards);
      WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom());
    }
  }

  void _scrollToBottom({bool animate = true}) {
    if (!_scrollController.hasClients) return;
    // reverse=true: position 0.0 is the bottom (newest message).
    if (animate) {
      _scrollController.animateTo(
        0,
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeOut,
      );
    } else {
      _scrollController.jumpTo(0);
    }
  }

  Future<void> _sendText() async {
    final text = _textController.text.trim();
    if (text.isEmpty) return;
    if (text.length > AppConfig.maxTextLength) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.l10n.chatTooLong)),
      );
      return;
    }
    final inputType = _draft.takeInputType();
    _textController.clear();
    await ref.read(chatProvider.notifier).sendMessage(text, inputType: inputType);
    WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom());
  }

  // ---- 语音输入 ----

  void _onVoiceStart() {
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    unawaited(_tts.stop());
    _draft.start(_textController.text);
    unawaited(_voice.begin());
  }

  void _onVoiceState() {
    final voice = _voice.state.value;
    if (voice.phase != VoicePhase.idle) _setInputText(_draft.live(voice.text));
    if (mounted) setState(() {});
  }

  void _onVoiceOutcome(VoiceOutcome outcome) {
    if (Platform.isIOS) unawaited(_configureTtsAudioSession());
    if (!mounted) return;
    final l = context.l10n;
    switch (outcome) {
      case VoiceCommitted(:final text, :final hitLimit):
        _setInputText(_draft.commit(text));
        if (hitLimit) showVoiceMessage(context, _inputAreaKey, l.voiceErrorLimit);
      case VoiceEmpty():
        _setInputText(_draft.restore());
        showVoiceMessage(context, _inputAreaKey, l.voiceErrorEmpty);
      case VoiceCancelled():
        _setInputText(_draft.restore());
      case VoiceFailed(:final failure):
        _setInputText(_draft.restore());
        final msg = switch (failure) {
          VoiceFailure.permission => l.voiceErrorPermission,
          VoiceFailure.busy => l.voiceErrorBusy,
          VoiceFailure.idle => l.voiceErrorNoSound,
          VoiceFailure.unavailable => l.voiceErrorUnavailable,
        };
        showVoiceMessage(context, _inputAreaKey, msg);
    }
  }

  void _setInputText(String text) {
    _textController.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
  }

  // 切后台、来电、系统弹窗都会让应用离开前台：取消本次录音
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) unawaited(_voice.cancel());
  }

  Future<void> _speak(String text) async {
    await _tts.setLanguage(speechLocaleOf(AppLanguage.current));
    await _tts.speak(text);
  }

  void _toggleVoice() {
    setState(() => _voiceEnabled = !_voiceEnabled);
    if (!_voiceEnabled) _tts.stop();
    ref.read(authProvider.notifier).updateSettings({'voiceReplyEnabled': _voiceEnabled});
  }

  @override
  Widget build(BuildContext context) {
    final chatState = ref.watch(chatProvider);
    final c = context.colors;

    ref.listen(chatProvider, (prev, next) {
      final prevLast = prev?.messages.isNotEmpty == true ? prev!.messages.last.id : null;
      final nextLast = next.messages.isNotEmpty ? next.messages.last.id : null;
      if (nextLast != null && nextLast != prevLast) {
        WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom());
      }
      // 用 pendingSpeech 触发 TTS，确保播报的是刚收到的回复
      if (_historyLoaded && _voiceEnabled && next.pendingSpeech != null && next.pendingSpeech != prev?.pendingSpeech) {
        _speak(next.pendingSpeech!);
        ref.read(chatProvider.notifier).consumePendingSpeech();
      }
    });

    final user = ref.watch(authProvider).user;
    final billing = ref.watch(billingProvider);
    // Disable input only when balance is known to be 0 (null = still loading = allow)
    final isInputDisabled = billing != null && billing.balance == 0;
    return Scaffold(
      drawer: const PluginDrawer(),
      appBar: AppBar(
        leading: Builder(
          builder: (ctx) => IconButton(
            icon: const Icon(Icons.extension_outlined),
            onPressed: () => Scaffold.of(ctx).openDrawer(),
            tooltip: context.l10n.pluginsTitle,
          ),
        ),
        title: Row(
          children: [
            const AiAvatar(size: 36),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(assistantTitle(user, context.l10n), style: AppText.heading.copyWith(color: c.textPrimary)),
                Row(
                  children: [
                    Container(width: 6, height: 6, decoration: BoxDecoration(color: c.success, shape: BoxShape.circle)),
                    const SizedBox(width: 4),
                    Text(
                      chatState.headerStatusLabel(context.l10n.chatTitleStreaming, context.l10n.chatTitleIdle),
                      style: AppText.micro.copyWith(color: c.textWeak),
                    ),
                  ],
                ),
              ],
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: Icon(_voiceEnabled ? Icons.volume_up_rounded : Icons.volume_off_rounded,
                color: _voiceEnabled ? c.primary : c.textWeak),
            onPressed: _toggleVoice,
            tooltip: _voiceEnabled ? context.l10n.chatTtsOff : context.l10n.chatTtsOn,
          ),
        ],
      ),
      body: Column(
        children: [
          if (isInputDisabled || chatState.errorCode == 'insufficient_credits')
            _InsufficientCreditsBanner(
              onTap: () => context.push('/billing'),
            ),
          Expanded(
            child: _buildMessageList(chatState),
          ),
          _buildInputArea(chatState, isInputDisabled: isInputDisabled),
        ],
      ),
    );
  }

  Widget _buildMessageList(ChatState state) {
    final messages = state.messages;
    // reverse=true: index 0 = newest (visually at bottom).
    // Streaming bubble and loading spinner are prepended (index 0/1).
    // Load-more triggers when user scrolls to the visual top (pixels <= 60
    // in reverse means the old-messages end, i.e. maxScrollExtent end).
    final streamingCount = state.isStreaming ? 1 : 0;
    final itemCount = messages.length + streamingCount + (state.isLoading ? 1 : 0);
    return NotificationListener<ScrollNotification>(
      onNotification: (n) {
        if (n is ScrollEndNotification &&
            _scrollController.position.pixels >= _scrollController.position.maxScrollExtent - 60 &&
            state.hasMore &&
            !state.isLoading) {
          ref.read(chatProvider.notifier).loadHistory();
        }
        return false;
      },
      child: ListView.builder(
        controller: _scrollController,
        reverse: true,
        padding: const EdgeInsets.symmetric(vertical: 8),
        itemCount: itemCount,
        itemBuilder: (ctx, i) {
          // i=0 is the newest item (visually at bottom)
          if (state.isStreaming && i == 0) {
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
          final msgIndex = messages.length - 1 - (i - streamingCount);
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

  Widget _buildInputArea(ChatState state, {bool isInputDisabled = false}) {
    final c = context.colors;
    final voice = _voice.state.value;
    final recording = voice.phase != VoicePhase.idle;
    final pillBorder = OutlineInputBorder(
      borderRadius: AppRadius.full,
      borderSide: BorderSide(color: c.border),
    );
    return Container(
      key: _inputAreaKey,
      padding: EdgeInsets.only(
        left: 12,
        right: 12,
        bottom: MediaQuery.of(context).viewInsets.bottom + 12,
        top: 8,
      ),
      decoration: BoxDecoration(
        color: c.background,
        border: Border(top: BorderSide(color: c.border)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          VoiceStatusLine(state: voice),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              VoiceMicButton(
                recording: voice.phase == VoicePhase.recording,
                cancelArmed: voice.cancelArmed,
                busy: recording,
                disabled: isInputDisabled,
                onStart: _onVoiceStart,
                onEnd: _voice.end,
                onCancel: _voice.cancel,
                onCancelArmedChanged: _voice.setCancelArmed,
              ),
              Expanded(
                child: TextField(
                  controller: _textController,
                  enabled: !isInputDisabled,
                  readOnly: recording,
                  maxLines: 4,
                  minLines: 1,
                  decoration: InputDecoration(
                    hintText: isInputDisabled ? context.l10n.chatInputHintNoCredits : context.l10n.chatInputHint,
                    hintStyle: isInputDisabled ? AppText.body.copyWith(color: c.disabled) : null,
                    border: pillBorder,
                    enabledBorder: pillBorder,
                    disabledBorder: pillBorder,
                    focusedBorder: pillBorder.copyWith(borderSide: BorderSide(color: c.primary, width: 1.5)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    fillColor: isInputDisabled ? c.subtle : c.card,
                  ),
                  onSubmitted: isInputDisabled ? null : (_) => _sendText(),
                ),
              ),
              IconButton(
                icon: state.isStreaming
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Icon(Icons.send, color: isInputDisabled ? c.disabled : c.primary),
                onPressed: (state.isStreaming || isInputDisabled || recording) ? null : _sendText,
              ),
            ],
          ),
        ],
      ),
    );
  }

  String _todayStr() {
    final now = DateTime.now();
    return '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
  }
}

class _InsufficientCreditsBanner extends StatelessWidget {
  final VoidCallback onTap;
  const _InsufficientCreditsBanner({required this.onTap});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        color: c.warningSoft,
        child: Row(
          children: [
            Icon(Icons.warning_amber_rounded, color: c.warning, size: 18),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                context.l10n.chatNoCreditsBanner,
                style: AppText.caption.copyWith(color: c.textPrimary),
              ),
            ),
            Icon(Icons.chevron_right, color: c.textWeak, size: 18),
          ],
        ),
      ),
    );
  }
}
