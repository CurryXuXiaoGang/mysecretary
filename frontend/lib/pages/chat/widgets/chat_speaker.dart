import 'dart:async';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/app_language.dart';
import '../../../providers/chat_provider.dart';
import '../../../providers/voice_reply_provider.dart';
import '../../../services/analytics/usage.dart';
import '../../../services/analytics/usage_events.dart';
import '../../../services/speech_output.dart';
import '../voice_locale.dart';

// 没有界面的宿主：把助手刚说完的话读出来。聊天页，和日历页、详情页、复盘页的聊天框各放一个。
// 详情页压在日历页上时两个都在组件树里，只有「当前可见」的那个出声并取走待朗读文字，所以一条回复只读一遍
class ChatSpeaker extends ConsumerStatefulWidget {
  const ChatSpeaker({super.key, required this.child, this.warmUp = false});

  final Widget child;
  // 聊天页一打开就把朗读引擎准备好（设语言、语速、iOS 音频会话），第一条回复不用再等
  final bool warmUp;

  @override
  ConsumerState<ChatSpeaker> createState() => _ChatSpeakerState();
}

class _ChatSpeakerState extends ConsumerState<ChatSpeaker> {
  late final SpeechOutput _speech;
  bool _visible = true;

  @override
  void initState() {
    super.initState();
    // 必须在这里取：dispose 里再 ref.read 会报「组件已销毁」
    _speech = ref.read(speechOutputProvider);
    if (widget.warmUp) unawaited(_guard(() => _speech.prepare(speechLocaleOf(AppLanguage.current))));
  }

  @override
  void dispose() {
    unawaited(_guard(_speech.stop));
    super.dispose();
  }

  Future<void> _guard(Future<void> Function() action) async {
    try {
      await action();
    } catch (e) {
      debugPrint('朗读出错: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    // 被上层不透明的页面盖住时，TickerMode 会变成 false
    _visible = TickerMode.valuesOf(context).enabled;
    ref.listen<String?>(chatProvider.select((s) => s.pendingSpeech), (prev, next) {
      if (next == null || next == prev) return;
      if (!_visible || !ref.read(voiceReplyProvider)) return;
      ref.read(chatProvider.notifier).consumePendingSpeech();
      Usage.record(UsageEvent.replySpoken);
      unawaited(_guard(() => _speech.speak(next, speechLocaleOf(AppLanguage.current))));
    });
    ref.listen<bool>(voiceReplyProvider, (prev, next) {
      if (!next) unawaited(_guard(_speech.stop));
    });
    return widget.child;
  }
}
