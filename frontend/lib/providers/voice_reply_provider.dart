import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'auth_provider.dart';

// 「语音回复」开关：聊天页的喇叭和日历页、详情页、复盘页聊天面板里的喇叭是同一个设置。
// 点击后立刻生效，再保存到服务端，没存上就翻回来；服务端的用户资料变了（登录、别处修改）会同步过来
class VoiceReplyNotifier extends StateNotifier<bool> {
  VoiceReplyNotifier(this._ref) : super(_ref.read(authProvider).user?.voiceReplyEnabled ?? true) {
    _ref.listen<bool?>(authProvider.select((s) => s.user?.voiceReplyEnabled), (_, next) {
      if (next != null) state = next;
    });
  }

  final Ref _ref;

  Future<void> toggle() async {
    final next = !state;
    state = next;
    try {
      await _ref.read(authProvider.notifier).updateSettings({'voiceReplyEnabled': next});
    } catch (e) {
      debugPrint('语音回复的开关没存上: $e');
      if (mounted) state = _ref.read(authProvider).user?.voiceReplyEnabled ?? true;
    }
  }
}

final voiceReplyProvider = StateNotifierProvider<VoiceReplyNotifier, bool>((ref) => VoiceReplyNotifier(ref));
