import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_localizations_en.dart';
import 'package:mysecretary/l10n/app_localizations_zh.dart';

void main() {
  final en = AppLocalizationsEn();
  final zh = AppLocalizationsZh();

  test('英文复数：数字真的填进去了，不是字面的 #', () {
    expect(en.settingsBalance(50000), '50000 points');
    expect(en.settingsBalance(1), '1 point');
    expect(en.settingsBalance(0), '0 points');
    expect(en.billingBalance(1234), '1234 points');
    expect(en.billingBalance(1), '1 point');
    expect(en.settingsEstimatedReplies(12), '≈ 12 AI replies');
    expect(en.settingsEstimatedReplies(1), '≈ 1 AI reply');
    expect(en.billingEstimatedReplies(300), '≈ 300 AI replies');
    expect(en.calendarTaskCount(3), '3 items');
    expect(en.calendarTaskCount(1), '1 item');
    expect(en.billingPackagePoints(10000), '10000 points');
    expect(en.billingPackagePoints(1), '1 point');
    expect(en.pluginsInstalledCount(3), '3 plugins');
    expect(en.pluginsInstalledCount(1), '1 plugin');
  });

  test('中文余额等文案不变', () {
    expect(zh.settingsBalance(50000), '50000 点');
    expect(zh.billingBalance(1234), '1234 点');
    expect(zh.settingsEstimatedReplies(12), '≈ 12 条 AI 回复');
    expect(zh.pluginsInstalledCount(3), '3 个插件');
  });

  test('闸门：ARB 里的 plural 不能用 #（gen-l10n 不支持，会原样显示成 #），要写 {参数名}', () {
    for (final file in ['lib/l10n/app_zh.arb', 'lib/l10n/app_en.arb']) {
      final arb = jsonDecode(File(file).readAsStringSync()) as Map<String, dynamic>;
      final offenders = arb.entries
          .where((e) => !e.key.startsWith('@') && (e.value as String).contains('plural') && (e.value as String).contains('#'))
          .map((e) => e.key)
          .toList();
      expect(offenders, isEmpty, reason: '$file 里这些 plural 用了 #：${offenders.join(', ')}');
    }
  });
}
