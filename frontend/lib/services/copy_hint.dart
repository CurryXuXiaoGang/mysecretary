import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// 「已经提示过长按可以复制」的本机标记。提示过一次、或用户自己长按弹出过复制菜单，都记为已提示。
const copyHintDoneKey = 'copy_hint_done';

typedef PrefsLoader = Future<SharedPreferences> Function();

/// 这台设备是不是还该提示一次。读标记失败时按「不提示」处理，宁可不弹。
Future<bool> shouldShowCopyHint({PrefsLoader prefs = SharedPreferences.getInstance}) async {
  try {
    return (await prefs()).getBool(copyHintDoneKey) != true;
  } catch (e) {
    debugPrint('读取复制提示标记出错: $e');
    return false;
  }
}

/// 记为已提示。写失败不往外抛，不影响复制本身。
Future<void> markCopyHintDone({PrefsLoader prefs = SharedPreferences.getInstance}) async {
  try {
    await (await prefs()).setBool(copyHintDoneKey, true);
  } catch (e) {
    debugPrint('写入复制提示标记出错: $e');
  }
}
