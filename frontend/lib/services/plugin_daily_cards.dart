import 'package:shared_preferences/shared_preferences.dart';
import '../models/plugin_page.dart';

/// 每日插件卡片加载器。
/// 同一台设备同一天成功显示过后不再重复请求；请求失败不记为已显示。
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

  /// 今天已显示过返回 []；请求失败返回 [] 且不记；拿到至少一张才记为已显示。
  Future<List<PluginCardRecord>> loadIfDue() async {
    final date = today();
    final key = keyFor(date);
    final sp = await prefs();
    if (sp.getBool(key) == true) return [];
    try {
      final cards = await fetch();
      if (cards.isNotEmpty) {
        await sp.setBool(key, true);
      }
      return cards;
    } catch (_) {
      return [];
    }
  }
}
