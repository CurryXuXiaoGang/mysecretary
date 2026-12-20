import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/legal_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp()..body = {'version': '2026-12-03', 'html': '<p>x</p>', 'language': 'en'};
    ApiService().init(httpClientAdapter: http);
  });
  tearDown(() => AppLanguage.current = 'zh');

  test('英文界面读取协议时带 Accept-Language: en', () async {
    AppLanguage.current = 'en';
    final terms = await LegalService().fetchTerms();
    await LegalService().fetchPrivacy();
    expect(terms['language'], 'en');
    expect(http.requests.map((r) => r.headers['Accept-Language']), ['en', 'en']);
    expect(http.requests.map((r) => r.path), ['/legal/terms', '/legal/privacy']);
  });

  test('已确认的版本不记语言：切换语言后仍是已确认', () async {
    final service = LegalService();
    await service.setLatestKnownTermsVersion('2026-12-03');
    AppLanguage.current = 'en';
    await service.agreeToTerms('2026-12-03');
    AppLanguage.current = 'zh';

    expect(await service.getLocalAgreedVersion(), '2026-12-03');
    expect(await service.getLocalAgreedVersion(), await service.getLatestKnownTermsVersion());
  });

  test('同意接口的请求体只有版本号，没有语言', () async {
    AppLanguage.current = 'en';
    await LegalService().agreeToTerms('2026-12-03');
    final post = http.requests.singleWhere((r) => r.path == '/legal/agree');
    expect(post.data, equals({'version': '2026-12-03'}));
  });
}
