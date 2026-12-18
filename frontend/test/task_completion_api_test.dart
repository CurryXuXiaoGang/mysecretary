import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_error.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  test('勾选：PATCH /tasks/:id/completion，请求体带目标状态，返回更新后的任务', () async {
    http.body = taskToJson(makeTask(id: '7', status: 2));

    final task = await ApiService().setTaskCompletion('7', true);

    final request = http.requests.single;
    expect(request.method, 'PATCH');
    expect(request.path, '/tasks/7/completion');
    expect(request.data, {'completed': true});
    expect(task.id, '7');
    expect(task.status, 2);
  });

  test('取消勾选：请求体 completed 为 false', () async {
    http.body = taskToJson(makeTask(id: '7', status: 1));

    final task = await ApiService().setTaskCompletion('7', false);

    expect(http.requests.single.data, {'completed': false});
    expect(task.status, 1);
  });

  test('服务端 400：抛出错误，中文提示被 errorMessageOf 原样取出', () async {
    http.statusOf = (_) => 400;
    http.body = {'statusCode': 400, 'message': '只有日级任务可以勾选完成'};

    Object? error;
    try {
      await ApiService().setTaskCompletion('7', true);
    } catch (e) {
      error = e;
    }

    expect(error, isNotNull);
    expect(errorMessageOf(error!), '只有日级任务可以勾选完成');
  });

  test('服务端 404：错误提示是「任务不存在」', () async {
    http.statusOf = (_) => 404;
    http.body = {'statusCode': 404, 'message': '任务不存在'};

    Object? error;
    try {
      await ApiService().setTaskCompletion('7', true);
    } catch (e) {
      error = e;
    }

    expect(errorMessageOf(error!), '任务不存在');
  });
}
