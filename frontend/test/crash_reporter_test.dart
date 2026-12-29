import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' show ClientException;
import 'package:mysecretary/config/app_config.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/crash/crash_reporter.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

StackTrace _stack([int line = 12]) => StackTrace.fromString('#0      ChatPage.build (package:mysecretary/pages/chat/chat_page.dart:$line:5)\n');

class _Secret implements Exception {
  @override
  String toString() => '用户的秘密 top-secret';
}

class _Adapter implements HttpClientAdapter {
  RequestOptions? request;
  String? body;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    request = options;
    body = utf8.decode([for (final chunk in await requestStream!.toList()) ...chunk]);
    return ResponseBody.fromString('', 429);
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  final sent = <String>[];
  int? status;
  var now = DateTime.utc(2026, 12, 29, 1, 2, 3);

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    sent.clear();
    status = 204;
    now = DateTime.utc(2026, 12, 29, 1, 2, 3);
  });

  CrashReporter reporter({CrashSender? send, Future<String> Function()? readVersion}) => CrashReporter(
        platform: 'android',
        send: send ??
            (body) async {
              sent.add(body);
              if (status == null) throw const SocketException('offline');
              return status;
            },
        readVersion: readVersion ?? () async => '1.2.3+45',
        now: () => now,
        page: () => '/task/:id',
      );

  Future<List<String>> queue() async => (await SharedPreferences.getInstance()).getStringList('crash_queue') ?? [];

  Map<String, dynamic> decode(String body) => jsonDecode(body) as Map<String, dynamic>;

  test('请求体按接口契约，不带错误消息原文', () async {
    await reporter().capture(_Secret(), _stack());
    expect(decode(sent.single), {
      'platform': 'android',
      'type': '_Secret',
      'frames': [
        {'fn': 'ChatPage.build', 'file': 'package:mysecretary/pages/chat/chat_page.dart', 'line': 12, 'col': 5},
      ],
      'page': '/task/:id',
      'appVersion': '1.2.3+45',
      'occurredAt': '2026-12-29T01:02:03.000Z',
    });
  });

  test('堆栈文本里拼了消息原文也不进请求体', () async {
    final error = StateError('#0      leaked_words (package:leak/words.dart:1:1)');
    await reporter().capture(error, StackTrace.fromString('$error\n${_stack()}'));
    expect(sent.single, isNot(contains('leak')));
    expect(decode(sent.single)['frames'], hasLength(1));
  });

  test('类型名清洗泛型里的空格，超长截断', () async {
    await reporter().capture(<String, int>{}, _stack());
    final type = decode(sent.single)['type'] as String;
    expect(type, matches(RegExp(r'^[A-Za-z0-9_.$<>]{1,80}$')));
    expect(type, contains('<Stringint>'));
  });

  test('没有堆栈照样报，frames 为空', () async {
    await reporter().captureFlutter(FlutterErrorDetails(exception: StateError('x')));
    expect(decode(sent.single)['frames'], isEmpty);
    expect(decode(sent.single)['type'], 'StateError');
  });

  test('最长的上报也不超过接口的 16KB', () async {
    final line = '#0      ${'f' * 200} (package:mysecretary/${'a' * 175}.dart:10000000:10000000)';
    await reporter().capture(StateError('x'), StackTrace.fromString(List.filled(40, line).join('\n')));
    expect(decode(sent.single)['frames'], hasLength(30));
    expect(utf8.encode(sent.single).length, lessThan(16 * 1024));
  });

  test('网络类、图片加载和静默错误不上报', () async {
    final r = reporter();
    for (final error in <Object>[
      DioException(requestOptions: RequestOptions()),
      const SocketException('x'),
      const HttpException('x'),
      TimeoutException('x'),
      const WebSocketException('x'),
      const HandshakeException('x'),
      WebSocketChannelException('x'),
      ClientException('x'),
      NetworkImageLoadException(statusCode: 404, uri: Uri.parse('https://x.test/a.png')),
      const RecipeInvalidException([]), // 接口错误响应
    ]) {
      await r.capture(error, _stack());
      await r.captureFlutter(FlutterErrorDetails(exception: error, stack: _stack()));
    }
    await r.captureFlutter(FlutterErrorDetails(exception: StateError('x'), stack: _stack(), silent: true));
    expect(sent, isEmpty);
    expect(await queue(), isEmpty);
  });

  test('204 和 400 删除', () async {
    for (final code in [204, 400]) {
      status = code;
      await reporter().capture(StateError('x'), _stack(code));
      expect(await queue(), isEmpty, reason: '$code');
    }
    expect(sent, hasLength(2));
  });

  test('离线、429、5xx 保留，下次启动补发，带出错当时的版本和时间', () async {
    var line = 1;
    for (final code in <int?>[null, 429, 503]) {
      status = code;
      await reporter().capture(StateError('x'), _stack(line++));
    }
    expect(await queue(), hasLength(3));

    sent.clear();
    status = 204;
    now = now.add(const Duration(days: 1));
    await reporter(readVersion: () async => '9.9.9').flush();
    expect(sent, hasLength(3));
    expect(decode(sent.first)['appVersion'], '1.2.3+45');
    expect(decode(sent.first)['occurredAt'], '2026-12-29T01:02:03.000Z');
    expect(await queue(), isEmpty);
  });

  test('发送前就已经存进本机', () async {
    var stored = <String>[];
    await reporter(send: (body) async {
      stored = await queue();
      return 204;
    }).capture(StateError('x'), _stack());
    expect(stored, hasLength(1));
  });

  test('队列最多 10 条，丢最旧的', () async {
    status = null;
    final r = reporter();
    for (var i = 1; i <= 12; i++) {
      await r.capture(StateError('x'), _stack(i));
    }
    final lines = (await queue()).map((s) => (decode(s)['frames'] as List).first['line']).toList();
    expect(lines, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test('超过 7 天的丢弃，读不懂的也丢弃', () async {
    status = null;
    await reporter().capture(StateError('x'), _stack());
    final old = (await queue()).single;
    (await SharedPreferences.getInstance()).setStringList('crash_queue', [old, 'not json', '{}']); // ignore: unawaited_futures
    sent.clear();
    now = now.add(const Duration(days: 7, seconds: 1));
    await reporter().flush();
    expect(sent, isEmpty);
    expect(await queue(), isEmpty);
  });

  test('同一处错误一次运行只发一次', () async {
    final r = reporter();
    await Future.wait([for (var i = 0; i < 100; i++) r.capture(StateError('$i'), _stack())]);
    expect(sent, hasLength(1));
    // 第一个应用帧相同，框架帧不同也算同一处
    await r.capture(StateError('x'), StackTrace.fromString('#0      a (dart:core/a.dart:1:1)\n${_stack()}'));
    expect(sent, hasLength(1));
    await r.capture(ArgumentError('x'), _stack());
    await r.capture(StateError('x'), _stack(13));
    expect(sent, hasLength(3));
  });

  test('正在发的那条，补发时不再发一遍', () async {
    final reply = Completer<int>();
    final r = reporter(send: (body) {
      sent.add(body);
      return reply.future;
    });
    final first = r.capture(StateError('x'), _stack());
    await pumpEventQueue();
    final second = r.flush();
    await pumpEventQueue();
    reply.complete(204);
    await Future.wait([first, second]);
    expect(sent, hasLength(1));
  });

  test('补发轮到某条时它已经发掉了，不再发一遍', () async {
    status = null;
    await reporter().capture(StateError('x'), _stack(1)); // 上次留下的
    final replies = <Completer<int>>[];
    sent.clear();
    final r = reporter(send: (body) {
      sent.add(body);
      replies.add(Completer<int>());
      return replies.last.future;
    });
    final capture = r.capture(StateError('x'), _stack(2));
    await pumpEventQueue();
    final flush = r.flush(); // 读到两条，先发旧的
    await pumpEventQueue();
    replies[0].complete(204); // 新的那条先发完、已删除
    await capture;
    replies[1].complete(204);
    await pumpEventQueue();
    for (final reply in replies.skip(2)) {
      reply.complete(204);
    }
    await flush;
    expect(sent, hasLength(2));
  });

  test('版本号读不到或格式不对时用 0.0.0', () async {
    await reporter(readVersion: () async => throw StateError('no plugin')).capture(StateError('x'), _stack(1));
    await reporter(readVersion: () async => 'dev').capture(StateError('x'), _stack(2));
    expect(sent.map((s) => decode(s)['appVersion']), ['0.0.0', '0.0.0']);
  });

  test('发送函数抛错、toString 抛错都不外泄', () async {
    final r = reporter(send: (_) => throw StateError('boom'));
    await expectLater(r.capture(StateError('x'), _stack()), completes);
    await expectLater(r.flush(), completes);
    expect(await queue(), hasLength(1));
    await expectLater(reporter().capture(_Unprintable(), _stack(2)), completes);
    expect(decode(sent.single)['type'], '_Unprintable');
  });

  test('默认发送：独立 Dio，不带令牌，10 秒超时，任何状态码都原样返回', () async {
    final adapter = _Adapter();
    final dio = Dio()..httpClientAdapter = adapter;
    expect(await dioCrashSender(dio)('{"a":1}'), 429);
    expect(adapter.body, '{"a":1}');
    expect(adapter.request!.uri.toString(), '${AppConfig.apiBaseUrl}/client-errors');
    expect(adapter.request!.contentType, 'application/json');
    final headers = adapter.request!.headers.keys.map((k) => k.toLowerCase());
    expect(headers, isNot(contains('authorization')));
    expect(headers, isNot(contains('cookie')));
    expect(adapter.request!.connectTimeout, const Duration(seconds: 10));
    expect(adapter.request!.receiveTimeout, const Duration(seconds: 10));
    expect(adapter.request!.sendTimeout, const Duration(seconds: 10));
  });

  test('只在发布版的 Android 和 iOS 上启用', () {
    String? name(TargetPlatform target, {bool release = true, bool web = false}) =>
        crashPlatformName(release: release, web: web, target: target);
    expect(name(TargetPlatform.android), 'android');
    expect(name(TargetPlatform.iOS), 'ios');
    expect(name(TargetPlatform.android, release: false), isNull);
    expect(name(TargetPlatform.android, web: true), isNull);
    expect(name(TargetPlatform.macOS), isNull);
  });

  group('安装钩子', () {
    test('两类钩子的错误都上报，原来的处理照常', () async {
      final oldFlutter = FlutterError.onError;
      final oldPlatform = PlatformDispatcher.instance.onError;
      addTearDown(() {
        FlutterError.onError = oldFlutter;
        PlatformDispatcher.instance.onError = oldPlatform;
      });
      final printed = <Object>[];
      FlutterError.onError = (details) => printed.add(details.exception);
      PlatformDispatcher.instance.onError = null;

      installCrashReporting(reporter());
      FlutterError.onError!(FlutterErrorDetails(exception: StateError('x'), stack: _stack(1)));
      final handled = PlatformDispatcher.instance.onError!(ArgumentError('x'), _stack(2));
      await pumpEventQueue();

      expect(handled, isFalse);
      expect(printed, hasLength(1));
      expect(sent.map((s) => decode(s)['type']), unorderedEquals(['StateError', 'ArgumentError']));
    });

    test('装好时就读版本号，出错时不用再等', () async {
      final oldFlutter = FlutterError.onError;
      final oldPlatform = PlatformDispatcher.instance.onError;
      addTearDown(() {
        FlutterError.onError = oldFlutter;
        PlatformDispatcher.instance.onError = oldPlatform;
      });
      var reads = 0;
      installCrashReporting(reporter(readVersion: () async {
        reads++;
        return '1.2.3';
      }));
      await pumpEventQueue();
      expect(reads, 1);
    });

    test('先收上一次的原生崩溃，再统一补发；收集失败也照样补发', () async {
      final oldFlutter = FlutterError.onError;
      final oldPlatform = PlatformDispatcher.instance.onError;
      addTearDown(() {
        FlutterError.onError = oldFlutter;
        PlatformDispatcher.instance.onError = oldPlatform;
      });
      status = null;
      await reporter().capture(StateError('x'), _stack());
      sent.clear();
      status = 204;
      int? sentBefore;
      installCrashReporting(reporter(), collectPrevious: () async {
        await pumpEventQueue();
        sentBefore = sent.length;
        throw StateError('x');
      });
      await pumpEventQueue(times: 60);
      expect(sentBefore, 0);
      expect(sent, hasLength(1));
    });

    test('返回原来处理的返回值，装好后补发队列', () async {
      final oldFlutter = FlutterError.onError;
      final oldPlatform = PlatformDispatcher.instance.onError;
      addTearDown(() {
        FlutterError.onError = oldFlutter;
        PlatformDispatcher.instance.onError = oldPlatform;
      });
      status = null;
      await reporter().capture(StateError('x'), _stack());
      sent.clear();
      status = 204;
      PlatformDispatcher.instance.onError = (_, __) => true;

      installCrashReporting(reporter());
      await pumpEventQueue();
      expect(sent, hasLength(1));
      expect(PlatformDispatcher.instance.onError!(const SocketException('x'), _stack()), isTrue);
    });
  });
}

class _Unprintable {
  @override
  String toString() => throw StateError('nope');
}
