import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _load(String path) => jsonDecode(File(path).readAsStringSync()) as Map<String, dynamic>;

Set<String> _keys(Map<String, dynamic> arb) => arb.keys.where((k) => !k.startsWith('@')).toSet();

// {name} 和 {count, plural, ...} 里的参数名；plural 里的 one{...}、other{...} 不算
Set<String> _params(String message) =>
    RegExp(r'\{(\w+)[},]').allMatches(message).map((m) => m.group(1)!).toSet();

void main() {
  final zh = _load('lib/l10n/app_zh.arb');
  final en = _load('lib/l10n/app_en.arb');

  test('中英两份 ARB 的键完全一致', () {
    expect(_keys(en).difference(_keys(zh)), isEmpty, reason: '英文多出的键');
    expect(_keys(zh).difference(_keys(en)), isEmpty, reason: '英文缺少的键');
  });

  test('同一个键在两种语言里参数相同', () {
    for (final key in _keys(zh)) {
      expect(_params(en[key] as String), _params(zh[key] as String), reason: '键 $key 的参数不一致');
    }
  });

  test('英文资源里没有汉字', () {
    final cjk = RegExp(r'[一-鿿]');
    final offenders = _keys(en).where((k) => cjk.hasMatch(en[k] as String)).toList();
    expect(offenders, isEmpty, reason: '英文资源里出现汉字：${offenders.join(', ')}');
  });
}
