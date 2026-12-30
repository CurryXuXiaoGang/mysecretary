import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:mysecretary/l10n/app_localizations.dart';
import 'package:mysecretary/pages/chat/greetings.dart';
import 'support/task_fixtures.dart';

void main() {
  setUpAll(() async {
    await initializeDateFormatting('zh');
    await initializeDateFormatting('en');
  });

  final zh = lookupAppLocalizations(const Locale('zh'));
  final en = lookupAppLocalizations(const Locale('en'));

  test('晨间问候：没有任务', () {
    expect(morningEmptyGreeting(zh), '早上好！今天暂时还没有安排，想做点什么？告诉我，我来帮你规划。');
    expect(morningEmptyGreeting(en), isNot(contains(RegExp(r'[一-鿿]'))));
  });

  test('Scenario 问候里的时间：最多列 3 条，超过时写总数，开始时间写到分', () {
    final tasks = [
      makeTask(id: '1', title: '写周报', startTime: '09:00:00'),
      makeTask(id: '2', title: '健身', startTime: null),
      makeTask(id: '3', title: '读书', startTime: null),
      makeTask(id: '4', title: '开会', startTime: null),
    ];
    final text = morningGreeting(zh, tasks);
    expect(text, contains('• 写周报（09:00）'));
    expect(text, contains('• 健身'));
    expect(text, isNot(contains('开会')));
    expect(text, contains('…共4项'));

    final textEn = morningGreeting(en, tasks);
    expect(textEn, contains('• 写周报 (09:00)'));
    expect(textEn, contains('…4 in total'));
    expect(textEn.replaceAll(RegExp('写周报|健身|读书|开会'), ''), isNot(contains(RegExp(r'[一-鿿]'))));
  });

  group('什么时候问候', () {
    late Set<String> said;
    setUp(() => said = {});
    // 到这个时间打开聊天页：该说的说了就记下
    Greeting? open(int hour, [int minute = 0, String night = '21:00:00']) {
      final due = dueGreeting(DateTime(2026, 12, 24, hour, minute), morning: '07:30:00', night: night, said: said.contains);
      said.addAll(due?.keys ?? const []);
      return due?.kind;
    }

    test('没到早上的时间：三种都没有', () => expect([open(0), open(7, 29)], [null, null]));
    test('早上一次，之后每两小时一次进展', () {
      expect([open(7, 30), open(7, 31), open(8), open(8, 30), open(9, 59), open(10)],
          [Greeting.morning, null, Greeting.progress, null, null, Greeting.progress]); // 刚说完早上好，不接着问进展
      expect(said, contains('day_greeting_2026-12-24'));
    });
    test('Scenario 晚上才第一次打开：只有晚间总结，再打开不补「早上好」', () {
      expect([open(21, 30), open(21, 31), open(23, 59)], [Greeting.evening, null, null]);
    });
    test('晚间总结按分钟算', () {
      expect([open(19, 0, '21:30:00'), open(21, 29, '21:30:00'), open(21, 30, '21:30:00')],
          [Greeting.morning, Greeting.progress, Greeting.evening]);
    });
    test('晚间总结说过以后又改晚了：不再问进展', () {
      open(8);
      expect(open(21), Greeting.evening);
      expect(open(21, 5, '23:00:00'), isNull);
    });
    test('没说过早上好、先看了晚间总结，又把它改晚：不倒回去说早上好', () {
      expect([open(21), open(21, 5, '23:00:00'), open(23, 0, '23:00:00')], [Greeting.evening, null, null]);
    });
    test('晚间总结设在零点以后：当天到不了，早上照常说早上好', () {
      expect([open(8, 0, '00:30:00'), open(23, 0, '00:30:00')], [Greeting.morning, Greeting.progress]);
    });
  });

  test('晚间总结和日间进展问候有英文', () {
    for (final text in [eveningGreeting(en), progressGreeting(en)]) {
      expect(text, isNot(contains(RegExp(r'[一-鿿]'))));
    }
    expect(progressGreeting(zh), '现在进行到哪里了？有需要调整今天安排的吗？');
  });
}
