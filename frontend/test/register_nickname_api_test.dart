import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('注册请求体里带 nickname', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final http = FakeHttp();
    ApiService().init(httpClientAdapter: http);

    await ApiService().register('a@example.com', '123456', 'Passw0rd1', '小明');

    final data = http.requests.single.data as Map;
    expect(data['nickname'], '小明');
    expect(data['email'], 'a@example.com');
    expect(data['code'], '123456');
  });
}
