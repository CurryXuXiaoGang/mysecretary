import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/pages/about/about_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/test_mode.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:mysecretary/widgets/avatar_widget.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

// 假装服务端：按令牌区分账户，每个账户记着自己的头像
class _Server {
  final accounts = <String, Map<String, String?>>{};
  bool offline = false;
  final patches = <(String, Map<String, dynamic>)>[];
  Completer<void>? holdPatch;
  Completer<void>? holdMe;
  // 资料请求发出那一刻的快照：模拟「先发出、后到达」的旧响应
  Map<String, dynamic>? staleMe;
  // 旧后端：不认识头像字段，PATCH 照样 200 但什么也不存
  bool oldBackend = false;

  Map<String, String?> account(String id) =>
      accounts.putIfAbsent(id, () => {'assistantAvatar': null, 'userAvatar': null});

  static String idOf(String? authorization) => authorization!.replaceFirst('Bearer token-', '');

  Map<String, dynamic> profile(String id) => {
        'id': id,
        'nickname': 'u$id',
        'timezone': 'Asia/Shanghai',
        'isTestAccount': id == '99',
        'canUseTestAccount': id != '99',
        if (!oldBackend) ...account(id),
      };

  late final http = FakeHttp()
    ..beforeFetch = (o) async {
      if (o.method == 'PATCH' && holdPatch != null) await holdPatch!.future;
      if (o.method == 'GET' && o.path.endsWith('/users/me') && holdMe != null) await holdMe!.future;
    }
    ..statusOf = ((o) => offline ? 500 : 200)
    ..bodyOf = (o) {
      if (o.path.endsWith('/test-account/switch')) {
        return {'accessToken': 'token-99', 'refreshToken': 'r99', 'user': profile('99')};
      }
      if (o.path.endsWith('/auth/login')) {
        final id = (o.data as Map)['email'] as String;
        return {'accessToken': 'token-$id', 'refreshToken': 'r$id', 'user': profile(id)};
      }
      if (o.path.endsWith('/chat/messages')) return <dynamic>[];
      final id = o.headers['X-Test-Account'] == '1' ? '99' : idOf(o.headers['Authorization'] as String?);
      if (o.method == 'PATCH') {
        final data = Map<String, dynamic>.from(o.data as Map);
        if (data.keys.any((k) => k.endsWith('Avatar'))) {
          patches.add((id, data));
          if (!offline && !oldBackend) {
            for (final e in data.entries) {
              account(id)[e.key] = e.value as String?;
            }
          }
        }
        return {'success': true, 'user': profile(id)};
      }
      return staleMe ?? profile(id);
    };
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late _Server server;
  late ProviderContainer container;

  void start(Map<String, Object> prefs, {String? token = '1'}) {
    SharedPreferences.setMockInitialValues(prefs);
    FlutterSecureStorage.setMockInitialValues(
        token == null ? {} : {'access_token': 'token-$token', 'refresh_token': 'r$token'});
    ApiService().init(httpClientAdapter: server.http);
    container = ProviderContainer(overrides: [billingApiProvider.overrideWithValue(FakeBillingApi())]);
    addTearDown(container.dispose);
    container.read(avatarProvider);
  }

  setUp(() {
    server = _Server();
    TestMode.active = false;
  });
  tearDown(() => TestMode.active = false);

  AuthNotifier auth() => container.read(authProvider.notifier);
  AvatarNotifier avatars() => container.read(avatarProvider.notifier);
  AvatarState shown() => container.read(avatarProvider);
  Future<SharedPreferences> prefs() => SharedPreferences.getInstance();

  Future<void> open() async {
    await auth().checkAuth();
    await pumpEventQueue();
  }

  Future<void> resume() async {
    await auth().refreshProfile();
    await pumpEventQueue();
  }

  test('打开时取账号上的选择并按用户缓存（电脑改，手机同步）', () async {
    server.account('1').addAll({'assistantAvatar': 'line_2', 'userAvatar': 'owner_5'});
    start({});
    await open();
    expect(shown().aiId, 'line_2');
    expect(shown().userId, 'owner_5');
    expect((await prefs()).getString('assistant_avatar_id:1'), 'line_2');

    server.account('1')['userAvatar'] = 'owner_7';
    await resume();
    expect(shown().userId, 'owner_7');
    expect(server.patches, isEmpty);
  });

