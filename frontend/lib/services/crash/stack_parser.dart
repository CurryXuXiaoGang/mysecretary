/// 一帧：fn（可省略）、file、line、col，字段和 /api/client-errors 一致
typedef CrashFrame = Map<String, Object>;

const _maxFrames = 30;
const _maxPosition = 10000000;

// 只认完整的帧行；路径只收包和 SDK 的，本机文件路径和混进来的说明文字都不匹配
final _frame = RegExp(r'^#\d+ +(\S.*?) \(((?:package|dart):[A-Za-z0-9_./-]+):(\d+)(?::(\d+))?\)$');

/// [errorText] 是错误的 toString()：有些堆栈是拼出来的字符串，消息里长得像帧的行也不能要
List<CrashFrame> parseDartStack(String stack, {String errorText = ''}) {
  final frames = <CrashFrame>[];
  for (final raw in stack.split('\n')) {
    final text = raw.trimRight();
    final match = _frame.firstMatch(text);
    // toString() 里自带整段堆栈时所有帧都会被跳过：宁可没有帧，也不冒带出消息内容的险
    if (match == null || errorText.contains(text)) continue;
    final file = match[2]!;
    final line = int.tryParse(match[3]!);
    final col = int.tryParse(match[4] ?? '0');
    if (file.length > 200 || file.contains('..')) continue;
    if (line == null || col == null || line > _maxPosition || col > _maxPosition) continue;
    final fn = _cleanName(match[1]!);
    frames.add({if (fn.isNotEmpty) 'fn': fn, 'file': file, 'line': line, 'col': col});
    if (frames.length == _maxFrames) break;
  }
  return frames;
}

String _cleanName(String name) {
  final joined = name
      .replaceAll('<anonymous closure>', '<anonymous_closure>')
      .replaceFirst(RegExp('^new '), 'new_');
  // Dart 的函数名没有别的空格；有的话当成文字，不带出去
  if (joined.contains(' ')) return '';
  final cleaned = joined.replaceAll(RegExp(r'[^A-Za-z0-9_.$<>#\[\]-]'), '');
  return cleaned.length > 120 ? cleaned.substring(0, 120) : cleaned;
}
