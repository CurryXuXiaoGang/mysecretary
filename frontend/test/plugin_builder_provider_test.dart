import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/providers/plugin_builder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('切换界面语言后重新取用途和例子，请求带新的语言', () async {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
    final http = FakeHttp()
      ..body = {'canCreate': true, 'purposes': [], 'colors': <String>[], 'limits': <String, int>{}};
    ApiService().init(httpClientAdapter: http);
    final container = ProviderContainer(
      overrides: [languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh'))],
    );
    addTearDown(container.dispose);
    container.listen(pluginBuilderInfoProvider, (_, __) {});
    await container.read(pluginBuilderInfoProvider.future);
    await container.read(languageProvider.notifier).choose('en');
    await container.read(pluginBuilderInfoProvider.future);
    expect(http.requests.map((r) => r.headers['Accept-Language']), ['zh', 'en']);
  });
}
