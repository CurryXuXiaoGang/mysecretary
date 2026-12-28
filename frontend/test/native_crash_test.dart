import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/crash/crash_reporter.dart';
import 'package:mysecretary/services/crash/native_crash.dart';
import 'package:mysecretary/services/crash/tombstone.dart';
import 'package:shared_preferences/shared_preferences.dart';

// 最小的 protobuf 编码，只给样例用
List<int> _varint(int value) {
  final out = <int>[];
  var rest = value;
  while (rest > 0x7f || rest < 0) {
    out.add((rest & 0x7f) | 0x80);
    rest = rest >>> 7;
  }
  return out..add(rest);
}

List<int> _int(int field, int value) => [..._varint(field << 3), ..._varint(value)];
List<int> _bytes(int field, List<int> value) => [..._varint(field << 3 | 2), ..._varint(value.length), ...value];
List<int> _str(int field, String value) => _bytes(field, utf8.encode(value));

List<int> _frame({int pc = 0, String? fn, String? file, String? id}) => _bytes(4, [
      ..._int(1, pc),
      ..._int(2, 0x7f0000001234), // pc
      if (fn != null) ..._str(4, fn),
      ..._int(5, 16),
      if (file != null) ..._str(6, file),
      if (id != null) ..._str(8, id),
    ]);

List<int> _thread(int tid, List<int> body) => _bytes(16, [..._int(1, tid), ..._bytes(2, body)]);

const _apk = '/data/app/~~aB3==/com.curryxu.mysecretary-xY9==/base.apk';

Uint8List _tombstone({List<List<int>>? frames}) => Uint8List.fromList([
      ..._str(2, 'google/secret-fingerprint'),
      ..._int(5, 100),
      ..._int(6, 101),
      ..._str(9, 'secret-command-line'),
      ..._str(14, 'secret-abort-message'),
      ..._thread(100, _frame(pc: 1, fn: 'other_thread', file: '/system/lib64/libother.so')),
      ..._thread(101, [
        ..._int(1, 101),
        ..._str(2, 'secret-thread-name'),
        ..._bytes(3, [..._str(1, 'x0'), ..._int(2, -1)]), // 寄存器，64 位全 1
        ...?frames?.expand((f) => f),
        if (frames == null) ...[
          ..._frame(pc: 0x9b8e4, fn: 'abort', file: '/apex/com.android.runtime/lib64/bionic/libc.so', id: 'aabbccdd11223344'),
          ..._frame(pc: 0x1234, file: '$_apk!libflutter.so', id: 'fdf0a0a6f673cdcf'),
        ],
        ..._bytes(5, [..._str(1, 'x0'), ..._bytes(4, utf8.encode('secret-memory'))]),
      ]),
      ..._bytes(17, _str(7, 'secret-mapping')),
      ..._bytes(18, [..._str(1, 'main'), ..._bytes(2, _str(6, 'secret-log-line'))]),
    ]);

const _anr = '''
----- pid 100 at 2026-12-29 01:02:03 -----
Cmd line: secret-command-line

DALVIK THREADS (2):
"Signal Catcher" daemon prio=10 tid=2 Runnable
  native: #00 pc 0000000000000001  /apex/com.android.art/lib64/libart.so (other+1)

"main" prio=5 tid=1 Native
  | group="main" sCount=1 secret-group
  native: #00 pc 000000000009b8e4  /apex/com.android.runtime/lib64/bionic/libc.so (syscall+28) (BuildId: AABBCCDD11223344)
  native: #01 pc 0000000000001234  $_apk (offset 0x4000) (???) (BuildId: 7ff26ce84abbaad2)
  native: #02 pc 0000000000000042  /system/lib64/libutils.so (android::Looper::pollOnce(int, int*)+92)
  at android.os.MessageQueue.nativePollOnce(Native method)
  - waiting on <0x0a1b2c3d> (a secret-lock)
  at com.curryxu.mysecretary.MainActivity.<init>(MainActivity.kt:42)

"Thread-3" prio=5 tid=9 Waiting
  at java.lang.Object.wait(Object.java:1)
''';

