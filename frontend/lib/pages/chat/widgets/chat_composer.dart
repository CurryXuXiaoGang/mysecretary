import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../services/analytics/usage.dart';
import '../../../services/analytics/usage_events.dart';
import '../../../services/api_service.dart';
import '../../../config/app_config.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/chat_context.dart';
import '../../../providers/billing_provider.dart';
import '../../../providers/chat_draft_provider.dart';
import '../../../providers/chat_provider.dart';
import '../../../services/speech_output.dart';
import '../../../services/voice/audio_capture.dart';
import '../../../services/voice/voice_connection.dart';
import '../../../services/voice/voice_gesture_hint.dart';
import '../../../services/voice/voice_input_controller.dart';
import '../../../services/voice/voice_protocol.dart';
import '../../../services/voice/voice_tokens.dart';
import '../../../theme/app_theme.dart';
import 'voice_message.dart';
import 'voice_mic_button.dart';
import 'voice_status_line.dart';

// 已知点数用完了才停用输入框、出横幅（null 表示还没取到，允许发送）。退过款的余额可能是负的
bool outOfCreditsOf(WidgetRef ref) {
  final billing = ref.watch(billingProvider);
  return billing != null && billing.balance <= 0;
}

// 底部输入条：麦克风键（按住说话）、文字框、发送键。聊天页和日历页、详情页、复盘页的聊天框共用同一个，
// 所以语音输入、字数限制、余额不足时的禁用都和聊天页完全一致
class ChatComposer extends ConsumerStatefulWidget {
  const ChatComposer({
    super.key,
    this.contextBuilder,
    this.hintText,
    this.onSend,
    this.voiceFactory,
    this.entry = 'chat',
    this.keepsDraft = false,
  });

  // 发送那一刻调用，返回用户此刻正在看的日期、任务或月份；聊天页不传
  final ChatContext? Function()? contextBuilder;
  // 占位文字；不传就用聊天页的「有什么想安排的…」
  final String? hintText;
  // 点击发送、消息已经交给聊天状态之后调用（聊天页用它滚到底，聊天框用它展开面板）
  final VoidCallback? onSend;
  // 这个输入条在哪里，见 ApiService.sendMessage
  final String entry;
  // 写到一半切走，回来字还在：聊天页和日历页共用一份。别的页面是针对某一条说的，不带
  final bool keepsDraft;
  // 测试用：换成用假的录音和连接搭出来的语音控制器
  final VoiceInputController Function()? voiceFactory;

  @override
  ConsumerState<ChatComposer> createState() => _ChatComposerState();
}

