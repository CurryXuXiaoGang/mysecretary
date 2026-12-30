import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');
const _banner = '点数不足，点击充值继续使用';

/// 回复按真的流给；别的照 FakeHttp
class _Server extends FakeHttp {
  int balance = 1;
  int quotaStatus = 200;
  String reply = 'data: {"type":"text","content":"在的"}\n\ndata: {"type":"done"}\n\n';
  int replyStatus = 200;
  void Function() afterReply = () {};

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    if (options.method == 'POST' && options.path == '/chat/messages') {
      requests.add(options);
      afterReply();
      return ResponseBody.fromString(reply, replyStatus, headers: {Headers.contentTypeHeader: ['text/event-stream']});
    }
    return super.fetch(options, requestStream, cancelFuture);
  }
}

void main() {
  late _Server server;
  setUp(() {
    SharedPreferences.setMockInitialValues({'copy_hint_done': true});
    FlutterSecureStorage.setMockInitialValues({});
    server = _Server();
    server
      ..statusOf = ((o) => o.path == '/billing/quota' ? server.quotaStatus : 200)
      ..bodyOf = (o) => switch (o.path) {
            '/plugins' || '/plugins/daily-cards' || '/chat/messages' => <Object>[],
            '/billing/quota' => {'balance': server.balance, 'estimatedReplies': server.balance},
            _ => {'tasks': [], 'marks': <String, int>{}, 'success': true},
          };
    ApiService().init(httpClientAdapter: server);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
  });
  tearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, null));

  Future<void> run(WidgetTester tester) async {
    for (var i = 0; i < 12; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
  }
  Future<ProviderContainer> open(WidgetTester tester) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [authProvider.overrideWith((_) => LoggedInAuth()), testLanguageOverride],
      child: const MySecretaryApp(),
    ));
    await run(tester);
    final container = ProviderScope.containerOf(tester.element(find.byType(MySecretaryApp)));
    unawaited(container.read(billingProvider.notifier).load());
    await run(tester);
    return container;
  }
  final input = find.byKey(const Key('chat-input'));
  TextField field(WidgetTester tester) => tester.widget<TextField>(input);
  Future<void> say(WidgetTester tester) async {
    await tester.enterText(input, '在吗');
    await tester.tap(find.byKey(const Key('chat-send')));
    await run(tester);
  }

  testWidgets('Scenario 答完这句正好用完：回复显示完整，横幅马上出现，输入框停用', (tester) async {
    await open(tester);
    expect([find.text(_banner).evaluate().length, field(tester).enabled], [0, true]);
    server.afterReply = () => server.balance = 0;
    await say(tester);
    expect(find.text('在的'), findsOneWidget);
    expect(find.text(_banner), findsOneWidget);
    expect([field(tester).enabled, field(tester).decoration!.hintText], [false, '点数不足，请先充值']);
  });
  testWidgets('退过款、余额是负的：一样停用', (tester) async {
    server.balance = -20;
    await open(tester);
    expect(find.text(_banner), findsOneWidget);
    expect(field(tester).enabled, isFalse);
  });
  testWidgets('还有点数的：照常能说', (tester) async {
    await open(tester);
    await say(tester);
    expect(find.text(_banner), findsNothing);
    expect(field(tester).enabled, isTrue);
  });
  testWidgets('回复出错也重取一次', (tester) async {
    await open(tester);
    server
      ..reply = 'data: {"type":"error","message":"出错了"}\n\n'
      ..afterReply = () => server.balance = 0;
    await say(tester);
    expect(field(tester).enabled, isFalse);
  });
  testWidgets('余额取不到：保持原样', (tester) async {
    await open(tester);
    server
      ..quotaStatus = 503
      ..afterReply = () => server.balance = 0;
    await say(tester);
    expect(find.text(_banner), findsNothing);
    expect(field(tester).enabled, isTrue);
  });
  testWidgets('服务端说点数不足，余额又没取到：横幅也要有；后来充上了，横幅就收起来', (tester) async {
    final container = await open(tester);
    server
      ..quotaStatus = 503
      ..replyStatus = 402
      ..reply = '{"message":"点数不足"}';
    await say(tester);
    expect(find.text(_banner), findsOneWidget);
    expect(field(tester).enabled, isFalse);
    expect(find.text('点数不足'), findsNothing); // 不再另写一行原因

    server
      ..quotaStatus = 200
      ..balance = 50;
    unawaited(container.read(billingProvider.notifier).load()); // 充值页充完会重取
    await run(tester);
    expect(find.text(_banner), findsNothing);
    expect(field(tester).enabled, isTrue);
  });
}
