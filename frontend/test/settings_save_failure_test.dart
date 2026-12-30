import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';

const _noNetwork = '网络连接失败，请检查网络后重试';

class _Auth extends AuthNotifier {
  _Auth(AppUser user) : super(onSignedOut: () async {}) {
    state = AuthState(user: user);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  // 六个时间都不是默认值：别的设置改了以后，它们不能变回默认的
  const times = {
    '晨间问候': ('morningGreetingTime', '06:10:00'),
    '晚间总结': ('nightSummaryTime', '22:20:00'),
    '睡眠开始': ('sleepStartTime', '23:30:00'),
    '睡眠结束': ('sleepEndTime', '05:40:00'),
    '工作开始': ('workStartTime', '09:50:00'),
    '工作结束': ('workEndTime', '19:05:00'),
  };

  late FakeHttp http;
  late Map<String, dynamic> server; // 服务端存着的资料
  late bool Function(RequestOptions) down; // 哪些请求发不出去
  late _Auth auth;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    server = {
      'id': '1', 'nickname': '小明', 'timezone': 'Asia/Shanghai', 'voiceReplyEnabled': true,
      for (final (field, value) in times.values) field: value,
    };
    down = (_) => false;
    http = FakeHttp()
      ..beforeFetch = ((o) async {
        if (down(o)) throw DioException.connectionError(requestOptions: o, reason: '断网了');
      })
      ..bodyOf = (o) {
        if (o.path == '/users/me/settings') {
          server.addAll((o.data as Map).cast());
          return {'success': true, 'user': server};
        }
        return switch (o.path) { '/users/me' => server, '/plugins' => <Object>[], _ => {'success': true} };
      };
    auth = _Auth(AppUser.fromJson(server));
    ApiService().init(httpClientAdapter: http, onSessionExpired: () => auth.sessionExpired());
  });

  Future<void> open(WidgetTester tester) async {
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    tester.platformDispatcher.alwaysUse24HourFormatTestValue = true;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearAlwaysUse24HourTestValue);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((_) => auth),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform())),
      ],
      child: testMaterialApp(theme: AppTheme.light, home: const SettingsPage()),
    ));
    await tester.pumpAndSettle();
  }

  Finder row(String title) => find.ancestor(of: find.text(title), matching: find.byType(ListTile));
  bool shows(String title, String value) => find.descendant(of: row(title), matching: find.text(value)).evaluate().length == 1;

  // 点那一行右边的时间，改成 08:30
  Future<void> pick(WidgetTester tester, String title, String from) async {
    await tester.tap(find.descendant(of: row(title), matching: find.text(from)));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.keyboard_outlined));
    await tester.pumpAndSettle();
    final fields = find.descendant(of: find.byType(TimePickerDialog), matching: find.byType(TextField));
    await tester.enterText(fields.first, '08');
    await tester.enterText(fields.last, '30');
    final am = find.text('上午'); // 十二小时制的，原来是下午的要换成上午
    if (am.evaluate().isNotEmpty) await tester.tap(am);
    await tester.tap(find.text('确定'));
    await tester.pumpAndSettle();
  }

  Future<void> snackGone(WidgetTester tester) async {
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    expect(find.byType(SnackBar), findsNothing);
  }

  group('Scenario 没网时改', () {
    for (final MapEntry(key: title, value: (field, value)) in times.entries) {
      testWidgets('$title：说明原因，还是原来的时间', (tester) async {
        await open(tester);
        down = (_) => true;
        await pick(tester, title, value.substring(0, 5));
        expect(find.text(_noNetwork), findsOneWidget);
        expect(shows(title, value.substring(0, 5)), isTrue);
        expect(server[field], value);
        await snackGone(tester);
      });
    }

    testWidgets('语音播报：说明原因，开关不动', (tester) async {
      await open(tester);
      down = (_) => true;
      final tile = find.widgetWithText(SwitchListTile, '语音播报');
      await tester.tap(tile);
      await tester.pumpAndSettle();
      expect(find.text(_noNetwork), findsOneWidget);
      expect(tester.widget<SwitchListTile>(tile).value, isTrue);
      await snackGone(tester);
    });
  });

  testWidgets('存上了：换成新的，没有提示；别的时间不动', (tester) async {
    await open(tester);
    await pick(tester, '晨间问候', '06:10');
    expect([shows('晨间问候', '08:30'), shows('工作结束', '19:05'), find.byType(SnackBar).evaluate().length], [true, true, 0]);
  });

  for (final changed in ['晨间问候', '工作结束']) {
    testWidgets('Scenario 存上以后断了网：$changed是新的时间，没有提示；别的时间也没变回默认的', (tester) async {
      await open(tester);
      down = (o) => o.path == '/users/me'; // 存上了，再取资料时断的
      await pick(tester, changed, times[changed]!.$2.substring(0, 5));
      expect(find.byType(SnackBar), findsNothing);
      for (final MapEntry(key: title, value: (_, value)) in times.entries) {
        expect(shows(title, title == changed ? '08:30' : value.substring(0, 5)), isTrue, reason: title);
      }
      expect(find.text('小明'), findsOneWidget);
    });
  }

  testWidgets('存上以后断了网：关掉的语音播报，改别的设置时不会又打开', (tester) async {
    server['voiceReplyEnabled'] = false;
    auth = _Auth(AppUser.fromJson(server));
    await open(tester);
    down = (o) => o.path == '/users/me';
    await pick(tester, '工作开始', '09:50');
    expect(tester.widget<SwitchListTile>(find.widgetWithText(SwitchListTile, '语音播报')).value, isFalse);
  });

  testWidgets('服务端说明了原因的用它的；登录要续期、登录服务连不上的说没网，出错的不说没网', (tester) async {
    await open(tester);
    final others = http.bodyOf!;
    http
      ..statusOf = ((o) => o.path == '/users/me/settings' ? 400 : 200)
      ..bodyOf = (o) => o.path == '/users/me/settings' ? {'message': '时间格式不对'} : others(o);
    await pick(tester, '工作开始', '09:50');
    expect(find.text('时间格式不对'), findsOneWidget);
    await snackGone(tester);

    http.statusOf = (o) => switch (o.path) { '/users/me/settings' => 401, '/auth/refresh' => 503, _ => 200 };
    await pick(tester, '工作开始', '09:50');
    expect(find.text('操作失败，请稍后重试'), findsOneWidget);
    await snackGone(tester);

    down = (o) => o.path == '/auth/refresh';
    await pick(tester, '工作开始', '09:50');
    expect(find.text(_noNetwork), findsOneWidget);
    await snackGone(tester);
  });

  testWidgets('没网时连着改几个：只留最后一条提示，不排着队一条条出', (tester) async {
    await open(tester);
    down = (_) => true;
    final tile = find.widgetWithText(SwitchListTile, '语音播报');
    await tester.tap(tile);
    await tester.pumpAndSettle();
    // 正看着第一条，后面几个一起超时
    final gate = Completer<void>();
    final fails = http.beforeFetch!;
    http.beforeFetch = (o) async {
      await gate.future;
      return fails(o);
    };
    for (var i = 0; i < 4; i++) {
      await tester.tap(tile);
      await tester.pump();
    }
    gate.complete();
    await tester.pumpAndSettle();
    expect(find.text(_noNetwork), findsOneWidget);
    await snackGone(tester);
  });

  testWidgets('存的时候才发现登录失效了：马上去登录页，不再说网络的事', (tester) async {
    await open(tester);
    http.statusOf = (o) => switch (o.path) { '/users/me/settings' || '/auth/refresh' => 401, _ => 200 };
    await pick(tester, '工作开始', '09:50');
    // ignore: invalid_use_of_protected_member
    expect(auth.state.isLoggedIn, isFalse);
    // 提示条是整个 App 的，会跟到登录页去
    Navigator.of(tester.element(find.byType(SettingsPage)))
        .pushReplacement(MaterialPageRoute<void>(builder: (_) => const Scaffold(body: Text('登录页'))));
    await tester.pumpAndSettle();
    expect([find.text('登录页').evaluate().length, find.byType(SnackBar).evaluate().length], [1, 0]);
  });

  group('资料晚到', () {
    // ignore: invalid_use_of_protected_member
    AppUser user() => auth.state.user!;

    test('改之前就在取的资料，改完才到：是旧的，不盖掉刚存上的', () async {
      final slow = Completer<void>();
      final old = {...server};
      final others = http.bodyOf!;
      var asked = 0;
      http
        ..beforeFetch = ((o) async {
          if (o.path != '/users/me') return;
          // 第一次是改之前去取的，很慢；第二次是存完以后去取的，正好断网
          if (++asked > 1) throw DioException.connectionError(requestOptions: o, reason: '断网了');
          await slow.future;
        })
        ..bodyOf = (o) => o.path == '/users/me' ? old : others(o);
      final refreshing = auth.refreshProfile();
      await pumpEventQueue();
      final saving = auth.updateSettings({'morningGreetingTime': '08:30'});
      await pumpEventQueue();
      slow.complete();
      await Future.wait([refreshing, saving]);
      expect(asked, 2);
      expect([user().morningGreetingTime, user().workEndTime], ['08:30', '19:05:00']);
    });

    test('没有改过东西的：取到就用', () async {
      server['nickname'] = '在电脑上改的';
      await auth.refreshProfile();
      expect(user().nickname, '在电脑上改的');
    });
  });
}
