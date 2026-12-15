import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_error.dart';
import 'package:mysecretary/services/api_service.dart';

// 假服务端：记下所有请求，按设定的状态码和内容回复
class _FakeServer implements HttpClientAdapter {
  final requests = <RequestOptions>[];
  int status = 201;
  Object body = {'id': '1'};

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    requests.add(options);
    return ResponseBody.fromString(jsonEncode(body), status, headers: {Headers.contentTypeHeader: ['application/json']});
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late _FakeServer server;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    server = _FakeServer();
    ApiService().init(httpClientAdapter: server);
  });

  test('提交反馈：POST /feedback，请求体带内容、分类、平台和版本号', () async {
    await ApiService().submitFeedback(content: '日历页点今天没反应', category: 'idea', platform: 'android', appVersion: '1.0.0');

    final request = server.requests.single;
    expect(request.method, 'POST');
    expect(request.path, '/feedback');
    expect(request.data, {'content': '日历页点今天没反应', 'category': 'idea', 'platform': 'android', 'appVersion': '1.0.0'});
  });

  test('平台和版本号为空时不放进请求体', () async {
    await ApiService().submitFeedback(content: '按钮点不动', category: 'bug');

    expect(server.requests.single.data, {'content': '按钮点不动', 'category': 'bug'});
  });

  test('服务端 429：错误里的中文提示被 errorMessageOf 原样取出', () async {
    server
      ..status = 429
      ..body = {'statusCode': 429, 'message': '今天提交次数已达上限，请明天再试'};

    final error = await ApiService().submitFeedback(content: 'x', category: 'bug').then<Object?>((_) => null, onError: (Object e) => e);

    expect(error, isA<DioException>());
    expect(errorMessageOf(error!), '今天提交次数已达上限，请明天再试');
  });
}