Map<String, Object?> _mxFrame(String name, int offset, [Map<String, Object?>? sub]) => {
      'binaryName': name,
      'binaryUUID': '70B89F27-1634-3580-A695-57CDB41D7743',
      'offsetIntoBinaryTextSegment': offset,
      'address': 7000000000,
      'sampleCount': 1,
      if (sub != null) 'subFrames': [sub],
    };

String _metricKit({Object? version = '2.3.4', Object? signal = 11}) => jsonEncode({
      'timeStampBegin': '2026-12-29 00:00:00',
      'crashDiagnostics': [
        {
          'version': '1.0.0',
          'callStackTree': {
            'callStackPerThread': true,
            'callStacks': [
              {
                'threadAttributed': false,
                'callStackRootFrames': [_mxFrame('libother', 1)],
              },
              {
                'threadAttributed': true,
                'callStackRootFrames': [_mxFrame('libsystem_kernel.dylib', 10, _mxFrame('Runner', 20, _mxFrame('dyld', 30)))],
              },
            ],
          },
          'diagnosticMetaData': {
            'appVersion': version,
            'appBuildVersion': '7',
            'signal': signal,
            'terminationReason': 'secret-termination',
            'virtualMemoryRegionInfo': 'secret-region',
            'exceptionReason': {'composedMessage': 'secret-exception'},
          },
        },
      ],
      'hangDiagnostics': [
        {
          'callStackTree': {
            'callStackPerThread': true,
            'callStacks': [
              {
                'callStackRootFrames': [_mxFrame('Flutter', 5)],
              },
            ],
          },
          'diagnosticMetaData': {'appVersion': '2.3', 'hangDuration': 'secret-duration'},
        },
      ],
      'cpuExceptionDiagnostics': [
        {'diagnosticMetaData': <String, Object?>{}},
      ],
    });

String _java(DateTime at, {String type = 'java.lang.IllegalStateException', List<Object?>? frames, String version = '1.0.0+2'}) => jsonEncode({
      'type': type,
      'version': version,
      'timestamp': at.millisecondsSinceEpoch,
      'frames': frames ??
          [
            {'class': 'com.curryxu.mysecretary.MainActivity', 'method': 'onCreate', 'line': 12},
            {'class': 'android.app.Activity', 'method': 'performCreate', 'line': -2},
          ],
    });

