import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart' show NetworkImageLoadException;
import 'package:http/http.dart' show ClientException;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:web_socket_channel/web_socket_channel.dart' show WebSocketChannelException;

import '../../config/app_config.dart';
import '../analytics/usage.dart';
import '../analytics/usage_events.dart';
import '../api_service.dart' show RecipeInvalidException;
import '../page_tracker.dart';
import 'stack_parser.dart';

// App 的 Dart 层崩溃上报。只发类型名和堆栈位置，不发错误消息；上报自身的任何异常都吞掉。

/// 发一条上报，返回 HTTP 状态码；网络不通时抛异常
typedef CrashSender = Future<int?> Function(String body);

/// 一条已经组好的记录：系统记下的上一次崩溃或无响应。[version] 是出事时的版本，没有就用当前版本
typedef CrashRecord = ({String type, List<CrashFrame> frames, String? version, DateTime at});

const _queueKey = 'crash_queue';
const _maxQueue = 10;
const _maxAge = Duration(days: 7);
// 上次运行停在哪一页系统不知道
const _unknownPage = '/unknown';
final _appFrame = RegExp(r'^(package:mysecretary/|java:com\.curryxu\.|so:lib(app|flutter)\.so$|macho:(Runner|App|Flutter)$)');
const _timeout = Duration(seconds: 10);
final _versionPattern = RegExp(r'^\d{1,4}\.\d{1,4}\.\d{1,4}(\+\d{1,10})?$');

/// 独立的 Dio：不挂令牌和续期拦截器，上报不能触发登录跳转
CrashSender dioCrashSender([Dio? dio]) {
  final client = dio ?? Dio();
  client.options
    ..connectTimeout = _timeout
    ..sendTimeout = _timeout
    ..receiveTimeout = _timeout;
  return (body) async {
    final response = await client.post<void>(
      '${AppConfig.apiBaseUrl}/client-errors',
      data: body,
      options: Options(contentType: 'application/json', validateStatus: (_) => true),
    );
    return response.statusCode;
  };
}

/// 上报用的平台名；不该启用时返回 null
String? crashPlatformName({required bool release, required bool web, required TargetPlatform target}) {
  if (!release || web) return null;
  return switch (target) {
    TargetPlatform.android => 'android',
    TargetPlatform.iOS => 'ios',
    _ => null,
  };
}

/// 安装包的版本，如 1.0.0+12
Future<String> packageVersion() async {
  final info = await PackageInfo.fromPlatform();
  final full = '${info.version}+${info.buildNumber}';
  return _versionPattern.hasMatch(full) ? full : info.version;
}

// 断网、超时、图片加载失败、接口返回的错误不是程序错误
bool _isExpected(Object error) =>
    error is DioException ||
    error is RecipeInvalidException ||
    error is SocketException ||
    error is HttpException ||
    error is TimeoutException ||
    error is WebSocketException ||
    error is TlsException || // 含 HandshakeException
    error is WebSocketChannelException ||
    error is ClientException ||
    error is NetworkImageLoadException;

class CrashReporter {
  CrashReporter({
    required this.platform,
    CrashSender? send,
    Future<String> Function()? readVersion,
    DateTime Function()? now,
    String Function()? page,
  })  : _send = send ?? dioCrashSender(),
        _readVersion = readVersion ?? packageVersion,
        _now = now ?? DateTime.now,
        _page = page ?? (() => PageTracker.current);

  final String platform;
  final CrashSender _send;
  final Future<String> Function() _readVersion;
  final DateTime Function() _now;
  final String Function() _page;

  final _seen = <String>{};
  final _sending = <String>{};
  late final Future<String> _version = _loadVersion();

  Future<void> capture(Object error, StackTrace? stack) async {
    try {
      if (_isExpected(error)) return;
      final cleaned = error.runtimeType.toString().replaceAll(RegExp(r'[^A-Za-z0-9_.$<>]'), '');
      final type = cleaned.isEmpty ? 'Error' : (cleaned.length > 80 ? cleaned.substring(0, 80) : cleaned);
      var errorText = '';
      try {
        errorText = error.toString();
      } catch (_) {}
      final frames = parseDartStack(stack?.toString() ?? '', errorText: errorText);

      if (!_firstTime(type, frames)) return;
      // 使用统计里只记出过错，不带任何细节，两边也不互相带编号
      Usage.record(UsageEvent.appError, {'kind': 'dart'});

      // 页面和时间按出错这一刻记，之后的等待不影响
      final page = _page();
      final occurredAt = _now().toUtc().toIso8601String();
      final body = jsonEncode({
        'platform': platform,
        'type': type,
        'frames': frames,
        'page': page,
        'appVersion': await _version,
        'occurredAt': occurredAt,
      });
      final prefs = await SharedPreferences.getInstance();
      // 读和写之间不能有 await，否则同时出的两个错误会互相盖掉
      await _write(prefs, [..._read(prefs), body]);
      await _deliver(body);
    } catch (_) {
      // 不能让上报再产生错误
    }
  }

