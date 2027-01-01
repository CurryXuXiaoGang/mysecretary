/// 图标上的字：一个汉字，或一到两个字母、数字，和界面语言无关。后端 plugins/glyph.ts 同一套规则
final glyphPattern = RegExp(r'^(?:[\u4e00-\u9fff]|[A-Z0-9]{1,2})$');

/// 打进来的东西整理成图标字：有汉字留最后一个，否则留前两个字母数字、转大写
String cleanGlyph(String raw) {
  final han = RegExp(r'[\u4e00-\u9fff]').allMatches(raw).lastOrNull?.group(0);
  if (han != null) return han;
  final rest = raw.replaceAll(RegExp(r'[^A-Za-z0-9]'), '').toUpperCase();
  return rest.length > 2 ? rest.substring(0, 2) : rest;
}
