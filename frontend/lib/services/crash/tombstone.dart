import 'dart:convert';
import 'dart:typed_data';

import 'stack_parser.dart';

// Android 原生崩溃记录（protobuf）的最小读取。里面还有内存、寄存器、日志和命令行，可能含用户内容：
// 只认下面几个字段号，其余跳过不读。
// 字段号见 AOSP system/core/debuggerd/proto/tombstone.proto
const _tombstoneTid = 6;
const _tombstoneThreads = 16; // map：键 1 是线程号，值 2 是 Thread
const _threadBacktrace = 4;
const _frameRelPc = 1;
const _frameFunction = 4;
const _frameFile = 6;
const _frameBuildId = 8;

/// 崩溃线程的调用帧，出错处在前；数据读不懂时返回空
List<CrashFrame> parseTombstone(Uint8List data) {
  try {
    final crashed = _fields(data).where((f) => f.number == _tombstoneTid).firstOrNull?.value;
    for (final entry in _fields(data)) {
      if (entry.number != _tombstoneThreads) continue;
      final fields = _fields(entry.bytes).toList();
      if (fields.where((f) => f.number == 1).firstOrNull?.value != crashed) continue;
      final thread = fields.firstWhere((f) => f.number == 2).bytes;
      return _fields(thread).where((f) => f.number == _threadBacktrace).take(maxCrashFrames).map((f) => _frame(f.bytes)).toList();
    }
  } catch (_) {
    // 截断或格式变了：当成没有堆栈
  }
  return [];
}

CrashFrame _frame(Uint8List data) {
  var offset = 0;
  var fn = '', file = '', id = '';
  for (final field in _fields(data)) {
    switch (field.number) {
      case _frameRelPc:
        offset = field.value;
      case _frameFunction:
        fn = field.text;
      case _frameFile:
        file = field.text;
      case _frameBuildId:
        id = field.text;
    }
  }
  return androidFrame(file, offset, fn: fn, id: id);
}

class _Field {
  _Field(this.number, this.value, this.bytes);

  final int number;
  final int value; // 变长整数
  final Uint8List bytes; // 带长度的内容，只是原数据的视图，不复制

  String get text => utf8.decode(bytes, allowMalformed: true);
}

final _none = Uint8List(0);

Iterable<_Field> _fields(Uint8List data) sync* {
  var at = 0;
  int varint() {
    var value = 0;
    for (var shift = 0; shift < 70; shift += 7) {
      final byte = data[at++];
      value |= (byte & 0x7f) << shift;
      if (byte < 0x80) return value;
    }
    throw const FormatException('varint');
  }

  while (at < data.length) {
    final tag = varint();
    final number = tag >>> 3;
    switch (tag & 7) {
      case 0:
        yield _Field(number, varint(), _none);
      case 1:
        at += 8;
      case 2:
        final length = varint();
        final start = at;
        at = start + length;
        yield _Field(number, 0, Uint8List.sublistView(data, start, at));
      case 5:
        at += 4;
      default:
        throw const FormatException('wire type');
    }
  }
}
