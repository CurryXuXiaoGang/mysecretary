import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });
  tearDown(() => AppLanguage.current = 'zh');

  test('每个请求带当前语言，登录前的接口也一样', () async {
    http.body = {'resendAfterSeconds': 60};
    AppLanguage.current = 'en';
    await ApiService().sendEmailCode('a@example.com', 'register');
    expect(http.requests.single.headers['Accept-Language'], 'en');
  });

  test('发聊天消息也带当前语言', () async {
    AppLanguage.current = 'en';
    await ApiService().sendMessage('hi').drain<void>();
    expect(http.requests.single.headers['Accept-Language'], 'en');
  });

  test('语言切换后的下一个请求立刻用新语言', () async {
    http.body = {'resendAfterSeconds': 60};
    AppLanguage.current = 'en';
    await ApiService().sendEmailCode('a@example.com', 'register');
    AppLanguage.current = 'zh';
    await ApiService().sendEmailCode('a@example.com', 'register');
    expect(http.requests.map((r) => r.headers['Accept-Language']), ['en', 'zh']);
  });
}
