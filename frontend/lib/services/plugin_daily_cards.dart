import 'package:shared_preferences/shared_preferences.dart';
import '../models/plugin_page.dart';

/// 每日插件卡片加载器。
/// 同一台设备同一天显示过后不再重复请求；请求失败、取回来却没画出来的都不算显示过。
class PluginDailyCardsLoader {
  final Future<List<PluginCardRecord>> Function() fetch;
  final Future<SharedPreferences> Function() prefs;
  final String Function() today;

  PluginDailyCardsLoader({
    required this.fetch,
    required this.prefs,
    required this.today,
  });

  static String keyFor(String date) => 'plugin_daily_cards_$date';

  /// 今天还没显示过就去取，拿到至少一张就交给 [show] 画。show 返回真（画出来了）才记为已显示：
  /// 取的时候用户切走了页面，这次没画成，切回来还要看得到
  Future<void> loadIfDue(bool Function(List<PluginCardRecord> cards) show) async {
    final date = today();
    final key = keyFor(date);
    final sp = await prefs();
    if (sp.getBool(key) == true) return;
    final List<PluginCardRecord> cards;
    try {
      cards = await fetch();
    } catch (_) {
      return; // 取不到就下次打开聊天页再试
    }
    // 切走又切回来时可能有两次同时在取，另一次已经画了就不再画
    if (cards.isEmpty || sp.getBool(key) == true) return;
    if (show(cards)) await sp.setBool(key, true);
  }
}
