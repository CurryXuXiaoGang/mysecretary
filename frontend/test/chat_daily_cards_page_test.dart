import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');

void main() {
  testWidgets('切到日历的动画还没放完、卡片正好取回来：不算显示过，切回聊天还看得到', (tester) async {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
    addTearDown(() => messenger.setMockMethodCallHandler(_calendarChannel, null));
    final arrived = Completer<void>();
    final http = FakeHttp()
      ..beforeFetch = ((o) async {
        if (o.path == '/plugins/daily-cards') await arrived.future;
      })
      ..bodyOf = (o) => switch (o.path) {
            '/plugins' => [
                {
                  'id': 'u-1', 'name': '每日一句', 'intro': '…', 'icon': {'glyph': '句', 'color': '#2563EB'},
                  'needsAccount': false, 'hasDailyCard': true, 'installed': true, 'mine': true, 'needsFix': false,
                },
              ],
            '/plugins/daily-cards' => [
                {'pluginId': 'u-1', 'pluginName': '每日一句', 'card': {'blocks': [{'type': 'text', 'text': '今天的卡片'}]}},
              ],
            '/chat/messages' => <Object>[],
            _ => {'tasks': [], 'marks': <String, int>{}, 'success': true},
          };
    ApiService().init(httpClientAdapter: http);
    // 页面上有一直在动的东西，等不到全停，一小段一小段往前走
    Future<void> run(int milliseconds) async {
      for (var t = 0; t < milliseconds; t += 50) {
        await tester.pump(const Duration(milliseconds: 50));
      }
    }

    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((_) => LoggedInAuth()), testLanguageOverride],
      child: const MySecretaryApp(),
    ));
    await run(1000);
    expect(find.text('今天的卡片'), findsNothing, reason: '还没取回来');
    await tester.tap(find.text('日历').last);
    await run(100);
    arrived.complete();
    await run(2000);
    await tester.tap(find.text('聊天').last);
    await run(2000);
    expect(find.text('今天的卡片'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 10));
  });
}
