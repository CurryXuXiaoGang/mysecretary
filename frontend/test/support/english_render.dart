import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

final _cjk = RegExp(r'[一-鿿]');

// 当前屏幕上所有给用户看的字符串：文字、输入框标签和提示、tooltip、语义标签
List<String> renderedStrings(WidgetTester tester) {
  final out = <String>[];
  for (final w in tester.allWidgets) {
    if (w is Text) {
      out.add(w.data ?? w.textSpan?.toPlainText() ?? '');
    } else if (w is RichText) {
      out.add(w.text.toPlainText());
    } else if (w is TextField) {
      final d = w.decoration;
      out.addAll([d?.labelText, d?.hintText, d?.helperText, d?.errorText].whereType<String>());
    } else if (w is Tooltip) {
      out.add(w.message ?? '');
    } else if (w is Semantics) {
      out.addAll([w.properties.label, w.properties.hint, w.properties.value].whereType<String>());
    }
  }
  return out;
}

// allow：用户自己写的内容（昵称、任务标题）可以是中文，不算界面文案
void expectNoCjk(WidgetTester tester, {Set<String> allow = const {}}) {
  final offenders = renderedStrings(tester)
      .where((s) => _cjk.hasMatch(s) && !allow.any(s.contains))
      .toSet()
      .toList();
  expect(offenders, isEmpty, reason: '英文界面里出现了汉字：\n${offenders.join('\n')}');
}
