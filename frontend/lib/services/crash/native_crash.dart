import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'crash_reporter.dart';
import 'stack_parser.dart';
import 'tombstone.dart';

// 上一次运行的原生崩溃和无响应。原生代码只把系统给的原始记录交过来，这里只取调用帧；原始记录不离开设备。

const _channel = MethodChannel('com.example.mysecretary/crash');
const _sinceKey = 'native_crash_since';
const _maxAge = Duration(days: 7);
const _timeout = Duration(seconds: 10);
const _sameCrash = Duration(seconds: 60);

// android.app.ApplicationExitInfo 的退出原因，其余（划掉、内存回收、更新安装等）不是错误
const _reasonCrash = 4;
const _reasonNativeCrash = 5;
const _reasonAnr = 6;

/// 启动时收一次，存进上报队列，不发送；任何异常都吞掉
Future<void> collectNativeCrashes(CrashReporter reporter, {DateTime Function() now = DateTime.now}) async {
  try {
    final prefs = await SharedPreferences.getInstance();
    final present = now();
    final oldest = present.subtract(_maxAge).millisecondsSinceEpoch;
    final last = prefs.getInt(_sinceKey) ?? 0;
    // 比现在还晚说明调过系统时间，不能信，否则之后的崩溃都会被跳过
    final since = last > oldest && last <= present.millisecondsSinceEpoch ? last : oldest;
    // 补发排在收集后面，通道没有回应时不能一直等
    final data = await _channel.invokeMapMethod<String, Object?>('collect', {'since': since}).timeout(_timeout);
    if (data == null) return;

    final exits = _maps(data['exits']).where((e) => e['timestamp'] is int && (e['timestamp'] as int) > since).toList();
    final records = [
      ..._androidRecords(data['java'], exits),
      for (final item in _maps(data['diagnostics']))
        if ((item['timestamp'], item['json']) case (final int at, final String json))
          for (final crash in parseMetricKit(json))
            (type: crash.type, frames: crash.frames, version: crash.version, at: _time(at)),
    ].where((r) => r.at.millisecondsSinceEpoch >= oldest).toList();

    final newest = exits.fold(since, (max, e) => (e['timestamp'] as int) > max ? e['timestamp'] as int : max);
    await reporter.storeRecords(records);
    // 存好了才记时间点、删原始文件：中途退出最多重报一次，不会丢
    if (newest > since) await prefs.setInt(_sinceKey, newest);
    final files = [for (final item in _maps(data['diagnostics'])) if (item['file'] case final String file) file];
    if (data['java'] != null || files.isNotEmpty) await _channel.invokeMethod<void>('clear', {'files': files});
  } catch (_) {
    // 不能让上报再产生错误
  }
}

Iterable<CrashRecord> _androidRecords(Object? javaFile, List<Map<Object?, Object?>> exits) sync* {
  final java = javaFile is String ? _parseJavaCrash(javaFile) : null;
  if (java != null) yield java;
  for (final exit in exits) {
    final at = _time(exit['timestamp'] as int);
    final trace = exit['trace'];
    final (String, List<CrashFrame>)? crash = switch (exit['reason']) {
      // 自己记下的那份带堆栈，以它为准
      _reasonCrash when java != null && at.difference(java.at).abs() <= _sameCrash => null,
      _reasonCrash => ('AndroidCrash', []),
      _reasonNativeCrash => (_withSignal('AndroidNativeCrash', exit['status']), trace is Uint8List ? parseTombstone(trace) : []),
      _reasonAnr => ('AndroidANR', trace is Uint8List ? parseAnrTrace(utf8.decode(trace, allowMalformed: true)) : []),
      _ => null,
    };
    if (crash == null) continue;
    yield (type: crash.$1, frames: crash.$2, version: _text(exit['version']), at: at);
  }
}

/// 崩溃处理器写的文件，读不懂时返回 null
CrashRecord? _parseJavaCrash(String json) {
  try {
    final data = jsonDecode(json) as Map;
    final type = (data['type'] as String).replaceAll(RegExp(r'[^A-Za-z0-9_.$<>]'), '');
    return (
      // 太长时留后半段，类名在最后
      type: type.isEmpty ? 'AndroidCrash' : (type.length > 80 ? type.substring(type.length - 80) : type),
      frames: [
        for (final frame in _maps(data['frames']).take(maxCrashFrames))
          javaFrame(_text(frame['class']) ?? '', _text(frame['method']) ?? '', _int(frame['line'])),
      ],
      version: _text(data['version']),
      at: _time(data['timestamp'] as int),
    );
  } catch (_) {
    return null;
  }
}

