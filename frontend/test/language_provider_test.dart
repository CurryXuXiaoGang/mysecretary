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

  // load() 自动补同步：服务端已知时，load() 结束后若本机选择与服务端不同则立即同步
  test('load() 读到本机 en、服务端已是 zh：load 结束后自动同步一次', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'en'});
    final synced = <String>[];
    final n = LanguageNotifier(system: 'zh', syncToServer: (code) async => synced.add(code));
    n.onServerLanguage('zh'); // 服务端先到达（模拟 fireImmediately 场景）
    await n.load();           // load 后 explicit = 'en'，server = 'zh' → 应触发同步
    expect(synced, ['en']);
  });

  test('load() 读到本机 en、服务端也是 en：load 结束后不同步', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'en'});
    final synced = <String>[];
    final n = LanguageNotifier(system: 'zh', syncToServer: (code) async => synced.add(code));
    n.onServerLanguage('en');
    await n.load();
    expect(synced, isEmpty);
  });

  test('load() 读到本机 en、服务端未知（null）：load 结束后不同步', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'en'});
    final synced = <String>[];
    final n = LanguageNotifier(system: 'zh', syncToServer: (code) async => synced.add(code));
    // 不调用 onServerLanguage，server 仍为 null（load 在 checkAuth 之前）
    await n.load();
    expect(synced, isEmpty);
  });

  test('onChanged：选择语言时调用一次，值没变时不调用', () async {
    final calls = <String>[];
    final n = LanguageNotifier(system: 'zh', onChanged: (code) => calls.add(code));
    await n.choose('en');
    expect(calls, ['en']);
    await n.choose('en'); // same code, should not call again
    expect(calls, ['en']);
  });

  test('load() 无本机选择、服务端 zh：load 结束后不同步（不推送系统语言）', () async {
    // SharedPreferences 空，system = 'en'
    final synced = <String>[];
    final n = LanguageNotifier(system: 'en', syncToServer: (code) async => synced.add(code));
    n.onServerLanguage('zh');
    await n.load();
    expect(synced, isEmpty);
  });
}
