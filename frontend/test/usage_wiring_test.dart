import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/models/recipe_draft.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/about/about_page.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/pages/chat/chat_page.dart';
import 'package:mysecretary/pages/chat/widgets/chat_composer.dart';
import 'package:mysecretary/pages/chat/widgets/chat_speaker.dart';
import 'package:mysecretary/pages/chat/widgets/message_bubble.dart';
import 'package:mysecretary/pages/chat/widgets/voice_mic_button.dart';
import 'package:mysecretary/pages/onboarding/onboarding_page.dart';
import 'package:mysecretary/pages/plugins/plugin_ask_page.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_block_view.dart';
import 'package:mysecretary/pages/review/review_page.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/providers/task_reminder_provider.dart';
import 'package:mysecretary/services/analytics/usage_events.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/calendar_service.dart';
import 'package:mysecretary/services/crash/crash_reporter.dart';
import 'package:mysecretary/services/page_tracker.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'package:mysecretary/services/task_reminder/reminder_permissions.dart';
import 'package:mysecretary/services/voice/voice_input_controller.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/auth_fakes.dart';
import 'support/billing_fakes.dart';
import 'support/builder_fixtures.dart';
import 'support/builder_host.dart';
import 'support/chat_fakes.dart';
import 'support/clipboard_mock.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/reminder_fakes.dart';
import 'support/review_fixtures.dart';
import 'support/task_fixtures.dart';
import 'support/usage_probe.dart';
import 'support/voice_fakes.dart';

const _permissions = MethodChannel('flutter.baseflow.com/permissions/methods');
const _calendar = MethodChannel('com.example.mysecretary/calendar');

class _Balance extends BillingNotifier {
  _Balance(int balance) : super(FakeBillingApi()) {
    state = CreditBalance(balance: balance, estimatedReplies: 0);
  }
  @override
  Future<void> refresh() async {}
}

