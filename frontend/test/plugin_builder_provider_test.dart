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

  test('没取到的不留着：离开列表再进来会重新取，"新建插件"不会一直不见；取到了就不再取', () async {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
    var broken = true;
    final http = FakeHttp()
      ..statusOf = ((_) => broken ? 500 : 200)
      ..body = {'canCreate': true, 'purposes': [], 'colors': <String>[], 'limits': <String, int>{}};
    ApiService().init(httpClientAdapter: http);
    final container = ProviderContainer(
      overrides: [languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh'))],
    );
    addTearDown(container.dispose);
    /// 进一次列表页再离开
    Future<bool> visit() async {
      final page = container.listen(pluginBuilderInfoProvider, (_, __) {});
      try {
        return (await container.read(pluginBuilderInfoProvider.future)).canCreate;
      } catch (_) {
        return false;
      } finally {
        page.close();
        await container.pump();
      }
    }
    expect(await visit(), isFalse);
    broken = false;
    expect(await visit(), isTrue);
    final requests = http.requests.length;
    expect(await visit(), isTrue);
    expect(http.requests, hasLength(requests));
  });
}
