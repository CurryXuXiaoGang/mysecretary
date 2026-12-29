import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/copy_hint.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/chat_fakes.dart';
import 'support/clipboard_mock.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';
import 'support/task_fixtures.dart';

class _Balance extends BillingNotifier {
  _Balance() : super(FakeBillingApi()) {
    state = CreditBalance(balance: 50, estimatedReplies: 0);
  }
}

String dateKey(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final tomorrow = today.add(const Duration(days: 1));
  final todayKey = dateKey(today);

  late FakeChatNotifier chat;
  late FakeSpeech speech;
  late CalendarNotifier notifier;
  late List<Task> serverTasks;
  late Map<String, int> serverMarks;
  late bool offline;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp());
    chat = FakeChatNotifier();
    speech = FakeSpeech();
    serverTasks = [makeTask(id: 'a', title: '开会', periodStart: todayKey)];
    serverMarks = {todayKey: 1};
    offline = false;
  });

  CalendarNotifier buildNotifier() => CalendarNotifier(
        fetchUpcoming: () async => [],
        syncCalendar: (_) async => false,
        scheduleReminders: (_) async {},
        reportAck: (_, __, ___) async {},
        fetchDayTasks: (date) async {
          if (offline) throw Exception('offline');
          return date == todayKey ? serverTasks : [];
        },
        fetchMarks: (_) async {
          if (offline) throw Exception('offline');
          return serverMarks;
        },
      );

  List<Override> overrides({ChatNotifier? realChat}) => [
        calendarProvider.overrideWith((ref) => notifier),
        chatProvider.overrideWith((ref) => realChat ?? chat),
        authProvider.overrideWith((ref) => RecordingAuth()),
        billingProvider.overrideWith((ref) => _Balance()),
        speechOutputProvider.overrideWithValue(speech),
      ];

  void bigScreen(WidgetTester tester) {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
  }

  Future<void> pumpCalendar(WidgetTester tester, {ChatNotifier? realChat, Locale locale = testZh}) async {
    bigScreen(tester);
    notifier = buildNotifier();
    await tester.pumpWidget(ProviderScope(
      overrides: overrides(realChat: realChat),
      child: testMaterialApp(theme: AppTheme.light, locale: locale, home: const CalendarPage()),
    ));
    await tester.pumpAndSettle();
  }

  final input = find.byKey(const Key('chat-input'));
  final send = find.byKey(const Key('chat-send'));

  testWidgets('页面底部有输入条，占位文字说明是针对这一天', (tester) async {
    await pumpCalendar(tester);

    expect(input, findsOneWidget);
    expect(tester.widget<TextField>(input).decoration!.hintText, '跟秘书说说这一天…');
    expect(find.text('开会'), findsOneWidget);
  });

  testWidgets('发送的消息带上发送那一刻选中的日期；之后改选日期，下一条带新日期', (tester) async {
    await pumpCalendar(tester);

    await tester.enterText(input, '把会议挪到下午');
    await tester.tap(send);
    await tester.pumpAndSettle();
    await notifier.selectDate(tomorrow);
    await tester.enterText(input, '再加一个健身');
    await tester.tap(send);
    await tester.pumpAndSettle();

    expect(chat.sent.map((m) => m.context), [ChatContext.calendar(today), ChatContext.calendar(tomorrow)]);
  });

  testWidgets('回复结束后：选中那天的列表、摘要和月历圆点自动刷新', (tester) async {
    await pumpCalendar(tester);
    expect(find.text('0 / 1 项已完成'), findsOneWidget);

    serverTasks = [...serverTasks, makeTask(id: 'b', title: '新建的健身', periodStart: todayKey)];
    serverMarks = {todayKey: 2};
    chat.emit(const ChatState(completedReplies: 1));
    await tester.pumpAndSettle();

    expect(find.text('新建的健身'), findsOneWidget);
    expect(find.text('0 / 2 项已完成'), findsOneWidget);
    expect(notifier.state.calendarMarks[todayKey], 2);
  });

  testWidgets('回复结束后刷新失败（没有网络）：保留刷新前的列表，不出现错误', (tester) async {
    await pumpCalendar(tester);

    offline = true;
    chat.emit(const ChatState(completedReplies: 1));
    await tester.pumpAndSettle();

    expect(find.text('开会'), findsOneWidget);
    expect(find.text('0 / 1 项已完成'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('回复以错误结束也刷新：错误之前助手可能已经改了任务', (tester) async {
    final real = ChatNotifier(sendStream: (content, {inputType = 1, context, entry = 'chat'}) => Stream.fromIterable([
          {'type': 'error', 'message': '调用失败'},
        ]));
    await pumpCalendar(tester, realChat: real);
    expect(find.text('先建好的任务'), findsNothing);

    serverTasks = [...serverTasks, makeTask(id: 'b', title: '先建好的任务', periodStart: todayKey)];
    serverMarks = {todayKey: 2};
    await tester.enterText(input, '再加两个');
    await tester.tap(send);
    await tester.pumpAndSettle();

    expect(find.text('先建好的任务'), findsOneWidget);
  });

  testWidgets('键盘弹出：输入条紧贴键盘上沿，输入框完整可见', (tester) async {
    await pumpCalendar(tester);

    tester.view.viewInsets = const FakeViewPadding(bottom: 400);
    addTearDown(tester.view.resetViewInsets);
    await tester.pumpAndSettle();

    expect(tester.getBottomLeft(find.byKey(const Key('chat-input'))).dy, lessThanOrEqualTo(1600 - 400));
    expect(tester.getBottomLeft(find.byType(Scaffold).first).dy, 1600);
    final composerBottom = tester.getBottomLeft(find.byKey(const Key('chat-send'))).dy;
    expect(composerBottom, greaterThan(1600 - 400 - 80));
  });

  testWidgets('英文：日历页的聊天框没有汉字（任务标题除外）', (tester) async {
    await pumpCalendar(tester, locale: testEn);

    expect(tester.widget<TextField>(input).decoration!.hintText, 'Tell your secretary about this day…');
  });

  testWidgets('展开聊天框后长按助手气泡可以复制，和聊天页一样', (tester) async {
    final clipboard = mockClipboard();
    await pumpCalendar(tester);
    chat.emit(ChatState(messages: [chatMessage('1', '明天下午三点开会\n· 评审 · 15:00')]));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('inline-chat-handle')));
    await tester.pumpAndSettle();

    await tester.longPress(find.text('明天下午三点开会'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('复制'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 3));

    expect(clipboard.text, '明天下午三点开会\n· 评审 · 15:00');
  });

  testWidgets('内嵌聊天框里收到回复：不弹「长按可以复制」，也没用掉那一次机会', (tester) async {
    await pumpCalendar(tester);

    chat.emit(const ChatState(completedReplies: 1));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(find.text('长按消息或卡片可以复制'), findsNothing);
    expect(await shouldShowCopyHint(), isTrue);
  });
}
