import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() => SharedPreferences.setMockInitialValues({}));
  tearDown(() => AppLanguage.current = 'zh');

  test('全新安装：跟随系统语言', () async {
    final en = LanguageNotifier(system: 'en');
    await en.load();
    expect(en.state.code, 'en');
    expect(LanguageNotifier(system: 'zh').state.code, 'zh');
  });

  test('老账号没有本机选择：用服务端记录，不看系统语言', () async {
    final n = LanguageNotifier(system: 'en');
    await n.load();
    n.onServerLanguage('zh');
    expect(n.state.code, 'zh');
  });

  test('本机明确选择优先于服务端记录', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'en'});
    final n = LanguageNotifier(system: 'zh');
    await n.load();
    n.onServerLanguage('zh');
    expect(n.state.code, 'en');
  });

  test('退出登录后不再用服务端记录', () async {
    final n = LanguageNotifier(system: 'en');
    await n.load();
    n.onServerLanguage('zh');
    n.onServerLanguage(null);
    expect(n.state.code, 'en');
  });

  test('英文系统上新注册的账号：服务端记录是 en，界面保持英文', () async {
    final n = LanguageNotifier(system: 'en');
    await n.load();
    n.onServerLanguage('en');
    expect(n.state.code, 'en');
  });

  test('选择会持久化，重启后仍在', () async {
    final first = LanguageNotifier(system: 'en');
    await first.choose('zh');
    final second = LanguageNotifier(system: 'en');
    await second.load();
    expect(second.state.explicit, 'zh');
    expect(second.state.code, 'zh');
  });

  test('本机保存的值不是 zh 或 en 时忽略', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'fr'});
    final n = LanguageNotifier(system: 'en');
    await n.load();
    expect(n.state.explicit, isNull);
    expect(n.state.code, 'en');
  });

  test('AppLanguage.current 总是跟着状态走', () async {
    final n = LanguageNotifier(system: 'zh');
    expect(AppLanguage.current, 'zh');
    await n.choose('en');
    expect(AppLanguage.current, 'en');
  });

  test('选择之后同步到服务端', () async {
    final synced = <String>[];
    final n = LanguageNotifier(system: 'zh', syncToServer: (code) async => synced.add(code));
    await n.choose('en');
    expect(synced, ['en']);
  });

  test('同步失败不影响本机选择', () async {
    final n = LanguageNotifier(system: 'zh', syncToServer: (_) async => throw Exception('offline'));
    await n.choose('en');
    expect(n.state.code, 'en');
  });

  test('syncIfNeeded：有本机选择且与服务端不同才同步', () async {
    final synced = <String>[];
    final n = LanguageNotifier(system: 'zh', syncToServer: (code) async => synced.add(code));
    await n.syncIfNeeded('zh');
    expect(synced, isEmpty);
    await n.choose('en');
    synced.clear();
    await n.syncIfNeeded('en');
    expect(synced, isEmpty);
    await n.syncIfNeeded('zh');
    expect(synced, ['en']);
  });

  test('AppUser.language 缺失时是 zh', () {
    expect(AppUser.fromJson({'id': '1'}).language, 'zh');
    expect(AppUser.fromJson({'id': '1', 'language': 'en'}).language, 'en');
  });
}
