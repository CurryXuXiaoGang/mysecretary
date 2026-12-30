import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/providers/chat_merge.dart';

// 和网页 web/src/chat/chat.test.ts 的「mergeLatest」一一对应，改一边要改另一边
void main() {
  DateTime at(int minute) => DateTime.utc(2026, 12, 24, 0, minute).toLocal();
  ChatMessage rec(String id, String content, int minute, {int role = 1}) => ChatMessage(
        id: id, userId: 'u', role: role, content: content, inputType: 1,
        isProactiveGreeting: false, countedInQuota: false, createdAt: at(minute),
      );
  ChatMessage mine(String id, String content, int minute, {int role = 1, bool greeting = false, bool card = false, bool asked = false}) => ChatMessage(
        id: '${asked ? 'local_asked_' : 'local_'}$id', userId: '', role: role, content: content, inputType: 1,
        isProactiveGreeting: greeting, isPluginDailyCard: card, countedInQuota: false, createdAt: at(minute),
      );
  List<String> order(List<ChatMessage> prev, List<ChatMessage> page, {bool initial = false}) =>
      [for (final m in mergeLatest(prev, page, initial: initial).messages) m.id];
  final s1 = rec('s1', '旧', 0, role: 2);

  test('发送失败后同样的话重发：成功的那条认领服务端记录', () {
    final prev = [s1, mine('1', 'q', 1), mine('2', 'q', 2), mine('3', 'r', 2, role: 2)];
    expect(order(prev, [s1, rec('s2', 'q', 2), rec('s3', 'r', 2, role: 2)]), ['s1', 'local_1', 's2', 's3']);
  });
  test('前一条已存库、后一条没发出去：后一条排在后面', () {
    expect(order([s1, mine('1', 'q1', 1), mine('2', 'q2', 2)], [s1, rec('s2', 'q1', 1)]), ['s1', 's2', 'local_2']);
  });
  test('这一页不满 20 条就是全部：在别处清掉的跟着去掉，还没存进服务端的留着；满一页的，更早的留着', () {
    final prev = [s1, rec('s2', '早就说过', 1), mine('1', '没发出去', 2)];
    expect(order(prev, []), ['local_1']);
    expect(order(prev, [rec('s9', '清空以后说的', 5)]), ['local_1', 's9']);
    expect(mergeLatest(prev, [], initial: false).reset, isTrue);
    final page = [for (var i = 0; i < 20; i++) rec('p$i', 'p$i', 10 + i)];
    expect(order([s1, page[0]], page).first, 's1');
    expect(mergeLatest([s1, page[0]], page, initial: false).reset, isFalse);
  });
  test('两边接不上（离开时来了 20 条以上）：旧的整段不要，本机的放最前', () {
    final page = [for (var i = 0; i < 20; i++) rec('p$i', 'p$i', 10 + i)];
    expect(order([s1, mine('1', '没发出去', 2)], page).take(2), ['local_1', 'p0']);
    expect(mergeLatest([s1], page, initial: false).reset, isTrue);
  });
  test('中间的几条在别处清掉了：本机的还是原来的先后，跟着前面还在的那条', () {
    final hi = mine('hi', '早上好', 0, role: 2, greeting: true), s2 = rec('s2', 'q', 1), s3 = rec('s3', 'q3', 3);
    expect(order([hi, s1, mine('1', '没发出去', 1)], []), ['local_hi', 'local_1']);
    expect(order([hi, s1, s2, mine('1', '没发出去', 2), s3, mine('2', '也没发出去', 4)], [s1, s3]), ['local_hi', 's1', 'local_1', 's3', 'local_2']);
  });
  test('早于本机消息的同内容记录不能认领它（容许几分钟时钟偏差）', () {
    expect(order([mine('1', 'q', 60)], [rec('s0', 'q', 0)], initial: true), ['s0', 'local_1']);
    expect(order([mine('1', 'q', 62)], [rec('s2', 'q', 60)], initial: true), ['s2']);
  });
  test('记录还没取回来就说了话、出了问候：取回来的排在前面', () {
    expect(order([mine('hi', '早上好', 1, role: 2, greeting: true), mine('1', 'q', 2)], [s1], initial: true), ['s1', 'local_hi', 'local_1']);
    expect(order([mine('hi', '早上好', 1, role: 2, greeting: true), mine('1', 'q', 2)], [s1, rec('s2', 'q', 2)], initial: true), ['s1', 'local_hi', 's2']);
  });
  test('同一秒存的几条：照服务端给的先后，不打乱', () {
    final page = [for (var i = 0; i < 40; i++) rec('p$i', 'p$i', 10)];
    expect(order([], page), [for (var i = 0; i < 40; i++) 'p$i']);
  });

  group('插件问的那句，跟着它下面的回答走', () {
    final prev = [s1, mine('1', '体重多少？', 1, role: 2, asked: true), mine('2', '62.4', 1)];
    test('回答存好了：换成服务端存的那句。插件刚改了话、刚卸载的，按服务端的来', () {
      final saved = rec('s3', '62.4', 1), reply = rec('s4', '记好了', 2, role: 2);
      expect(order(prev, [s1, rec('s2', '体重多少？', 1, role: 2), saved, reply]), ['s1', 's2', 's3', 's4']);
      expect(order(prev, [s1, rec('s2', '今天称了吗？', 1, role: 2), saved, reply]), ['s1', 's2', 's3', 's4']);
      expect(order(prev, [s1, saved, reply]), ['s1', 's3', 's4']);
    });
    test('昨天的回答没发出去，今天又回了：昨天的两句还在原处，不插到今天的中间', () {
      final page = [s1, rec('s2', '体重多少？', 60, role: 2), rec('s3', '63', 60), rec('s4', '记好了', 61, role: 2)];
      expect(order(prev, page), ['s1', 'local_asked_1', 'local_2', 's2', 's3', 's4']);
    });
  });

  group('每日卡片上面的问题，回答晚到', () {
    final q = rec('s2', 'q', 1), a = rec('s3', 'a', 3, role: 2), card = mine('card', '', 2, role: 2, card: true);
    test('卡片让到回答后面，问题是刚存进去的也一样', () {
      expect(order([s1, q, card], [s1, q, a]), ['s1', 's2', 's3', 'local_card']);
      expect(order([s1, mine('1', 'q', 1), card], [s1, q, a]), ['s1', 's2', 's3', 'local_card']);
    });
    test('还是没有回答，或者后面又是一个问题：不动', () {
      expect(order([s1, q, card], [s1, q]), ['s1', 's2', 'local_card']);
      expect(order([s1, q, card], [s1, q, rec('s4', 'q2', 4)]), ['s1', 's2', 'local_card', 's4']);
    });
    test('后面那句是插件又在问，不是它的回答：不动，不插到问和答的中间', () {
      final later = [rec('s4', '体重多少？', 5, role: 2), rec('s5', '62.4', 5), rec('s6', '记好了', 6, role: 2)];
      expect(order([s1, q, card], [s1, q, ...later]), ['s1', 's2', 'local_card', 's4', 's5', 's6']);
    });
    test('问候还在原来的位置；卡片之后没发出去的问题，还在卡片之后', () {
      final hi = mine('hi', '早上好', 2, role: 2, greeting: true);
      expect(order([s1, q, hi, card, mine('2', '没发出去', 4)], [s1, q, a]), ['s1', 's2', 'local_hi', 's3', 'local_card', 'local_2']);
      expect(order([s1, q, hi, mine('2', '没发出去', 4)], [s1, q, a]), ['s1', 's2', 'local_hi', 'local_2', 's3']);
    });
  });
}
