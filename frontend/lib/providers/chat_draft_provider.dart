import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../services/voice/voice_draft.dart';
import 'auth_provider.dart';

/// 输入框里还没发出去的字，和它是不是说话说出来的
class ChatDraft {
  ChatDraft({VoiceDraft? voice}) : voice = voice ?? VoiceDraft();

  String text = '';
  final VoiceDraft voice;

  /// 接上一句，给出新的一份：写到一半的字留着，这句另起一行；已经有一行就是这句的不再加
  ChatDraft withLine(String line) {
    final written = text.trimRight();
    return ChatDraft(voice: voice)
      ..text = written.split('\n').contains(line) ? written : [if (written.isNotEmpty) written, line].join('\n');
  }
}

/// 聊天页和日历页共用的那份。切标签时页面会销毁，放在这里才留得住；关掉 App 就没了。
/// 要从别的页面往里写字的，换上新的一份：正开着的输入框认的是换没换，直接改里面的字它不知道
final chatDraftProvider = StateProvider<ChatDraft>((ref) {
  ref.watch(authProvider.select((s) => s.user?.id)); // 换了人就清掉
  return ChatDraft();
});