final _anrNative = RegExp(r'^\s*native: #\d+ pc ([0-9a-fA-F]{1,16})\s+(\S+)(.*)$');
final _anrOffset = RegExp(r' \(offset [^)]*\)'); // 库在安装包里的位置，不是函数名
final _anrSymbol = RegExp(r' \((.+)\+\d+\)');
final _anrBuildId = RegExp(r'\(BuildId: ([0-9a-fA-F]+)\)');
final _anrJava = RegExp(r'^\s*at ([^\s(]+)\.([^\s.(]+)\([^():]*(?::(\d+))?\)$');

/// 无响应记录是所有线程的文本，只取主线程的帧行
List<CrashFrame> parseAnrTrace(String trace) {
  final start = RegExp('^"main" ', multiLine: true).firstMatch(trace)?.start;
  if (start == null) return [];
  final end = trace.indexOf('\n\n', start); // 线程之间隔一个空行
  final frames = <CrashFrame>[];
  for (final line in trace.substring(start, end < 0 ? null : end).split('\n')) {
    if (frames.length == maxCrashFrames) break;
    if (_anrNative.firstMatch(line) case final match?) {
      final rest = match[3]!.replaceFirst(_anrOffset, '');
      frames.add(androidFrame(
        match[2]!,
        int.tryParse(match[1]!, radix: 16) ?? 0,
        fn: _anrSymbol.firstMatch(rest)?[1] ?? '',
        id: _anrBuildId.firstMatch(rest)?[1] ?? '',
      ));
    } else if (_anrJava.firstMatch(line) case final match?) {
      frames.add(javaFrame(match[1]!, match[2]!, int.tryParse(match[3] ?? '') ?? 0));
    }
  }
  return frames;
}

/// iOS 的一份诊断里可能有几次崩溃和卡死。只读调用树、信号号和版本号，异常原因、内存区域等一律不读
List<({String type, List<CrashFrame> frames, String? version})> parseMetricKit(String json) {
  try {
    final payload = jsonDecode(json) as Map;
    return [
      for (final (key, type) in const [('crashDiagnostics', 'iOSCrash'), ('hangDiagnostics', 'iOSHang')])
        for (final item in _maps(payload[key])) _diagnostic(item, type),
    ];
  } catch (_) {
    return [];
  }
}

({String type, List<CrashFrame> frames, String? version}) _diagnostic(Map<Object?, Object?> item, String type) {
  final meta = item['diagnosticMetaData'];
  final version = meta is Map ? _text(meta['appVersion']) : null;
  final build = meta is Map ? _text(meta['appBuildVersion']) : null;
  return (
    type: type == 'iOSCrash' && meta is Map ? _withSignal(type, meta['signal']) : type,
    frames: _callStack(item['callStackTree']),
    version: build == null ? version : '$version+$build',
  );
}

List<CrashFrame> _callStack(Object? tree) {
  if (tree is! Map) return [];
  final stacks = _maps(tree['callStacks']);
  final stack = stacks.where((s) => s['threadAttributed'] == true).firstOrNull ?? stacks.firstOrNull;
  final frames = <CrashFrame>[];
  var frame = _maps(stack?['callStackRootFrames']).firstOrNull;
  while (frame != null) {
    frames.add(binaryFrame(
      'macho',
      _text(frame['binaryName']) ?? '',
      _int(frame['offsetIntoBinaryTextSegment']),
      id: _text(frame['binaryUUID']) ?? '',
    ));
    frame = _maps(frame['subFrames']).firstOrNull;
  }
  // 按线程给的，根就是出错处；整个进程合成一棵树的，根在栈底
  final ordered = tree['callStackPerThread'] == false ? frames.reversed : frames;
  return ordered.take(maxCrashFrames).toList();
}

String _withSignal(String type, Object? signal) => signal is int && signal > 0 ? '$type.SIG$signal' : type;

Iterable<Map<Object?, Object?>> _maps(Object? list) => list is List ? list.whereType<Map<Object?, Object?>>() : const [];
String? _text(Object? value) => value is String ? value : null;
int _int(Object? value) => value is int ? value : 0;
DateTime _time(int milliseconds) => DateTime.fromMillisecondsSinceEpoch(milliseconds, isUtc: true);
