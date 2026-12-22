import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/auth_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');

class _CountingPluginsNotifier extends PluginsNotifier {
  int loadCount = 0;

  _CountingPluginsNotifier() {
    state = const PluginsState();
  }

  @override
  Future<void> load() async {
    loadCount++;
  }

  @override
  Future<void> install(String id) async {}

  @override
  Future<void> uninstall(String id) async {}
}

void main() {
  late FakeHttp http;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    // Mock the calendar MethodChannel so CalendarService.syncTasks doesn't throw
    // MissingPluginException when ChatPage fires syncTodayIfNeeded().
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_calendarChannel, (_) async => 0);
    http = FakeHttp(); // default body has tasks:[] marks:{} which calendar endpoints need
    ApiService().init(httpClientAdapter: http);
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_calendarChannel, null);
  });

  testWidgets('已登录时 App 回前台：pluginsProvider.load() 被调用', (tester) async {
    final counting = _CountingPluginsNotifier();

    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((_) => LoggedInAuth()),
        pluginsProvider.overrideWith((_) => counting),
        testLanguageOverride,
      ],
      child: const MySecretaryApp(),
    ));
    await tester.pumpAndSettle(const Duration(seconds: 1));

    final before = counting.loadCount;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();

    expect(counting.loadCount, greaterThan(before),
        reason: 'resumed 时已登录，应触发 pluginsProvider.load()');
  });

  testWidgets('未登录时 App 回前台：pluginsProvider.load() 不被多调用一次', (tester) async {
    final counting = _CountingPluginsNotifier();

    await tester.pumpWidget(ProviderScope(
      overrides: [
        // 默认 AuthNotifier 未登录
        authProvider.overrideWith((_) => AuthNotifier()),
        pluginsProvider.overrideWith((_) => counting),
        testLanguageOverride,
      ],
      child: const MySecretaryApp(),
    ));
    await tester.pumpAndSettle(const Duration(seconds: 1));

    final before = counting.loadCount;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();

    expect(counting.loadCount, equals(before),
        reason: '未登录时 resumed 不应额外触发 load()');
  });
}