  test('手机改：立即生效、缓存、写到账号上', () async {
    start({});
    await open();
    await avatars().setAiAvatar('icon_pen');
    expect(shown().aiId, 'icon_pen');
    await pumpEventQueue();
    expect(server.account('1')['assistantAvatar'], 'icon_pen');
    final p = await prefs();
    expect(p.getString('assistant_avatar_id:1'), 'icon_pen');
    expect(p.getKeys().where((k) => k.contains('pending')), isEmpty);
    expect(container.read(authProvider).user?.assistantAvatar, 'icon_pen');
  });

  test('断网时更换：保留本机选择，回到前台时重试，不被旧值覆盖', () async {
    server.account('1')['userAvatar'] = 'owner_2';
    start({});
    await open();
    server.offline = true;
    await avatars().setUserAvatar('owner_9');
    await pumpEventQueue();
    expect(shown().userId, 'owner_9');

    server.offline = false;
    server.holdPatch = Completer();
    await resume();
    expect(shown().userId, 'owner_9', reason: '待上传时显示本机值');
    server.holdPatch!.complete();
    await pumpEventQueue();
    expect(server.account('1')['userAvatar'], 'owner_9');
    expect(shown().userId, 'owner_9');
  });

  test('重启后待上传的选择仍然优先', () async {
    server.account('1')['userAvatar'] = 'owner_2';
    start({'user_avatar_id:1': 'owner_9', 'user_avatar_pending:1': true});
    await open();
    expect(shown().userId, 'owner_9');
    expect(server.account('1')['userAvatar'], 'owner_9');
  });

  test('上传在途时又换了一次，以后一次为准', () async {
    start({});
    await open();
    server.holdPatch = Completer();
    await avatars().setAiAvatar('line_1');
    await pumpEventQueue();
    await avatars().setAiAvatar('line_2');
    await pumpEventQueue();
    server.holdPatch!.complete();
    await pumpEventQueue();
    expect(server.account('1')['assistantAvatar'], 'line_2');
    expect(shown().aiId, 'line_2');
    expect((await prefs()).getKeys().where((k) => k.contains('pending')), isEmpty);
  });

  test('升级前选过头像：上传一次，成功后删旧键', () async {
    start({'assistant_avatar_id': 'line_3', 'user_avatar_id': 'owner_4'});
    await open();
    expect(server.account('1'), {'assistantAvatar': 'line_3', 'userAvatar': 'owner_4'});
    expect(shown().aiId, 'line_3');
    expect(shown().userId, 'owner_4');
    final p = await prefs();
    expect(p.getString('assistant_avatar_id'), isNull);
    expect(p.getString('user_avatar_id'), isNull);
    await resume();
    expect(server.patches, hasLength(2));
  });

  test('升级上传失败：转成这个账户的待上传并删掉旧键，下次再传', () async {
    start({'assistant_avatar_id': 'line_3'});
    server.holdPatch = Completer();
    await open();
    expect(shown().aiId, 'line_3');
    server.offline = true;
    server.holdPatch!.complete();
    server.holdPatch = null;
    await pumpEventQueue();
    final p = await prefs();
    expect(p.getString('assistant_avatar_id'), isNull);
    expect(p.getString('assistant_avatar_id:1'), 'line_3');
    expect(p.getBool('assistant_avatar_pending:1'), isTrue);
    expect(shown().aiId, 'line_3');

    server.offline = false;
    await resume();
    expect(server.account('1')['assistantAvatar'], 'line_3');
    expect(p.getBool('assistant_avatar_pending:1'), isNull);
  });

  test('升级上传失败后换账户登录，旧选择不会传给另一个账户', () async {
    start({'assistant_avatar_id': 'line_3'});
    server.holdPatch = Completer();
    await open();
    server.offline = true;
    server.holdPatch!.complete();
    server.holdPatch = null;
    await pumpEventQueue();
    server.offline = false;

    await auth().logout();
    await auth().login('2', 'pw');
    await pumpEventQueue();
    expect(shown().aiId, 'suit_1');
    expect(server.account('2')['assistantAvatar'], isNull);
  });

