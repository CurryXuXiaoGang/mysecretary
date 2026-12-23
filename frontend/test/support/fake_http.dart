import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';

class FakeHttp implements HttpClientAdapter {
  final requests = <RequestOptions>[];
  int Function(RequestOptions options) statusOf = (_) => 200;
  Object body = const {'tasks': [], 'marks': {}, 'success': true};
  Object Function(RequestOptions options)? bodyOf;
  /// 可选钩子：在记录请求并返回响应之前等待（用于测试"请求进行中"的 UI 状态）
  Future<void> Function(RequestOptions options)? beforeFetch;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    if (beforeFetch != null) await beforeFetch!(options);
    requests.add(options);
    return ResponseBody.fromString(
      jsonEncode(bodyOf?.call(options) ?? body),
      statusOf(options),
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}
