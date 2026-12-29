/// 一帧：fn、id 可省略，file、line、col 必有，字段和 /api/client-errors 一致
typedef CrashFrame = Map<String, Object>;

const maxCrashFrames = 30;
const _maxPosition = 10000000;
const _maxOffset = 1 << 40;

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
    if (frames.length == maxCrashFrames) break;
  }
  return frames;
}

String _cleanName(String name) {
  final joined = name
      .replaceAll('<anonymous closure>', '<anonymous_closure>')
      .replaceFirst(RegExp('^new '), 'new_');
  // Dart 的函数名没有别的空格；有的话当成文字，不带出去
  if (joined.contains(' ')) return '';
  return _cleanFn(joined);
}

String _cleanFn(String name) => _clip(name.replaceAll(RegExp(r'[^A-Za-z0-9_.$<>#\[\]-]'), ''), 120);

String _clip(String text, int max) => text.length > max ? text.substring(0, max) : text;

// 名字里不合规的字符去掉：留着会被后端拒收，整条上报就丢了
String _cleanFile(String name, RegExp disallowed, int max) {
  final cleaned = _clip(name.replaceAll(disallowed, '').replaceAll(RegExp(r'\.{2,}'), '.'), max);
  return cleaned.isEmpty ? 'unknown' : cleaned;
}

CrashFrame javaFrame(String className, String method, int line) {
  final fn = _cleanFn(method);
  return {
    if (fn.isNotEmpty) 'fn': fn,
    'file': 'java:${_cleanFile(className, RegExp(r'[^A-Za-z0-9_.$]'), 180)}',
    'line': line >= 0 && line <= _maxPosition ? line : 0, // 原生方法的行号是负数
    'col': 0,
  };
}

/// [kind] 是 so 或 macho；没有函数名时用偏移代替
CrashFrame binaryFrame(String kind, String name, int offset, {String fn = '', String id = ''}) {
  final col = offset >= 0 && offset <= _maxOffset ? offset : 0;
  // C++ 的函数名带参数表，只留名字
  final cleaned = _cleanFn(fn.replaceAll('(anonymous namespace)', 'anonymous').split('(').first.replaceAll('::', '.'));
  return {
    'fn': cleaned.isEmpty ? '+0x${col.toRadixString(16)}' : cleaned,
    'file': '$kind:${_cleanFile(name, RegExp(r'[^A-Za-z0-9_.+-]'), 80)}',
    'line': 0,
    'col': col,
    if (RegExp(r'^(?=(?:-*[0-9A-Fa-f]){8})[0-9A-Fa-f-]{8,64}$').hasMatch(id)) 'id': id,
  };
}

/// Android 原生帧。[path] 是系统给的映射名，从安装包直接加载的库写成 `…/base.apk!库名`
CrashFrame androidFrame(String path, int offset, {String fn = '', String id = ''}) {
  var name = path.split('!').last.split('/').last;
  // libapp.so 没有 SONAME，系统只给得出安装包路径；带构建编号说明它是库，不是 dex
  if (id.isNotEmpty && name.endsWith('.apk') && path.contains('/com.curryxu.mysecretary')) name = 'libapp.so';
  return binaryFrame('so', name, offset, fn: fn, id: id);
}