  test('升级上传在途时用户换了头像，以用户的为准', () async {
    start({'assistant_avatar_id': 'line_3'});
    server.holdPatch = Completer();
    await open();
    await avatars().setAiAvatar('line_4');
    server.holdPatch!.complete();
    await pumpEventQueue();
    expect(server.account('1')['assistantAvatar'], 'line_4');
    expect(shown().aiId, 'line_4');
  });

  test('账号上已有记录时不上传旧键；不认识的旧值也不传', () async {
    server.account('1')['assistantAvatar'] = 'line_1';
    start({'assistant_avatar_id': 'line_3', 'user_avatar_id': 'fox'});
    await open();
    expect(shown().aiId, 'line_1');
    expect(shown().userId, 'owner_1');
    expect(server.patches, isEmpty);
    // 升级后第一个非测试账户用掉旧键
    final p = await prefs();
    expect(p.getString('assistant_avatar_id'), isNull);
    expect(p.getString('user_avatar_id'), isNull);
  });

  test('旧后端（200 但什么也没存、资料里没有字段）：旧键、缓存、待上传都留着', () async {
    server.oldBackend = true;
    start({'user_avatar_id': 'owner_4'});
    await open();
    expect(shown().userId, 'owner_4');
    await avatars().setAiAvatar('line_2');
    await pumpEventQueue();
    await resume();
    await auth().updateSettings({'nickname': 'x'});
    await pumpEventQueue();

    expect(shown().aiId, 'line_2');
    expect(shown().userId, 'owner_4');
    final p = await prefs();
    expect(p.getString('user_avatar_id'), 'owner_4');
    expect(p.getString('assistant_avatar_id:1'), 'line_2');
    expect(p.getBool('assistant_avatar_pending:1'), isTrue);

    server.oldBackend = false;
    await resume();
    expect(server.account('1'), {'assistantAvatar': 'line_2', 'userAvatar': 'owner_4'});
    expect(p.getString('user_avatar_id'), isNull);
    expect(p.getBool('assistant_avatar_pending:1'), isNull);
  });

  test('旧后端的资料里没有字段：不删缓存、不回默认', () async {
    server.account('1')['assistantAvatar'] = 'line_2';
    start({});
    await open();
    server.oldBackend = true;
    await resume();
    expect(shown().aiId, 'line_2');
    expect((await prefs()).getString('assistant_avatar_id:1'), 'line_2');
  });

  for (final (name, swap) in <(String, Future<void> Function(AuthNotifier))>[
    ('切回我的账户', (a) => a.switchBack()),
    ('测试会话失效', (a) async {
      await ApiService().leaveTestMode();
    }),
  ]) {
    test('$name换令牌时，测试账户排队的上传不会用我的令牌发出去', () async {
      start({});
      await const FlutterSecureStorage().write(key: 'test_mode', value: '1');
      await const FlutterSecureStorage().write(key: 'owner_refresh_token', value: 'r1');
      await open();
      server.holdPatch = Completer();
      await avatars().setAiAvatar('line_1');
      await pumpEventQueue();
      await avatars().setAiAvatar('line_2');
      await pumpEventQueue();

      // 令牌已经换回，资料还没回来：界面上的账户仍是测试账户
      server.holdMe = Completer();
      final swapping = swap(auth());
      await pumpEventQueue();
      server.holdPatch!.complete();
      server.holdPatch = null;
      await pumpEventQueue();
      expect(server.patches.where((p) => p.$1 == '1'), isEmpty);
      expect(server.account('1')['assistantAvatar'], isNull);

      server.holdMe!.complete();
      await swapping;
      await pumpEventQueue(); // 让切回后重新加载的聊天记录跑完
    });
  }

  test('上传之前发出、之后才到的资料响应不盖掉新选择', () async {
    server.account('1').addAll({'assistantAvatar': 'line_1', 'userAvatar': 'owner_2'});
    start({});
    await open();
    server.staleMe = server.profile('1');
    server.holdMe = Completer();
    final refreshing = auth().refreshProfile();
    await pumpEventQueue();
    await avatars().setAiAvatar('line_2');
    await pumpEventQueue();
    server.holdMe!.complete();
    await refreshing;
    await pumpEventQueue();
    expect(shown().aiId, 'line_2');
    expect(container.read(authProvider).user?.assistantAvatar, 'line_2');
    expect((await prefs()).getString('assistant_avatar_id:1'), 'line_2');
  });

