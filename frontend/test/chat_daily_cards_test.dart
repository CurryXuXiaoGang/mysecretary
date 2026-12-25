import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/plugin_daily_cards.dart';

PluginCardRecord _card({String pluginId = 'ai-news'}) => PluginCardRecord(
  pluginId: pluginId,
  pluginName: '每日AI新闻',
  card: PluginChatCard(title: null, blocks: []),
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('PluginDailyCardsLoader', () {
    /// 画出来的卡片都记在这里
    final shown = <PluginCardRecord>[];
    bool show(List<PluginCardRecord> cards) {
      shown.addAll(cards);
      return true;
    }
    setUp(shown.clear);

    test('今天已显示过：不调用 fetch，也不画', () async {
      SharedPreferences.setMockInitialValues({
        PluginDailyCardsLoader.keyFor('2026-12-20'): true,
      });
      var fetchCalls = 0;
      final loader = PluginDailyCardsLoader(
        fetch: () async { fetchCalls++; return [_card()]; },
        prefs: SharedPreferences.getInstance,
        today: () => '2026-12-20',
      );

      await loader.loadIfDue(show);

      expect(shown, isEmpty);
      expect(fetchCalls, 0);
    });

    test('今天未显示，请求成功有卡片：画出来并记为已显示', () async {
      SharedPreferences.setMockInitialValues({});
      final loader = PluginDailyCardsLoader(
        fetch: () async => [_card()],
        prefs: SharedPreferences.getInstance,
        today: () => '2026-12-20',
      );

      await loader.loadIfDue(show);

      expect(shown, hasLength(1));
      final sp = await SharedPreferences.getInstance();
      expect(sp.getBool(PluginDailyCardsLoader.keyFor('2026-12-20')), isTrue);
    });

    test('取的时候用户切走了、没画出来：不记为已显示，切回来还看得到', () async {
      SharedPreferences.setMockInitialValues({});
      final loader = PluginDailyCardsLoader(
        fetch: () async => [_card()],
        prefs: SharedPreferences.getInstance,
        today: () => '2026-12-20',
      );

      await loader.loadIfDue((_) => false);
      final sp = await SharedPreferences.getInstance();
      expect(sp.getBool(PluginDailyCardsLoader.keyFor('2026-12-20')), isNull);

      await loader.loadIfDue(show);
      expect(shown, hasLength(1));
    });

    test('两次同时在取：只画一次', () async {
      SharedPreferences.setMockInitialValues({});
      final loader = PluginDailyCardsLoader(
        fetch: () => Future.delayed(const Duration(milliseconds: 5), () => [_card()]),
        prefs: SharedPreferences.getInstance,
        today: () => '2026-12-20',
      );

      await Future.wait([loader.loadIfDue(show), loader.loadIfDue(show)]);
      expect(shown, hasLength(1));
    });

    test('请求失败：什么都不画，不记为已显示', () async {
      SharedPreferences.setMockInitialValues({});
      final loader = PluginDailyCardsLoader(
        fetch: () async => throw Exception('网络错误'),
        prefs: SharedPreferences.getInstance,
        today: () => '2026-12-20',
      );

      await loader.loadIfDue(show);

      expect(shown, isEmpty);
      final sp = await SharedPreferences.getInstance();
      expect(sp.getBool(PluginDailyCardsLoader.keyFor('2026-12-20')), isNull);
    });

    test('请求返回空列表：不记为已显示，下次仍然请求', () async {
      SharedPreferences.setMockInitialValues({});
      var calls = 0;
      final loader = PluginDailyCardsLoader(
        fetch: () async { calls++; return []; },
        prefs: SharedPreferences.getInstance,
        today: () => '2026-12-20',
      );

      await loader.loadIfDue(show);
      await loader.loadIfDue(show);

      expect(calls, 2);
      final sp = await SharedPreferences.getInstance();
      expect(sp.getBool(PluginDailyCardsLoader.keyFor('2026-12-20')), isNull);
    });

    test('keyFor：格式为 plugin_daily_cards_<date>', () {
      expect(PluginDailyCardsLoader.keyFor('2026-12-20'), 'plugin_daily_cards_2026-12-20');
    });
  });

  group('ChatNotifier.addPluginDailyCards', () {
    test('每张卡片各一条本地消息：role=2、content 为空、isPluginDailyCard 为真', () {
      final notifier = ChatNotifier();
      final card1 = _card(pluginId: 'ai-news');
      final card2 = _card(pluginId: 'feishu');

      notifier.addPluginDailyCards([card1, card2]);

      expect(notifier.state.messages.length, 2);
      final m1 = notifier.state.messages[0];
      final m2 = notifier.state.messages[1];
      expect(m1.role, 2);
      expect(m1.content, '');
      expect(m1.isPluginDailyCard, isTrue);
      expect(m1.pluginCards, [card1]);
      expect(m2.pluginCards, [card2]);
    });

    test('addPluginDailyCards 不设置 pendingSpeech，TTS 不会播报', () {
      final notifier = ChatNotifier();
      notifier.addPluginDailyCards([_card()]);
      expect(notifier.state.pendingSpeech, isNull);
    });

    test('空列表：消息列表不变', () {
      final notifier = ChatNotifier();
      notifier.addPluginDailyCards([]);
      expect(notifier.state.messages, isEmpty);
    });
  });
}
