import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../services/voice/voice_draft.dart';
import 'auth_provider.dart';

/// 输入框里还没发出去的字，和它是不是说话说出来的
class ChatDraft {
  String text = '';
  final voice = VoiceDraft();
}

/// 聊天页和日历页共用的那份。切标签时页面会销毁，放在这里才留得住；关掉 App 就没了
final chatDraftProvider = Provider<ChatDraft>((ref) {
  ref.watch(authProvider.select((s) => s.user?.id)); // 换了人就清掉
  return ChatDraft();
});
