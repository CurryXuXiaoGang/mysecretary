import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/language_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() => SharedPreferences.setMockInitialValues({}));
  tearDown(() => AppLanguage.current = 'zh');

  Map<String, dynamic> json(String language, {int? rev, String id = '1'}) =>
      {'id': id, 'language': language, if (rev != null) 'languageRev': rev};
  AppUser profile(String language, {int rev = 0, String id = '1'}) => AppUser.fromJson(json(language, rev: rev, id: id));
  Future<String?> saved() async => (await SharedPreferences.getInstance()).getString('appLanguage');

  test('全新安装：跟随系统语言', () async {
    final en = LanguageNotifier(system: 'en');
    await en.load();
    expect(en.state.code, 'en');
    expect(LanguageNotifier(system: 'zh').state.code, 'zh');
  });

  test('老账号没有本机选择：用服务端记录，不看系统语言', () async {
    final n = LanguageNotifier(system: 'en');
    await n.load();
    n.onProfile(profile('zh'));
    expect(n.state.code, 'zh');
  });

  test('账号没选过：本机记着的语言优先于秘书记录', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'en'});
    final n = LanguageNotifier(system: 'zh');
    await n.load();
    n.onProfile(profile('zh'));
    expect(n.state.code, 'en');
  });

  test('退出登录后保留正在显示的语言，重开仍是它', () async {
    final n = LanguageNotifier(system: 'zh');
    await n.load();
    n.onProfile(profile('en')); // 账号没选过、本机没点过，用的是秘书记录
    n.onProfile(null);
    expect(n.state.code, 'en');
    expect(await saved(), 'en');
    final restarted = LanguageNotifier(system: 'zh');
    await restarted.load();
    expect(restarted.state.code, 'en');
  });

  test('老账号（记录 zh、系统英文）退出后仍是中文', () async {
    final n = LanguageNotifier(system: 'en');
    await n.load();
    n.onProfile(profile('zh'));
    n.onProfile(null);
    expect(n.state.code, 'zh');
    expect(await saved(), 'zh');
  });

  test('没登录过时收到空资料：不把系统语言记到本机', () async {
    final n = LanguageNotifier(system: 'en');
    n.onProfile(null);
    await n.load();
    expect(n.state.explicit, isNull);
    expect(await saved(), isNull);
  });

  test('英文系统上新注册的账号：服务端记录是 en，界面保持英文', () async {
    final n = LanguageNotifier(system: 'en');
    await n.load();
    n.onProfile(profile('en'));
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

  test('AppUser.language 缺失时是 zh', () {
    expect(AppUser.fromJson({'id': '1'}).language, 'zh');
    expect(AppUser.fromJson({'id': '1', 'language': 'en'}).language, 'en');
  });

  test('onChanged：选择语言时调用一次，值没变时不调用', () async {
    final calls = <String>[];
    final n = LanguageNotifier(system: 'zh', onChanged: (code) => calls.add(code));
    await n.choose('en');
    expect(calls, ['en']);
    await n.choose('en'); // same code, should not call again
    expect(calls, ['en']);
  });

  test('AppUser.languageRev 缺失时是 0', () {
    expect(AppUser.fromJson({'id': '1'}).languageRev, 0);
    expect(profile('en', rev: 3).languageRev, 3);
    expect(profile('en', rev: 3).copyWith(assistantName: '阿福').languageRev, 3);
  });

  test('账号的选择盖过本机，记到本机，退出后沿用，什么都不往回写', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'zh'});
    final synced = <String>[];
    final n = LanguageNotifier(system: 'zh', syncToServer: (code) async => synced.add(code));
    await n.load();
    n.onProfile(profile('en', rev: 1));
    expect(n.state.code, 'en');
    expect(await saved(), 'en');
    n.onProfile(null);
    expect(n.state.code, 'en');
    expect(synced, isEmpty);
  });

  test('资料比 load() 早到：账号语言不被本机旧值盖掉', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'zh'});
    final n = LanguageNotifier(system: 'zh');
    final loading = n.load();
    n.onProfile(profile('en', rev: 1));
    await loading;
    expect(n.state.code, 'en');
  });

  test('账号没选过：启动时不发任何写请求', () async {
    SharedPreferences.setMockInitialValues({'appLanguage': 'en'});
    final synced = <String>[];
    final n = LanguageNotifier(system: 'zh', syncToServer: (code) async => synced.add(code));
    n.onProfile(profile('zh'));
    await n.load();
    expect(n.state.code, 'en');
    expect(synced, isEmpty);
  });

  test('保存还没回来：取资料结果不改回刚选的语言', () async {
    final save = Completer<void>();
    final n = LanguageNotifier(system: 'zh', syncToServer: (_) => save.future);
    n.onProfile(profile('zh', rev: 2));
    final choosing = n.choose('en');
    expect(n.state.code, 'en');
    n.onProfile(profile('zh', rev: 2));
    expect(n.state.code, 'en');
    save.complete();
    await choosing;
    // 保存结束后照常以账号为准
    n.onProfile(profile('zh', rev: 4));
    expect(n.state.code, 'zh');
  });

  test('比见过的次数小的资料忽略；退出或换账户后清掉', () async {
    final n = LanguageNotifier(system: 'zh');
    n.onProfile(profile('en', rev: 5));
    n.onProfile(profile('zh', rev: 4));
    expect(n.state.code, 'en');
    n.onProfile(profile('zh', rev: 1, id: '2'));
    expect(n.state.code, 'zh');
    n.onProfile(profile('en', rev: 5, id: '2'));
    n.onProfile(null);
    n.onProfile(profile('zh', rev: 1, id: '2'));
    expect(n.state.code, 'zh');
  });

  test('上一个账户的保存迟到返回，不影响当前账户的保存中状态', () async {
    final saves = [Completer<void>(), Completer<void>()];
    var i = 0;
    final n = LanguageNotifier(system: 'zh', syncToServer: (_) => saves[i++].future);
    n.onProfile(profile('zh', rev: 1));
    final a = n.choose('en');
    n.onProfile(null);
    n.onProfile(profile('zh', rev: 1, id: '2'));
    final b = n.choose('en');
    saves[0].complete();
    await a;
    n.onProfile(profile('zh', rev: 1, id: '2'));
    expect(n.state.code, 'en');
    saves[1].complete();
    await b;
  });

  test('断网时切换：界面保持所选，重启后不补写、回到账号语言', () async {
    var writes = 0;
    final n = LanguageNotifier(system: 'zh', syncToServer: (_) async {
      writes++;
      throw Exception('offline');
    });
    final before = profile('zh', rev: 2);
    n.onProfile(before);
    await n.choose('en');
    // 资料没有重新取到（只是本地拷贝），不拿旧值盖回去
    n.onProfile(before.copyWith(assistantName: '阿福'));
    expect(n.state.code, 'en');

    final restarted = LanguageNotifier(system: 'zh', syncToServer: (_) async => writes++);
    await restarted.load();
    restarted.onProfile(profile('zh', rev: 2));
    expect(restarted.state.code, 'zh');
    expect(writes, 1);
  });

  group('接上登录状态', () {
    late FakeHttp http;
    late ProviderContainer container;
    var account = <String, dynamic>{};
    var refetchFails = false;

    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
      refetchFails = false;
      http = FakeHttp()
        ..bodyOf = ((o) => o.method == 'GET' ? account : {'success': true, 'user': {...account, 'language': 'en', 'languageRev': 3}})
        ..statusOf = ((o) => refetchFails && o.method == 'GET' ? 500 : 200);
      ApiService().init(httpClientAdapter: http);
    });
    tearDown(() => container.dispose());

    Future<AuthNotifier> loggedIn(Map<String, dynamic> me) async {
      account = me;
      final auth = _Auth(AppUser.fromJson(me));
      container = ProviderContainer(overrides: [authProvider.overrideWith((ref) => auth)]);
      container.read(languageProvider);
      return auth;
    }

    List<Object?> writes() => [for (final r in http.requests) if (r.method != 'GET') r.data];

    test('已登录切换语言：只发一次 accountLanguage', () async {
      await loggedIn(json('zh', rev: 2));
      await container.read(languageProvider.notifier).choose('en');
      expect(writes(), [{'accountLanguage': 'en'}]);
    });

    test('启动时账号语言直接生效，不发写请求', () async {
      SharedPreferences.setMockInitialValues({'appLanguage': 'zh'});
      final auth = await loggedIn(json('en', rev: 1));
      await container.read(languageProvider.notifier).load();
      await auth.refreshProfile();
      expect(container.read(languageProvider).code, 'en');
      expect(writes(), isEmpty);
    });

    test('保存成功但重取资料失败：资料带上所选语言和新次数，不弹回', () async {
      final auth = await loggedIn(json('zh', rev: 2));
      refetchFails = true;
      await container.read(languageProvider.notifier).choose('en');
      expect(auth.state.user!.language, 'en');
      expect(auth.state.user!.languageRev, 3);
      expect(container.read(languageProvider).code, 'en');
    });

    test('保存返回时已换了账户：不把上一个账户的语言拼过来', () async {
      final auth = await loggedIn(json('zh', rev: 2)) as _Auth;
      final gate = Completer<void>();
      http.beforeFetch = (_) => gate.future;
      final saving = auth.updateSettings({'accountLanguage': 'en'});
      auth.become(AppUser.fromJson(json('zh', rev: 1, id: '2')));
      gate.complete();
      await saving;
      expect(auth.state.user!.id, '2');
      expect(auth.state.user!.language, 'zh');
      expect(auth.state.user!.languageRev, 1);
      expect(container.read(languageProvider).code, 'zh');
    });

    test('改别的设置时手里的资料还是旧语言：不盖掉断网时选的语言', () async {
      final auth = await loggedIn(json('zh', rev: 2));
      http.statusOf = (_) => 500;
      await container.read(languageProvider.notifier).choose('en');
      http.statusOf = (o) => o.method == 'GET' ? 500 : 200;
      await expectLater(auth.updateSettings({'voiceReplyEnabled': false}), throwsA(anything));
      expect(auth.state.user!.voiceReplyEnabled, isFalse);
      expect(auth.state.user!.languageRev, 2);
      expect(container.read(languageProvider).code, 'en');
    });
  });
}

class _Auth extends AuthNotifier {
  _Auth(AppUser user) : super(onSignedOut: () async {}) {
    state = AuthState(user: user);
  }

  void become(AppUser user) => state = AuthState(user: user);
}