  test('测试账户不串头像：显示自己的，不接收旧键和本账户待传的选择', () async {
    start({'assistant_avatar_id': 'line_3'});
    server.account('1').addAll({'assistantAvatar': 'suit_2', 'userAvatar': 'owner_6'});
    await open();
    server.offline = true;
    await avatars().setUserAvatar('owner_9');
    await pumpEventQueue();
    server.offline = false;
    server.patches.clear();

    expect(await auth().switchToTestAccount(), isTrue);
    await pumpEventQueue();
    expect(shown().aiId, 'suit_1');
    expect(shown().userId, 'owner_1');
    await resume();
    expect(server.patches, isEmpty);

    // 测试账户里改名字不会让它收到旧键
    await auth().updateSettings({'nickname': 'x'});
    await pumpEventQueue();
    expect(server.patches.where((p) => p.$2.containsKey('assistantAvatar')), isEmpty);

    expect(await auth().switchBack(), isTrue);
    await pumpEventQueue();
    expect(shown().userId, 'owner_9');
    expect(server.account('1')['userAvatar'], 'owner_9');
    expect(server.account('99'), {'assistantAvatar': null, 'userAvatar': null});
  });

  test('测试账户里启动也不接收旧键', () async {
    start({'assistant_avatar_id': 'line_3'});
    await const FlutterSecureStorage().write(key: 'test_mode', value: '1');
    await open();
    expect(shown().aiId, 'suit_1');
    expect(server.patches, isEmpty);
    expect((await prefs()).getString('assistant_avatar_id'), 'line_3');
  });

  test('退出后换账户登录，不显示上一个账户的头像', () async {
    server.account('1')['assistantAvatar'] = 'line_1';
    start({});
    await open();
    await auth().logout();
    await pumpEventQueue();
    expect(shown().aiId, 'suit_1');
    await auth().login('2', 'pw');
    await pumpEventQueue();
    expect(shown().aiId, 'suit_1');
  });

  test('上传在途时换了账户：不把选择写到另一个账户上', () async {
    start({});
    await open();
    server.holdPatch = Completer();
    await avatars().setAiAvatar('line_1');
    await pumpEventQueue();
    await avatars().setAiAvatar('line_2');
    await auth().logout();
    await auth().login('2', 'pw');
    server.holdPatch!.complete();
    await pumpEventQueue();
    expect(server.account('2')['assistantAvatar'], isNull);
    expect(shown().aiId, 'suit_1');
  });

  test('迟到的资料响应不会把已退出的账户带回来', () async {
    start({});
    await open();
    final hold = Completer<void>();
    server.http.beforeFetch = (o) => o.path.endsWith('/users/me') ? hold.future : Future.value();
    final refreshing = auth().refreshProfile();
    await pumpEventQueue();
    auth().sessionExpired();
    hold.complete();
    await refreshing;
    expect(container.read(authProvider).isLoggedIn, isFalse);
  });

  testWidgets('回到前台时重新取资料', (tester) async {
    var refreshed = 0;
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => _CountingAuth(() => refreshed++)),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
      ],
      child: const MySecretaryApp(initialLocation: '/about'),
    ));
    await tester.pump();
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(refreshed, 1);
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 1));
  });

  testWidgets('关于页只列一个联系邮箱', (tester) async {
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(child: testMaterialApp(theme: AppTheme.light, home: const AboutPage())));
    expect(find.text('联系邮箱'), findsOneWidget);
    expect(find.text('support@curryxu.com'), findsOneWidget);
    expect(find.textContaining('mysecretary.app'), findsNothing);
  });
}

class _CountingAuth extends AuthNotifier {
  _CountingAuth(this.onRefresh) {
    state = const AuthState(user: testUser);
  }
  final void Function() onRefresh;

  @override
  Future<bool> refreshProfile() async {
    onRefresh();
    return true;
  }
}
