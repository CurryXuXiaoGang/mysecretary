import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:mysecretary/l10n/app_localizations.dart';
import 'package:mysecretary/pages/chat/widgets/message_bubble.dart';

void main() {
  setUpAll(() async {
    await initializeDateFormatting('zh');
    await initializeDateFormatting('en');
  });

  final zh = lookupAppLocalizations(const Locale('zh'));
  final en = lookupAppLocalizations(const Locale('en'));
  final now = DateTime(2026, 12, 19, 18, 0);

  test('今天只显示时间', () {
    expect(formatMessageTime(DateTime(2026, 12, 19, 9, 5), now, zh, 'zh'), '09:05');
    expect(formatMessageTime(DateTime(2026, 12, 19, 9, 5), now, en, 'en'), '09:05');
  });

  test('昨天', () {
    expect(formatMessageTime(DateTime(2026, 12, 18, 9, 5), now, zh, 'zh'), '昨天 09:05');
    expect(formatMessageTime(DateTime(2026, 12, 18, 9, 5), now, en, 'en'), 'Yesterday 09:05');
  });

  test('今年更早', () {
    expect(formatMessageTime(DateTime(2026, 3, 5, 9, 5), now, zh, 'zh'), '3月5日 09:05');
    expect(formatMessageTime(DateTime(2026, 3, 5, 9, 5), now, en, 'en'), 'Mar 5 09:05');
  });

  test('往年', () {
    expect(formatMessageTime(DateTime(2025, 3, 5, 9, 5), now, zh, 'zh'), '2025年3月5日 09:05');
    expect(formatMessageTime(DateTime(2025, 3, 5, 9, 5), now, en, 'en'), 'Mar 5, 2025 09:05');
  });
}
