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

  test('晨间问候：最多列 3 条，超过时写总数，带开始时间', () {
    final tasks = [
      makeTask(id: '1', title: '写周报', startTime: '09:00'),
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

  test('晚间总结和日间进展问候有英文', () {
    for (final text in [eveningGreeting(en), progressGreeting(en)]) {
      expect(text, isNot(contains(RegExp(r'[一-鿿]'))));
    }
    expect(progressGreeting(zh), '现在进行到哪里了？有需要调整今天安排的吗？');
  });
}
