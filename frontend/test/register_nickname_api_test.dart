import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('注册发给登录服务，带 nickname、协议版本和 X-Client', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final http = FakeHttp();
    ApiService().init(httpClientAdapter: http);

    await ApiService().register('a@example.com', '123456', 'Passw0rd1', '小明', '2026-12-25');

    final data = http.requests.single.data as Map;
    expect(data['nickname'], '小明');
    expect(data['email'], 'a@example.com');
    expect(data['code'], '123456');
    expect(data['termsVersion'], '2026-12-25');
    expect(http.requests.single.uri.toString(), 'https://curryxu.com/api/auth/register');
    expect(http.requests.single.headers['X-Client'], 'app');
  });
}