typedef _Trigger = Future<void> Function(WidgetTester tester, UsageProbe usage);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  void mock(MethodChannel channel, Future<Object?> Function(MethodCall call) handler) {
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(channel, handler);
    addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
  }

  /// 问权限时用户选了什么：0 拒绝，1 允许
  void answerPermission(int answer) => mock(_permissions, (call) async => switch (call.method) {
        'checkPermissionStatus' => 0,
        'requestPermissions' => {for (final p in call.arguments as List) p: answer},
        'shouldShowRequestPermissionRationale' => true,
        _ => null,
      });

  Future<void> pumpPage(WidgetTester tester, Widget page, {List<Override> overrides = const [], int balance = 50}) async {
    FlutterSecureStorage.setMockInitialValues({});
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    final router = GoRouter(initialLocation: '/here', routes: [
      GoRoute(path: '/here', builder: (_, __) => page),
      GoRoute(path: '/chat', builder: (_, __) => const Text('聊天页')),
      GoRoute(path: '/billing', builder: (_, __) => const Text('充值页')),
    ]);
    addTearDown(router.dispose);
    await tester.pumpWidget(ProviderScope(
      key: UniqueKey(),
      overrides: [
        authProvider.overrideWith((ref) => LoggedInAuth()),
        billingProvider.overrideWith((ref) => _Balance(balance)),
        speechOutputProvider.overrideWithValue(FakeSpeech()),
        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform())),
        calendarProvider.overrideWith((ref) => CalendarNotifier(
              fetchUpcoming: () async => <Task>[],
              syncCalendar: (_) async => false,
              scheduleReminders: (_) async {},
              reportAck: (_, __, ___) async {},
              fetchDayTasks: (_) async => [],
              fetchMarks: (_) async => {},
            )),
        ...overrides,
      ],
      child: testMaterialAppRouter(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();
  }

  Future<void> longPressCopy(WidgetTester tester, String text) async {
    await tester.longPress(find.text(text));
    await tester.pumpAndSettle();
    await tester.tap(find.text('复制').last);
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 3));
  }

  /// 清单里 App 该记的每一个事件：怎么做会记，应当记下什么。少写一个就红
  final triggers = <UsageEvent, ({_Trigger run, List<Map<String, Object>> props})>{
    UsageEvent.appOpen: (
      run: (tester, usage) async {
        final container = ProviderContainer();
        addTearDown(container.dispose);
        await initReminders(container, makeScheduler(FakeReminderPlatform()));
        for (final id in ['123', 'plugin:u-1']) {
          await initReminders(container, makeScheduler(FakeReminderPlatform()..launchId = id));
        }
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
        await tester.pump(const Duration(seconds: 1));
      },
      props: [
        {'source': 'icon', 'cold': true},
        {'source': 'task_reminder', 'cold': true},
        {'source': 'plugin_reminder', 'cold': true},
        {'source': 'icon', 'cold': false},
      ]
    ),
    UsageEvent.appBackground: (
      run: (tester, _) async {
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
        await tester.pump(const Duration(seconds: 1));
      },
      props: [{'duration_s': 0}]
    ),
    UsageEvent.screenView: (
      run: (tester, _) async {
        final router = GoRouter(initialLocation: '/chat', routes: [
          for (final path in ['/chat', '/task/:id']) GoRoute(path: path, builder: (_, __) => const SizedBox()),
        ]);
        addTearDown(router.dispose);
        PageTracker.attach(router);
        await tester.pumpWidget(MaterialApp.router(routerConfig: router));
        await tester.pumpAndSettle();
        router.push('/task/42'); // ignore: unawaited_futures
        await tester.pumpAndSettle();
        router.pop();
        await tester.pumpAndSettle();
        router.go('/nowhere/我的秘密');
        await tester.pumpAndSettle();
      },
      props: [
        {'screen': '/chat'},
        {'screen': '/task/:id', 'from': '/chat'},
        {'screen': '/chat', 'from': '/task/:id'},
      ]
    ),
    UsageEvent.appError: (
      run: (tester, _) async {
        final reporter = CrashReporter(platform: 'android', send: (_) async => 204, readVersion: () async => '1.0.0');
        final stack = StackTrace.fromString('#0      A.b (package:mysecretary/a.dart:1:2)\n');
        await reporter.capture(StateError('用户的秘密'), stack);
        await reporter.capture(StateError('用户的秘密'), stack); // 同一处只报一次，也只记一次
        await reporter.capture(TimeoutException('断网'), stack);
        await reporter.storeRecords([(type: 'SIGSEGV', frames: [], version: null, at: DateTime.now())]);
      },
      props: [{'kind': 'dart'}, {'kind': 'native'}]
    ),
    UsageEvent.onboardingStep: (
      run: (tester, _) async {
        ApiService().init(httpClientAdapter: FakeHttp());
        answerPermission(1);
        for (final allow in [false, true]) {
          await pumpPage(tester, const OnboardingPage());
          for (var i = 0; i < 3; i++) {
            await tester.tap(find.text('下一步'));
            await tester.pumpAndSettle();
          }
          if (allow) {
            await tester.tap(find.text(zhL10n.onboardingCalendarGrant));
            await tester.pumpAndSettle();
          }
          await tester.tap(find.text(zhL10n.onboardingFinish));
          await tester.pumpAndSettle();
          expect(find.text('聊天页'), findsOneWidget);
        }
      },
      props: [
        for (final result in ['skipped', 'done']) ...[
          for (final step in ['timezone', 'greeting', 'schedule']) {'step': step, 'result': 'done'},
          {'step': 'calendar', 'result': result},
        ],
      ]
    ),
    UsageEvent.permissionResult: (
      run: (tester, _) async {
        // 日历：引导页上申请
        answerPermission(0);
        await pumpPage(tester, const OnboardingPage());
        for (var i = 0; i < 3; i++) {
          await tester.tap(find.text('下一步'));
          await tester.pumpAndSettle();
        }
        await tester.tap(find.text(zhL10n.onboardingCalendarGrant));
        await tester.pumpAndSettle();
        // 日历：第一次同步时系统弹窗
        mock(_calendar, (_) async => throw PlatformException(code: 'PERMISSION_DENIED'));
        await CalendarService().syncTasks([]);
        mock(_calendar, (_) async => 0);
        await CalendarService().syncTasks([]);
        // 通知：打开任务提醒；到系统弹窗里允许
        await const DevicePermissions().requestNotification();
        answerPermission(1);
        await const DevicePermissions().allowNotification();
        // 麦克风：按住说话
        for (final allow in [false, true]) {
          final voice = VoiceInputController(
              capture: FakeCapture()..permission = allow, connector: FakeConnector(), tokens: FakeTokens());
          await voice.begin();
          voice.dispose();
        }
      },
      props: [
        {'permission': 'calendar', 'granted': false},
        {'permission': 'calendar', 'granted': true},
        {'permission': 'notification', 'granted': false},
        {'permission': 'notification', 'granted': true},
        {'permission': 'microphone', 'granted': false},
        {'permission': 'microphone', 'granted': true},
      ]
    ),
    UsageEvent.signedOut: (
      run: (tester, _) async {
        FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
        ApiService().init(httpClientAdapter: FakeHttp());
        final auth = LoggedInAuth(onSignedOut: () async {});
        await tester.runAsync(auth.logout); // 真的走网络库，假时钟里走不完
        auth.dispose();
      },
      props: [{}]
    ),
    UsageEvent.voiceInput: (
      run: (tester, _) async {
        final connector = FakeConnector();
        final capture = FakeCapture();
        await pumpPage(
          tester,
          Scaffold(
            body: ChatComposer(
              voiceFactory: () => VoiceInputController(capture: capture, connector: connector, tokens: FakeTokens()),
            ),
          ),
        );
        Future<void> beat([Duration time = Duration.zero]) async {
          for (var i = 0; i < 4; i++) {
            await tester.pump(i == 0 ? time : const Duration(milliseconds: 10));
          }
        }

        Future<TestGesture> hold() async {
          final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
          await beat(const Duration(milliseconds: 600));
          connector.connections.last.serverSends(const VoiceReady());
          await beat(const Duration(seconds: 2));
          return gesture;
        }

        // 填进输入框
        var gesture = await hold();
        await gesture.up();
        await beat();
        connector.connections.last.serverSends(const VoiceDone('我的秘密', 'stop'));
        await beat();
        // 什么都没听到
        gesture = await hold();
        await gesture.up();
        await beat();
        connector.connections.last.serverSends(const VoiceDone('', 'stop'));
        await beat();
        // 系统取消了这次触摸
        gesture = await hold();
        await gesture.cancel();
        await beat(const Duration(seconds: 5));
        // 录着的时候离开这一页
        gesture = await hold();
        await tester.pumpWidget(const SizedBox());
        await gesture.up();
        await beat();
      },
      props: [
        {'result': 'filled', 'duration_s': 2},
        {'result': 'failed', 'duration_s': 2},
        {'result': 'cancelled', 'duration_s': 2},
        {'result': 'cancelled', 'duration_s': 2},
      ]
    ),
    UsageEvent.replySpoken: (
      run: (tester, _) async {
        final chat = FakeChatNotifier();
        await pumpPage(tester, const ChatSpeaker(child: Text('页面')),
            overrides: [chatProvider.overrideWith((ref) => chat)]);
        chat.emit(const ChatState(pendingSpeech: '我的秘密'));
        await tester.pump();
      },
      props: [{}]
    ),
    UsageEvent.textCopied: (
      run: (tester, _) async {
        mockClipboard();
        await pumpPage(tester, Scaffold(body: MessageBubble(message: chatMessage('1', '消息原文'))));
        await longPressCopy(tester, '消息原文');

        await pumpPage(tester, Scaffold(body: PluginBlocksView(
          blocks: [PluginBlock.fromJson({'type': 'text', 'text': '写好的一段', 'copyable': true})],
          onAction: (_, {text}) async {},
        )));
        await tester.tap(find.text('复制'));
        await tester.pump(const Duration(seconds: 3));
        await tester.pumpAndSettle();
        await longPressCopy(tester, '写好的一段');

        ApiService().init(httpClientAdapter: FakeHttp()
          ..bodyOf = (_) => {...taskToJson(makeTask(id: 't1', title: '开会')), 'description': '备注原文', 'ancestors': []});
        await pumpPage(tester, const TaskDetailPage(taskId: 't1'));
        await tester.tap(find.byKey(const Key('task-notes-copy')));
        await tester.pump(const Duration(seconds: 3));

        await pumpPage(tester, const AboutPage());
        await tester.tap(find.text('联系邮箱'));
        await tester.pump(const Duration(seconds: 3));
      },
      props: [{'what': 'message'}, {'what': 'card'}, {'what': 'card'}, {'what': 'note'}, {'what': 'email'}]
    ),
    UsageEvent.calendarViewed: (
      run: (tester, _) async {
        await pumpPage(tester, const CalendarPage());
        await tester.tap(find.text('15').first);
        await tester.pumpAndSettle();
        await tester.tap(find.byIcon(Icons.chevron_left_rounded));
        await tester.pumpAndSettle();
        await tester.pump(const Duration(milliseconds: 400)); // 翻月后自动选中那一天，不记 day
        await tester.pumpAndSettle();
      },
      props: [{'view': 'month'}, {'view': 'day'}, {'view': 'month'}]
    ),
    UsageEvent.reminderOpened: (
      run: (tester, _) async {
        final container = ProviderContainer();
        addTearDown(container.dispose);
        final platform = FakeReminderPlatform()..launchId = '123';
        await initReminders(container, makeScheduler(platform));
        expect(container.read(pendingTaskOpenProvider), '123');
        platform.onTap!('plugin:u-1');
        expect(container.read(pendingTaskOpenProvider), 'plugin:u-1');
      },
      props: [{'kind': 'task'}, {'kind': 'plugin'}]
    ),
    UsageEvent.reviewViewed: (
      run: (tester, _) async {
        ApiService().init(httpClientAdapter: FakeHttp()
          ..bodyOf = (RequestOptions o) => o.queryParameters['period'] == '2026-11' ? emptyReviewJson() : reviewJson());
        await pumpPage(tester, const ReviewPage());
        await tester.tap(find.byTooltip('上个月'));
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('下个月'));
        await tester.pumpAndSettle();
      },
      props: [{'month_offset': 0}, {'month_offset': 1}, {'month_offset': 0}]
    ),
    UsageEvent.pluginBuilderStep: (
      run: (tester, _) async {
        await pumpBuilder(tester);
        await tapText(tester, '记东西，回头看');
        await tapText(tester, '上一步');
        await tapText(tester, '记东西，回头看');
        await tapText(tester, '下一步');
      },
      props: [
        {'step': 'purpose'},
        {'step': 'logSetup', 'purpose': 'log'},
        {'step': 'purpose'},
        {'step': 'logSetup', 'purpose': 'log'},
        {'step': 'logTalk', 'purpose': 'log'},
      ]
    ),
    UsageEvent.billingViewed: (
      run: (tester, _) async {
        ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = (o) => switch (o.path) {
              '/plugins' || '/chat/messages' => <Object>[],
              _ => {...taskToJson(makeTask(id: 't1', title: '开会')), 'ancestors': [], 'tasks': []},
            });
        // 三个有余额不足横幅的地方：聊天页、日历和任务详情的聊天框、提问页
        for (final page in const <Widget>[ChatPage(), CalendarPage(), PluginAskPage(pluginId: 'u-1')]) {
          await pumpPage(tester, page, balance: 0, overrides: [chatProvider.overrideWith((ref) => FakeChatNotifier())]);
          await tester.tap(find.text(zhL10n.chatNoCreditsBanner));
          await tester.pumpAndSettle();
          expect(find.text('充值页'), findsOneWidget);
        }
        await pumpPage(tester, const SettingsPage());
        await tester.tap(find.text(zhL10n.settingsTopUp));
        await tester.pumpAndSettle();
        expect(find.text('充值页'), findsOneWidget);
      },
      props: [{'from': 'banner'}, {'from': 'banner'}, {'from': 'banner'}, {'from': 'settings'}]
    ),
  };

  for (final event in UsageEvent.values) {
    testWidgets('${event.wire} 会记', (tester) async {
      final trigger = triggers[event];
      expect(trigger, isNotNull, reason: '清单里有 ${event.wire}，这里没有写怎么触发它');
      final usage = await UsageProbe.install();
      await trigger!.run(tester, usage);
      await tester.pump();
      final recorded = usage.of(event);
      await tester.pumpWidget(const SizedBox());
      usage.dispose();
      await tester.pump(const Duration(seconds: 5));
      expect(recorded, trigger.props);
      for (final props in recorded.cast<Map<String, dynamic>>()) {
        expect(props.keys, containsAll([for (final f in event.fields.entries) if (!f.value.optional) f.key]));
      }
    });
  }

  testWidgets('编辑已有的插件不算新建流程', (tester) async {
    final usage = await UsageProbe.install();
    await pumpBuilder(tester, pluginId: 'u-1', answer: (method, path) => path == '/plugins/mine/u-1'
        ? {'package': {'version': 1, 'language': 'zh', ...exampleOf(PurposeKind.log, 'weight').draft.toJson()}, 'needsFix': false, 'hasRecords': false}
        : null);
    await tapText(tester, '下一步');
    await tester.pump();
    expect(usage.of(UsageEvent.pluginBuilderStep), isEmpty);
    usage.dispose();
  });

  testWidgets('五个能说话的地方各带自己的入口', (tester) async {
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = (o) => switch (o.path) {
          '/plugins' || '/chat/messages' => <Object>[],
          '/tasks/review' => reviewJson(),
          '/review-advice' => {'advice': null},
          _ => {...taskToJson(makeTask(id: 't1', title: '开会')), 'ancestors': [], 'tasks': []},
        });
    for (final (page, entry) in const <(Widget, String)>[
      (ChatPage(), 'chat'),
      (CalendarPage(), 'calendar_inline'),
      (TaskDetailPage(taskId: 't1'), 'task_inline'),
      (ReviewPage(), 'review_inline'),
      (PluginAskPage(pluginId: 'u-1'), 'plugin_ask'),
    ]) {
      final chat = FakeChatNotifier();
      await pumpPage(tester, page, overrides: [chatProvider.overrideWith((ref) => chat)]);
      await tester.enterText(find.byKey(const Key('chat-input')), '你好');
      await tester.tap(find.byKey(const Key('chat-send')));
      await tester.pumpAndSettle();
      expect(chat.sent.single.entry, entry);
    }
  });
}
