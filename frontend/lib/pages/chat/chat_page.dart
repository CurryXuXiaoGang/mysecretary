import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:speech_to_text/speech_to_text.dart';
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
import 'greetings.dart';
import 'voice_locale.dart';
import 'widgets/message_bubble.dart';
import 'widgets/plugin_drawer.dart';
import '../../providers/plugins_provider.dart';
import '../../services/plugin_daily_cards.dart';

class ChatPage extends ConsumerStatefulWidget {
  const ChatPage({super.key});

  @override
  ConsumerState<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends ConsumerState<ChatPage> with WidgetsBindingObserver {
  final _scrollController = ScrollController();
  final _textController = TextEditingController();
  final _tts = FlutterTts();
  // speech_to_text（备用，部分设备可用）
  final _stt = SpeechToText();
  bool _sttAvailable = false;
  // 语音识别 channel（Android Intent / iOS SFSpeechRecognizer 均走此 channel）
  static const _speechChannel = MethodChannel('com.example.mysecretary/speech');
  // iOS 上用原生 SFSpeechRecognizer；Android 上用系统 Intent
  bool get _useNativeSpeech => Platform.isIOS;
  bool _isRecording = false;
  bool _voiceEnabled = true;
  bool _historyLoaded = false;
  bool _suppressLoadMore = false; // true when programmatically scrolling to bottom
  Timer? _recordTimer;
  int _recordSeconds = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _initTts();
    _initStt();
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
    _textController.dispose();
    _tts.stop();
    _stt.cancel();
    _recordTimer?.cancel();
    super.dispose();
  }

  Future<void> _initStt() async {
    _sttAvailable = await _stt.initialize(
      onError: (e) => debugPrint('STT error: $e'),
    );
    setState(() {});
  }

  Future<void> _initTts() async {
    await _tts.setLanguage(speechLocaleOf(AppLanguage.current));
    await _tts.setSpeechRate(0.55);
    await _tts.awaitSpeakCompletion(true);
    if (Platform.isIOS) {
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
    // user 可能还未加载，在 _onPageOpen 里再同步一次
    _voiceEnabled = ref.read(authProvider).user?.voiceReplyEnabled ?? true;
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
    _textController.clear();
    await ref.read(chatProvider.notifier).sendMessage(text);
    WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom());
  }

  // ---- 系统语音识别 ----

  // iOS：调用 SFSpeechRecognizer（原生实时识别，无弹窗，8秒静音自动结束）
  // Android：弹出系统 RecognizerIntent 对话框
  Future<void> _startStt() async {
    if (_useNativeSpeech) {
      // iOS：显示录音状态，调用原生识别
      setState(() { _isRecording = true; _recordSeconds = 0; });
      _recordTimer = Timer.periodic(const Duration(seconds: 1), (t) {
        setState(() => _recordSeconds++);
      });
      try {
        final text = await recognizeSpeech(
          _speechChannel,
          languageCode: AppLanguage.current,
          prompt: context.l10n.voicePrompt,
        );
        if (text.isNotEmpty && mounted) {
          ref.read(chatProvider.notifier).sendMessage(text, inputType: 2);
        }
      } on PlatformException catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(voiceErrorMessage(context.l10n, e))),
          );
        }
      } finally {
        _recordTimer?.cancel();
        if (mounted) setState(() { _isRecording = false; _recordSeconds = 0; });
      }
    } else {
      // Android：弹出系统对话框
      try {
        final text = await recognizeSpeech(
          _speechChannel,
          languageCode: AppLanguage.current,
          prompt: context.l10n.voicePrompt,
        );
        if (text.isNotEmpty && mounted) {
          ref.read(chatProvider.notifier).sendMessage(text, inputType: 2);
        }
      } on PlatformException catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(voiceErrorMessage(context.l10n, e))),
          );
        }
      }
    }
  }

  // iOS 原生识别：用户主动停止时提前结束（8秒内）
  Future<void> _stopStt() async {
    if (_useNativeSpeech) {
      await _speechChannel.invokeMethod('stopSpeech');
    }
    // Android Intent 模式无需操作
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
            const AiAvatar(size: 36, fontSize: 20),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(context.l10n.appName, style: AppText.heading.copyWith(color: c.textPrimary)),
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
    final pillBorder = OutlineInputBorder(
      borderRadius: AppRadius.full,
      borderSide: BorderSide(color: c.border),
    );
    return Container(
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
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          // 语音输入入口
          if (_useNativeSpeech)
            // iOS：按下说话，松开发送
            Listener(
              onPointerDown: isInputDisabled ? null : (_) { _startStt(); },
              onPointerUp: isInputDisabled ? null : (_) { _stopStt(); },
              onPointerCancel: isInputDisabled ? null : (_) { _stopStt(); },
              child: Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: _isRecording ? c.primary : Colors.transparent,
                ),
                child: Icon(
                  _isRecording ? Icons.mic : Icons.mic_none,
                  color: isInputDisabled ? c.disabled : (_isRecording ? c.onPrimary : c.textSecondary),
                ),
              ),
            )
          else
            Tooltip(
              message: context.l10n.chatAndroidMicTooltip,
              child: IconButton(
                icon: Icon(Icons.mic_none, color: isInputDisabled ? c.disabled : c.textSecondary),
                onPressed: isInputDisabled ? null : () => ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(context.l10n.chatAndroidMicHint),
                    duration: const Duration(seconds: 3),
                  ),
                ),
              ),
            ),
          Expanded(
            child: (_useNativeSpeech && _isRecording)
                ? Container(
                    height: 48,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: c.primarySoft,
                      borderRadius: AppRadius.full,
                      border: Border.all(color: c.primary.withValues(alpha: 0.4)),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: c.primary)),
                        const SizedBox(width: 8),
                        Text(context.l10n.chatReleaseToSend(_recordSeconds), style: AppText.body.copyWith(color: c.primary)),
                      ],
                    ),
                  )
                : TextField(
                    controller: _textController,
                    enabled: !isInputDisabled,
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
            onPressed: (state.isStreaming || isInputDisabled) ? null : _sendText,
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