class _ChatComposerState extends ConsumerState<ChatComposer> with WidgetsBindingObserver {
  late ChatDraft _draft = widget.keepsDraft ? ref.read(chatDraftProvider) : ChatDraft();
  late final _textController = TextEditingController(text: _draft.text);
  final _inputScrollController = ScrollController();
  final _inputAreaKey = GlobalKey();
  final _inputFocus = FocusNode();
  bool _clearShown = false; // 上一次画出来的清除按钮在不在
  late final VoiceInputController _voice;
  StreamSubscription<VoiceOutcome>? _voiceOutcomes;
  int _voiceSeconds = 0; // 这一次说了几秒；出结果时控制器已经清零，所以自己记着

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _voice = widget.voiceFactory?.call() ??
        VoiceInputController(
          capture: RecordAudioCapture(),
          connector: WebSocketVoiceConnector(voiceSocketUri(AppConfig.apiBaseUrl), testMode: ApiService().isTestMode),
          tokens: ApiVoiceTokens(),
        );
    _voice.state.addListener(_onVoiceState);
    _voiceOutcomes = _voice.outcomes.listen(_onVoiceOutcome);
    _textController.addListener(() {
      _draft.text = _textController.text;
      _draft.voice.onTextChanged(_textController.text);
      if (_draft.voice.canClear(_textController.text) != _clearShown && mounted) setState(() {});
    });
    if (_draft.text.isNotEmpty) _setInputText(_draft.text); // 上次写的可能不止四行：看得到最后一行
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _voice.state.removeListener(_onVoiceState);
    _voiceOutcomes?.cancel();
    if (_voice.state.value.phase != VoicePhase.idle) _recordVoice('cancelled');
    _voice.dispose();
    unawaited(_voice.capture.dispose());
    _textController.dispose();
    _inputScrollController.dispose();
    _inputFocus.dispose();
    super.dispose();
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
    final inputType = _draft.voice.takeInputType();
    _textController.clear();
    final sending = ref
        .read(chatProvider.notifier)
        .sendMessage(text, inputType: inputType, context: widget.contextBuilder?.call(), entry: widget.entry);
    widget.onSend?.call();
    await sending;
  }

  // ---- 语音输入 ----

  void _onVoiceStart() {
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    unawaited(ref.read(speechOutputProvider).stop());
    _draft.voice.start(_textController.text);
    unawaited(_voice.begin());
  }

  void _onVoiceState() {
    final voice = _voice.state.value;
    if (voice.phase != VoicePhase.idle) {
      _voiceSeconds = voice.seconds;
      _setInputText(_draft.voice.live(voice.text));
      // 还没说完，这时切走和取消一样，不留半句。上滑后在等结果的除外：人已经说完了，
      // 页面没了不发送，但收到的字留在草稿里
      _draft.text = voice.phase == VoicePhase.finishing && voice.release == VoiceRelease.send && voice.text.isNotEmpty
          ? _draft.voice.commit(voice.text)
          : _draft.voice.restore();
    }
    if (mounted) setState(() {});
  }

  void _recordVoice(String result) =>
      Usage.record(UsageEvent.voiceInput, {'result': result, 'duration_s': _voiceSeconds});

  void _onVoiceOutcome(VoiceOutcome outcome) {
    _recordVoice(switch (outcome) {
      VoiceCommitted() => 'filled',
      VoiceCancelled() => 'cancelled',
      VoiceEmpty() || VoiceFailed() => 'failed',
    });
    unawaited(ref.read(speechOutputProvider).reconfigureAudioSession());
    if (!mounted) return;
    final l = context.l10n;
    switch (outcome) {
      case VoiceCommitted():
        _onCommitted(outcome);
      case VoiceEmpty():
        _setInputText(_draft.voice.restore());
        showVoiceMessage(context, _inputAreaKey, l.voiceErrorEmpty);
      case VoiceCancelled():
        _setInputText(_draft.voice.restore());
      case VoiceFailed(:final failure):
        _setInputText(_draft.voice.restore());
        final msg = switch (failure) {
          VoiceFailure.permission => l.voiceErrorPermission,
          VoiceFailure.busy => l.voiceErrorBusy,
          VoiceFailure.idle => l.voiceErrorNoSound,
          VoiceFailure.unavailable => l.voiceErrorUnavailable,
        };
        showVoiceMessage(context, _inputAreaKey, msg);
    }
    _draft.text = _textController.text; // 和最后一次实时识别的一样时，输入框不会通知有变化
  }

  // 识别结果先写进框里，再按松手时的方向处理
  void _onCommitted(VoiceCommitted outcome) {
    final l = context.l10n;
    _setInputText(_draft.voice.commit(outcome.text));
    if (outcome.hitLimit) {
      showVoiceMessage(context, _inputAreaKey, l.voiceErrorLimit);
      return;
    }
    if (outcome.release == VoiceRelease.fill) {
      unawaited(_showGestureHintOnce());
      return;
    }
    unawaited(markVoiceGestureHintDone());
    if (outcome.release == VoiceRelease.edit) {
      _openKeyboard();
    } else if (!_onTopPage()) {
      // 等结果的时候切到或打开了别的页面：不发送，字留着。切标签的过渡动画里旧输入框还活着，
      // 这时发出去，新页面从草稿里读到的同一句话会再发一遍
    } else if (!outcome.complete) {
      showVoiceMessage(context, _inputAreaKey, l.voiceSendIncomplete);
    } else if (ref.read(chatProvider).isStreaming) {
      // 回复中调 sendMessage 会直接返回，而框已经清空，话就丢了
      showVoiceMessage(context, _inputAreaKey, l.voiceSendBusy);
    } else if ((ref.read(billingProvider)?.balance ?? 1) > 0) {
      unawaited(_sendText());
    }
  }

  // 用户眼前是不是这个页面。聊天、日历在外壳自己的 Navigator 里，盖在外壳上面的页面要往外一层层看
  bool _onTopPage() {
    ModalRoute<Object?>? route = ModalRoute.of(context);
    while (route != null) {
      if (!route.isCurrent) return false;
      final navigator = route.navigator;
      route = navigator == null ? null : ModalRoute.of(navigator.context);
    }
    return true;
  }

  // 下一帧输入框才解除只读。框原来就有焦点时 requestFocus 不会弹键盘，所以找到 EditableText 直接要键盘
  void _openKeyboard() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      // 等结果的时候已经去了别的页面：不把键盘弹到那边
      if (!mounted || !_onTopPage()) return;
      _inputFocus.context?.findAncestorStateOfType<EditableTextState>()?.requestKeyboard();
    });
    WidgetsBinding.instance.scheduleFrame();
  }

  Future<void> _showGestureHintOnce() async {
    if (!await shouldShowVoiceGestureHint()) return;
    await markVoiceGestureHintDone();
    if (!mounted) return;
    showVoiceMessage(context, _inputAreaKey, context.l10n.voiceGestureHint, duration: const Duration(seconds: 5));
  }

  // 程序写进去的文字，输入框不会自己滚过去（获得焦点、用户打字时才会），所以写完要手动滚到最后一行。
  // 等这一帧排完版才知道新的最底在哪；识别结果变得很快，直接跳过去，不做动画
  void _setInputText(String text) {
    _textController.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_inputScrollController.hasClients) return;
      _inputScrollController.jumpTo(_inputScrollController.position.maxScrollExtent);
    });
  }

  // 切后台、来电、系统弹窗都会让应用离开前台：取消本次录音
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) unawaited(_voice.cancel());
  }

  @override
  Widget build(BuildContext context) {
    // 正开着时换了一份：换了账户的是空的，在别的页面点了「开始练」的接上了一句
    if (widget.keepsDraft) {
      ref.listen<ChatDraft>(chatDraftProvider, (_, next) {
        _draft = next;
        _setInputText(next.text);
      });
    }
    final c = context.colors;
    final l = context.l10n;
    final voice = _voice.state.value;
    final recording = voice.phase != VoicePhase.idle;
    final isStreaming = ref.watch(chatProvider.select((s) => s.isStreaming));
    final isInputDisabled = outOfCreditsOf(ref);
    _clearShown = _draft.voice.canClear(_textController.text);
    final pillBorder = OutlineInputBorder(
      borderRadius: AppRadius.full,
      borderSide: BorderSide(color: c.border),
    );
    // 整条都算输入框的一部分：点发送、按住说话时键盘不收
    return TextFieldTapRegion(child: Container(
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
                release: voice.release,
                busy: recording,
                disabled: isInputDisabled,
                onStart: _onVoiceStart,
                onEnd: _voice.end,
                onCancel: _voice.cancel,
                onReleaseChanged: _voice.setRelease,
              ),
              Expanded(
                child: TextField(
                  key: const Key('chat-input'),
                  controller: _textController,
                  scrollController: _inputScrollController,
                  focusNode: _inputFocus,
                  enabled: !isInputDisabled,
                  readOnly: recording,
                  // 点外面、翻对话时收起键盘：iPhone 的键盘没有收起键，会一直挡着底下的标签
                  onTapOutside: (_) => FocusManager.instance.primaryFocus?.unfocus(),
                  maxLines: 4,
                  minLines: 1,
                  decoration: InputDecoration(
                    hintText: isInputDisabled ? l.chatInputHintNoCredits : (widget.hintText ?? l.chatInputHint),
                    hintStyle: isInputDisabled ? AppText.body.copyWith(color: c.disabled) : null,
                    border: pillBorder,
                    enabledBorder: pillBorder,
                    disabledBorder: pillBorder,
                    focusedBorder: pillBorder.copyWith(borderSide: BorderSide(color: c.primary, width: 1.5)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    fillColor: isInputDisabled ? c.subtle : c.card,
                    suffixIconConstraints: const BoxConstraints.tightFor(width: 40, height: 40),
                    suffixIcon: !recording && !isInputDisabled && _clearShown
                        ? IconButton(
                            key: const Key('voice-clear'),
                            tooltip: l.voiceClear,
                            padding: EdgeInsets.zero,
                            icon: Icon(Icons.close, size: 20, color: c.textSecondary),
                            onPressed: () => _setInputText(_draft.voice.clear()),
                          )
                        : null,
                  ),
                  onSubmitted: isInputDisabled ? null : (_) => _sendText(),
                ),
              ),
              IconButton(
                key: const Key('chat-send'),
                tooltip: l.chatSend,
                icon: isStreaming
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Icon(Icons.send, color: isInputDisabled ? c.disabled : c.primary),
                onPressed: (isStreaming || isInputDisabled || recording) ? null : _sendText,
              ),
            ],
          ),
        ],
      ),
    ));
  }
}
