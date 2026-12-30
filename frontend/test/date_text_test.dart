import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:mysecretary/l10n/date_text.dart';

void main() {
  setUpAll(() async {
    await initializeDateFormatting('zh');
    await initializeDateFormatting('en');
  });

  final d = DateTime(2026, 12, 19, 15, 30);

  test('中文', () {
    expect(monthDayText(d, 'zh'), '12月19日');
    expect(yearMonthText(d, 'zh'), '2026年12月');
    expect(yearMonthDayText(d, 'zh'), '2026年12月19日');
  });

  test('时间写到分：服务端给的带秒', () {
    expect([for (final t in ['09:00:00', '09:00', '9:5']) clockText(t)], ['09:00', '09:00', '9:5']);
    expect(clockRangeText('09:00:00', '10:30:00'), '09:00 - 10:30');
    expect(clockRangeText('09:00:00', null), '09:00');
  });

  test('英文没有月、日字样', () {
    expect(monthDayText(d, 'en'), 'Dec 19');
    expect(yearMonthText(d, 'en'), 'December 2026');
    expect(yearMonthDayText(d, 'en'), 'Dec 19, 2026');
  });
}