  /// 把上一次运行留下的记录存进队列，由之后的 [flush] 发。存不进去会抛错，调用方据此留着原始文件
  Future<void> storeRecords(List<CrashRecord> records) async {
    final version = await _version;
    final prefs = await SharedPreferences.getInstance();
    final bodies = [
      for (final record in records)
        if (_firstTime(record.type, record.frames))
          jsonEncode({
            'platform': platform,
            'type': record.type,
            'frames': record.frames,
            'page': _unknownPage,
            'appVersion': _versionPattern.hasMatch(record.version ?? '') ? record.version : version,
            'occurredAt': record.at.toUtc().toIso8601String(),
          }),
    ];
    if (bodies.isEmpty) return;
    // 按出事时间排，超过上限时丢的是最旧的
    DateTime at(String body) => DateTime.parse((jsonDecode(body) as Map)['occurredAt'] as String);
    final queue = [..._read(prefs), ...bodies]..sort((a, b) => at(a).compareTo(at(b)));
    if (!await _write(prefs, queue)) throw StateError('crash queue');
    for (final _ in bodies) {
      Usage.record(UsageEvent.appError, {'kind': 'native'});
    }
  }

  /// 同一次运行里同一处错误只报一次
  bool _firstTime(String type, List<CrashFrame> frames) {
    final top = frames.where((f) => _appFrame.hasMatch(f['file'] as String)).firstOrNull ?? frames.firstOrNull;
    return _seen.add('$type ${top?['file']}:${top?['line']}:${top?['col']}');
  }

  Future<void> captureFlutter(FlutterErrorDetails details) async {
    if (details.silent) return;
    await capture(details.exception, details.stack);
  }

  /// 补发上次没发出去的
  Future<void> flush() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final queue = _read(prefs);
      await _write(prefs, queue);
      for (final body in queue) {
        // 补发期间它可能已经由出错时的那次发送发掉了
        if (_read(prefs).contains(body)) await _deliver(body);
      }
    } catch (_) {}
  }

  /// 提前读好版本号，出错时「先存」不用再等平台调用
  Future<void> preloadVersion() => _version;

  Future<String> _loadVersion() async {
    try {
      final version = await _readVersion();
      if (_versionPattern.hasMatch(version)) return version;
    } catch (_) {}
    return '0.0.0';
  }

  Future<void> _deliver(String body) async {
    if (!_sending.add(body)) return;
    try {
      final status = await _send(body);
      // 收下了或明确拒绝才删；其余留到下次启动
      if (status == 204 || status == 400) {
        final prefs = await SharedPreferences.getInstance();
        await _write(prefs, _read(prefs).where((other) => other != body).toList());
      }
    } catch (_) {
      // 断网：留在队列里
    } finally {
      _sending.remove(body);
    }
  }

  /// 队列里还有效的：读得懂、7 天以内、最多 10 条
  List<String> _read(SharedPreferences prefs) {
    try {
      final oldest = _now().subtract(_maxAge);
      final valid = (prefs.getStringList(_queueKey) ?? []).where((body) {
        try {
          final at = DateTime.parse((jsonDecode(body) as Map)['occurredAt'] as String);
          return !at.isBefore(oldest);
        } catch (_) {
          return false;
        }
      }).toList();
      return _last(valid);
    } catch (_) {
      return [];
    }
  }

  Future<bool> _write(SharedPreferences prefs, List<String> queue) => prefs.setStringList(_queueKey, _last(queue));

  List<String> _last(List<String> list) => list.length > _maxQueue ? list.sublist(list.length - _maxQueue) : list;
}

/// 挂上框架错误和未捕获异步错误两个钩子（原来的处理照常执行）。先用 [collectPrevious] 把上一次的原生崩溃收进队列，
/// 再统一补发：断网时补发要等超时，这期间再崩一次会盖掉还没收的记录
void installCrashReporting(CrashReporter reporter, {Future<void> Function()? collectPrevious}) {
  final previousFlutter = FlutterError.onError;
  FlutterError.onError = (details) {
    previousFlutter?.call(details);
    unawaited(reporter.captureFlutter(details));
  };
  final previousPlatform = PlatformDispatcher.instance.onError;
  PlatformDispatcher.instance.onError = (error, stack) {
    unawaited(reporter.capture(error, stack));
    // false：仍按原来的方式打印
    return previousPlatform?.call(error, stack) ?? false;
  };
  unawaited(reporter.preloadVersion());
  unawaited(() async {
    try {
      await collectPrevious?.call();
    } catch (_) {}
    await reporter.flush();
  }());
}