/// 和 backend/src/client-errors/report.ts 一致：不合规会被 400 并从本机删掉
void _expectAccepted(String body) {
  expect(utf8.encode(body).length, lessThan(16 * 1024));
  final report = jsonDecode(body) as Map<String, dynamic>;
  expect(report.keys, unorderedEquals(['platform', 'type', 'frames', 'page', 'appVersion', 'occurredAt']));
  expect(report['type'], matches(RegExp(r'^[A-Za-z0-9_.$<>]{1,80}$')));
  expect(report['page'], matches(RegExp(r'^\/[A-Za-z0-9_:/-]{0,60}$')));
  expect(report['appVersion'], matches(RegExp(r'^\d{1,4}\.\d{1,4}\.\d{1,4}(\+\d{1,10})?$')));
  expect(report['occurredAt'], matches(RegExp(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$')));
  final frames = report['frames'] as List;
  expect(frames.length, lessThanOrEqualTo(30));
  for (final frame in frames.cast<Map<String, dynamic>>()) {
    expect(frame['file'], matches(RegExp(r'^(?!.*\.\.)(java:[A-Za-z0-9_.$]{1,180}|(so|macho):[A-Za-z0-9_.+-]{1,80})$')));
    if (frame.containsKey('fn')) expect(frame['fn'], matches(RegExp(r'^\+?[A-Za-z0-9_.$<>#[\]-]{0,120}$')));
    if (frame.containsKey('id')) expect(frame['id'], matches(RegExp(r'^[0-9A-Fa-f-]{8,64}$')));
    expect(frame['line'], inInclusiveRange(0, 10000000));
    expect(frame['col'], inInclusiveRange(0, 1 << 40));
    if ((frame['file'] as String).startsWith('java:')) {
      expect(frame['col'], 0);
      expect(frame.containsKey('id'), isFalse);
    } else {
      expect(frame['line'], 0);
    }
  }
}

class _FailingReporter extends CrashReporter {
  _FailingReporter() : super(platform: 'android', send: (_) async => 204);

  @override
  Future<void> storeRecords(List<CrashRecord> records) => throw StateError('disk full');
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('tombstone', () {
    test('只取崩溃线程的调用帧，内存、日志、命令行等不出现', () {
      final frames = parseTombstone(_tombstone());
      expect(frames, [
        {'fn': 'abort', 'file': 'so:libc.so', 'line': 0, 'col': 0x9b8e4, 'id': 'aabbccdd11223344'},
        {'fn': '+0x1234', 'file': 'so:libflutter.so', 'line': 0, 'col': 0x1234, 'id': 'fdf0a0a6f673cdcf'},
      ]);
      expect('$frames', isNot(contains('secret-')));
    });

    test('libapp.so 没有 SONAME，系统只给安装包路径，认回 libapp.so', () {
      final frames = parseTombstone(_tombstone(frames: [
        _frame(pc: 1, file: _apk, id: '7ff26ce84abbaad2'),
        _frame(pc: 2, file: _apk), // 没有构建编号的是 dex
        _frame(pc: 3, file: '/data/app/com.google.android.webview-1/base.apk', id: '7ff26ce84abbaad2'),
      ]));
      expect(frames.map((f) => f['file']), ['so:libapp.so', 'so:base.apk', 'so:base.apk']);
    });

    test('不合契约的字符、偏移、编号清洗掉', () {
      final frames = parseTombstone(_tombstone(frames: [
        _frame(pc: -1, fn: 'flutter::Shell::Run(int, char const*)', file: '[anon:dalvik jit]', id: 'zz'),
        _frame(pc: 2, fn: '(anonymous namespace)::go()'),
        _frame(pc: 3, fn: '中文', file: '/x/${'a' * 90}..so', id: 'a' * 70),
      ]));
      expect(frames, [
        {'fn': 'flutter.Shell.Run', 'file': 'so:anondalvikjit', 'line': 0, 'col': 0},
        {'fn': 'anonymous.go', 'file': 'so:unknown', 'line': 0, 'col': 2},
        {'fn': '+0x3', 'file': 'so:${'a' * 80}', 'line': 0, 'col': 3},
      ]);
    });

    test('最多 30 帧', () {
      expect(parseTombstone(_tombstone(frames: List.filled(40, _frame(pc: 1, file: '/a.so')))), hasLength(30));
    });

    test('截断或不是 protobuf 时没有帧，不抛错', () {
      final whole = _tombstone();
      for (var end = 0; end < whole.length; end++) {
        expect(() => parseTombstone(Uint8List.sublistView(whole, 0, end)), returnsNormally);
      }
      expect(parseTombstone(Uint8List.fromList(utf8.encode('not a protobuf'))), isEmpty);
    });
  });

  group('ANR', () {
    test('只取主线程的帧行', () {
      final frames = parseAnrTrace(_anr);
      expect(frames, [
        {'fn': 'syscall', 'file': 'so:libc.so', 'line': 0, 'col': 0x9b8e4, 'id': 'AABBCCDD11223344'},
        {'fn': '+0x1234', 'file': 'so:libapp.so', 'line': 0, 'col': 0x1234, 'id': '7ff26ce84abbaad2'},
        {'fn': 'android.Looper.pollOnce', 'file': 'so:libutils.so', 'line': 0, 'col': 0x42},
        {'fn': 'nativePollOnce', 'file': 'java:android.os.MessageQueue', 'line': 0, 'col': 0},
        {'fn': '<init>', 'file': 'java:com.curryxu.mysecretary.MainActivity', 'line': 42, 'col': 0},
      ]);
      expect('$frames', isNot(contains('secret-')));
    });

    test('从安装包加载的库带 (offset N)，不当成函数名', () {
      final frames = parseAnrTrace('''
"main" prio=5 tid=1 Native
  native: #00 pc 0000000000001234  $_apk (offset 0x4000) (_kDartIsolateSnapshotInstructions+1234) (BuildId: 7ff26ce84abbaad2)
  native: #01 pc 0000000000000042  $_apk!libflutter.so (offset 0x8000) (flutter::Shell::Run(int, char const*)+92) (BuildId: fdf0a0a6f673cdcf)
''');
      expect(frames.map((f) => (f['file'], f['fn'])), [
        ('so:libapp.so', '_kDartIsolateSnapshotInstructions'),
        ('so:libflutter.so', 'flutter.Shell.Run'),
      ]);
    });

    test('没有主线程就没有帧', () => expect(parseAnrTrace('"other" tid=1\n  at a.B.c(B.java:1)\n'), isEmpty));
  });

  group('MetricKit', () {
    test('崩溃取出错线程，卡死没有标记取第一条；原因和内存信息不出现', () {
      final records = parseMetricKit(_metricKit());
      expect(records.map((r) => r.type), ['iOSCrash.SIG11', 'iOSHang']);
      expect(records[0].version, '2.3.4+7');
      expect(records[0].frames, [
        for (final (name, offset) in [('libsystem_kernel.dylib', 10), ('Runner', 20), ('dyld', 30)])
          {
            'fn': '+0x${offset.toRadixString(16)}',
            'file': 'macho:$name',
            'line': 0,
            'col': offset,
            'id': '70B89F27-1634-3580-A695-57CDB41D7743',
          },
      ]);
      expect(records[1].frames.single['file'], 'macho:Flutter');
      expect(records.map((r) => '${r.type}${r.version}${r.frames}').join(), isNot(contains('secret-')));
    });

    test('没有信号号；整个进程一棵树时根在栈底', () {
      expect(parseMetricKit(_metricKit(signal: null)).first.type, 'iOSCrash');
      final tree = jsonDecode(_metricKit()) as Map<String, dynamic>;
      (tree['crashDiagnostics'] as List).first['callStackTree']['callStackPerThread'] = false;
      expect(parseMetricKit(jsonEncode(tree)).first.frames.first['file'], 'macho:dyld');
    });

    test('残缺的数据不抛错', () {
      expect(parseMetricKit('oops'), isEmpty);
      expect(parseMetricKit('[]'), isEmpty);
      expect(parseMetricKit('{"crashDiagnostics":[1,{}]}').map((r) => r.frames), [isEmpty]);
    });
  });

  group('收集', () {
    const channel = MethodChannel('com.example.mysecretary/crash');
    final now = DateTime.utc(2026, 12, 29, 12);
    final sent = <String>[];
    Object? native;
    final calls = <MethodCall>[];
    List<String>? queuedAtClear;

    setUp(() {
      queuedAtClear = null;
      SharedPreferences.setMockInitialValues({});
      sent.clear();
      calls.clear();
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call);
        if (call.method == 'clear') {
          queuedAtClear = (await SharedPreferences.getInstance()).getStringList('crash_queue');
          return null;
        }
        return native;
      });
    });

    CrashReporter reporter(String platform, {CrashSender? send}) => CrashReporter(
          platform: platform,
          send: send ?? (body) async {
            sent.add(body);
            return 204;
          },
          readVersion: () async => '9.9.9',
          now: () => now,
        );

    Future<List<Map<String, dynamic>>> collect(String platform) async {
      final r = reporter(platform);
      await collectNativeCrashes(r, now: () => now);
      expect(sent, isEmpty); // 收集只进队列，发送由之后的补发统一做
      await r.flush();
      sent.forEach(_expectAccepted);
      return [for (final body in sent) jsonDecode(body) as Map<String, dynamic>];
    }

    Map<String, Object?> exit(int reason, DateTime at, {int status = 0, String? version = '1.0.0+2', Uint8List? trace}) =>
        {'reason': reason, 'status': status, 'timestamp': at.millisecondsSinceEpoch, 'version': version, 'trace': trace};

    test('Java 崩溃：带堆栈，附近的退出记录不重复报', () async {
      final at = now.subtract(const Duration(hours: 1));
      native = {
        'java': _java(at),
        'exits': [
          exit(4, at.add(const Duration(seconds: 3))),
          exit(4, at.subtract(const Duration(minutes: 5))), // 更早的一次，堆栈文件已被盖掉
        ],
      };
      final reports = await collect('android');
      expect(reports.map((r) => r['type']), unorderedEquals(['java.lang.IllegalStateException', 'AndroidCrash']));
      final java = reports.firstWhere((r) => r['type'] != 'AndroidCrash');
      expect(java['frames'], [
        {'fn': 'onCreate', 'file': 'java:com.curryxu.mysecretary.MainActivity', 'line': 12, 'col': 0},
        {'fn': 'performCreate', 'file': 'java:android.app.Activity', 'line': 0, 'col': 0},
      ]);
      expect(java['appVersion'], '1.0.0+2');
      expect(java['occurredAt'], '2026-12-29T11:00:00.000Z');
      expect(java['platform'], 'android');
    });

    test('Java 类名和方法名里不合规的字符清洗掉', () async {
      native = {
        'java': _java(now, type: '${'a' * 90}.内Foo-Bar', version: 'dev', frames: [
          {'class': 'a.B\$\$-Lambda/0x01', 'method': 'run-中 x', 'line': 99999999},
          {'class': '中', 'method': null},
          'junk',
        ]),
        'exits': <Object?>[],
      };
      final report = (await collect('android')).single;
      expect(report['type'], endsWith('.FooBar'));
      expect(report['appVersion'], '9.9.9');
      expect(report['frames'], [
        {'fn': 'run-x', 'file': 'java:a.B\$\$Lambda0x01', 'line': 0, 'col': 0},
        {'file': 'java:unknown', 'line': 0, 'col': 0},
      ]);
    });

    test('原生崩溃和 ANR 带堆栈；划掉、内存回收等忽略', () async {
      native = {
        'java': null,
        'exits': [
          exit(5, now, status: 11, trace: _tombstone()),
          exit(6, now, version: null, trace: utf8.encode(_anr)),
          for (final reason in [0, 1, 2, 3, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]) exit(reason, now),
        ],
      };
      final reports = await collect('android');
      expect(reports.map((r) => r['type']), ['AndroidNativeCrash.SIG11', 'AndroidANR']);
      expect(reports.map((r) => (r['frames'] as List).length), [2, 5]);
      expect(reports[1]['appVersion'], '9.9.9');
      expect(sent.join(), isNot(contains('secret-')));
    });

    test('系统没给 trace 时只报原因和时间', () async {
      native = {
        'exits': [exit(5, now, status: 6), exit(6, now)],
      };
      final reports = await collect('android');
      expect(reports.map((r) => (r['type'], (r['frames'] as List).length)), [('AndroidNativeCrash.SIG6', 0), ('AndroidANR', 0)]);
    });

    test('首次取 7 天内的，之后从处理到的时间点往后取，超过 7 天的丢弃', () async {
      final week = now.subtract(const Duration(days: 7));
      final last = now.subtract(const Duration(hours: 2));
      native = {
        'java': _java(week.subtract(const Duration(seconds: 1))),
        'exits': [exit(5, last, status: 11), exit(6, week.subtract(const Duration(seconds: 1)))],
      };
      expect((await collect('android')).map((r) => r['type']), ['AndroidNativeCrash.SIG11']);
      expect((calls.first.arguments as Map)['since'], week.millisecondsSinceEpoch);

      // 系统仍会给出同一条
      sent.clear();
      expect(await collect('android'), isEmpty);
      expect((calls.lastWhere((c) => c.method == 'collect').arguments as Map)['since'], last.millisecondsSinceEpoch);
    });

    test('iOS：每份诊断里的崩溃和卡死各一条，超过 7 天的丢弃', () async {
      native = {
        'diagnostics': [
          {'file': 'a.json', 'timestamp': now.millisecondsSinceEpoch, 'json': _metricKit(version: '1.0')},
          {'file': 'b.json', 'timestamp': now.subtract(const Duration(days: 8)).millisecondsSinceEpoch, 'json': _metricKit()},
        ],
      };
      final reports = await collect('ios');
      expect(reports.map((r) => (r['platform'], r['type'], r['appVersion'])),
          [('ios', 'iOSCrash.SIG11', '9.9.9'), ('ios', 'iOSHang', '9.9.9')]);
      // 进了队列才删，过期的也删；只删取到的那几个，期间新到的留着
      expect(queuedAtClear, hasLength(2));
      expect(calls.last.arguments, {'files': ['a.json', 'b.json']});
      expect(sent.join(), isNot(contains('secret-')));
    });

    test('Java 文件进了队列才删；没有东西时不删', () async {
      native = {'java': _java(now)};
      await collect('android');
      expect(queuedAtClear, hasLength(1));

      calls.clear();
      sent.clear();
      native = {'java': null, 'exits': <Object?>[]};
      await collect('android');
      expect(calls.map((c) => c.method), ['collect']);
    });

    test('没存进队列就不删，也不记时间点', () async {
      native = {'java': _java(now), 'exits': [exit(5, now, status: 11)]};
      await collectNativeCrashes(_FailingReporter(), now: () => now);
      expect(calls.map((c) => c.method), ['collect']);
      expect((await SharedPreferences.getInstance()).getInt('native_crash_since'), isNull);
    });

    test('超过 10 条时丢最旧的，和队列里原有的一起按时间排', () async {
      DateTime ago(int minutes) => now.subtract(Duration(minutes: minutes));
      String at(int minutes) => ago(minutes).toIso8601String();
      SharedPreferences.setMockInitialValues({
        'crash_queue': [jsonEncode({'occurredAt': at(1)})],
      });
      native = {
        // 系统按从新到旧给
        'exits': [for (var i = 2; i <= 13; i++) exit(5, ago(i), status: i)],
      };
      await collectNativeCrashes(reporter('android'), now: () => now);
      final queue = (await SharedPreferences.getInstance()).getStringList('crash_queue')!;
      expect(queue.map((b) => (jsonDecode(b) as Map)['occurredAt']), [for (var i = 10; i >= 1; i--) at(i)]);
    });

    test('处理到的时间点比现在还晚（调过系统时间）时当作没有', () async {
      SharedPreferences.setMockInitialValues({'native_crash_since': now.add(const Duration(days: 30)).millisecondsSinceEpoch});
      native = {'exits': [exit(5, now, status: 11)]};
      expect(await collect('android'), hasLength(1));
    });

    test('出错位置不同的两次崩溃都报，相同的只报一次', () async {
      Uint8List trace(int pc) => _tombstone(frames: [
            _frame(pc: 1, fn: 'abort', file: '/libc.so'),
            _frame(pc: pc, file: '$_apk!libflutter.so', id: 'fdf0a0a6f673cdcf'),
          ]);
      native = {
        'exits': [for (final pc in [16, 32, 16]) exit(5, now, status: 6, trace: trace(pc))],
      };
      expect(await collect('android'), hasLength(2));
    });

    test('最长的原生上报也不超过接口的 16KB', () async {
      final frame = _frame(pc: 1 << 40, fn: 'f' * 200, file: '/${'a' * 100}', id: 'a' * 64);
      native = {
        'exits': [exit(5, now, status: 11, trace: _tombstone(frames: List.filled(40, frame)))],
      };
      expect(await collect('android'), hasLength(1));
      sent.clear();
      native = {
        'java': _java(now, frames: List.filled(40, {'class': 'c' * 300, 'method': 'm' * 300, 'line': 10000000})),
      };
      expect(await collect('android'), hasLength(1));
    });

    test('通道没有实现、返回怪东西都不抛错', () async {
      for (final value in <Object?>[null, 1, {'java': 'oops', 'exits': [1, {}]}, {'diagnostics': [1, {'timestamp': 'x'}]}]) {
        native = value;
        expect(await collect('android'), isEmpty);
        expect(await collect('ios'), isEmpty);
      }
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null);
      await expectLater(collectNativeCrashes(reporter('android'), now: () => now), completes);
    });
  });
}
