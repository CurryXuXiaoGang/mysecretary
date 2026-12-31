import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../copy_hint.dart' show PrefsLoader;

/// 「已经知道上滑、下滑手势」的本机标记。提示过一次、或用户自己用过手势，都记上。
const voiceGestureHintDoneKey = 'voice_gesture_hint_done';

/// 这台设备是不是还该提示一次。读标记失败时按「不提示」处理。
Future<bool> shouldShowVoiceGestureHint({PrefsLoader prefs = SharedPreferences.getInstance}) async {
  try {
    return (await prefs()).getBool(voiceGestureHintDoneKey) != true;
  } catch (e) {
    debugPrint('读取语音手势提示标记出错: $e');
    return false;
  }
}

/// 记为已提示。写失败不往外抛，不影响语音输入。
Future<void> markVoiceGestureHintDone({PrefsLoader prefs = SharedPreferences.getInstance}) async {
  try {
    await (await prefs()).setBool(voiceGestureHintDoneKey, true);
  } catch (e) {
    debugPrint('写入语音手势提示标记出错: $e');
  }
}
