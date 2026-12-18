import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';

class FakeHttp implements HttpClientAdapter {
  final requests = <RequestOptions>[];
  int Function(RequestOptions options) statusOf = (_) => 200;
  Object body = const {'tasks': [], 'marks': {}, 'success': true};
  Object Function(RequestOptions options)? bodyOf;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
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
