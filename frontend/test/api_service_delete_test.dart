import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_error.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  group('ApiService.deleteTask', () {
    test('成功：发出 DELETE /tasks/<编号>，正常返回', () async {
      http.body = {'success': true};

      await ApiService().deleteTask('t1');

      expect(http.requests.single.method, 'DELETE');
      expect(http.requests.single.path, '/tasks/t1');
    });

    test('404 且带 task_not_found：任务已经不在了，当作成功，不抛错', () async {
      http.statusOf = (_) => 404;
      http.body = {'statusCode': 404, 'message': '任务不存在', 'code': 'task_not_found'};

      await ApiService().deleteTask('t1');
    });

    test('404 但没有 task_not_found（比如服务端还没有这个接口）：照常抛错', () async {
      http.statusOf = (_) => 404;
      http.body = {'statusCode': 404, 'message': 'Cannot DELETE /api/tasks/t1', 'error': 'Not Found'};

      await expectLater(ApiService().deleteTask('t1'), throwsA(isA<DioException>()));
    });

    test('400（高层级任务）：抛错，原因能被 errorMessageOf 取出来', () async {
      http.statusOf = (_) => 400;
      http.body = {'statusCode': 400, 'message': '只有日级任务可以在这里删除，年、月、周目标请对助手说'};

      final error = await ApiService().deleteTask('m1').then<Object?>((_) => null).catchError((Object e) => e);

      expect(error, isA<DioException>());
      expect(errorMessageOf(error!), '只有日级任务可以在这里删除，年、月、周目标请对助手说');
    });

    test('断网：抛错', () async {
      http.bodyOf = (o) => throw DioException.connectionError(requestOptions: o, reason: 'offline');

      await expectLater(ApiService().deleteTask('t1'), throwsA(isA<DioException>()));
    });
  });

  group('isTaskNotFound', () {
    test('只认 404 加 task_not_found', () {
      expect(isTaskNotFound(apiError(404, {'code': 'task_not_found'})), isTrue);
      expect(isTaskNotFound(apiError(404, {'message': 'Not Found'})), isFalse);
      expect(isTaskNotFound(apiError(400, {'code': 'task_not_found'})), isFalse);
      expect(isTaskNotFound(apiError(404, {'code': 'something_else'})), isFalse);
      expect(isTaskNotFound(Exception('x')), isFalse);
    });
  });
}
