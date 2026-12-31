import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/pages/chat/widgets/inline_chat.dart';
import 'package:mysecretary/pages/chat/widgets/voice_mic_button.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'package:mysecretary/services/voice/voice_input_controller.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/chat_fakes.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';
import 'support/voice_fakes.dart';

class _Balance extends BillingNotifier {
  _Balance(int balance) : super(FakeBillingApi()) {
    state = CreditBalance(balance: balance, estimatedReplies: 0);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeChatNotifier chat;
  late RecordingAuth auth;
  late FakeConnector connector;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    chat = FakeChatNotifier();
    auth = RecordingAuth();
    connector = FakeConnector();
  });

  final panel = find.byKey(const Key('inline-chat-panel'));
  final handle = find.byKey(const Key('inline-chat-handle'));
  final input = find.byKey(const Key('chat-input'));
  final send = find.byKey(const Key('chat-send'));

  // 回复进行中发送键是不停转的圈，pumpAndSettle 永远等不到安静；所以统一按时间推进，动画 200 毫秒足够
  Future<void> settle(WidgetTester tester) async {
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
  }

  Future<void> pumpInline(WidgetTester tester, {int balance = 50, Locale locale = testZh, Key? key, Size size = const Size(800, 1200), double? contentHeight}) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        chatProvider.overrideWith((ref) => chat),
        authProvider.overrideWith((ref) => auth),
        billingProvider.overrideWith((ref) => _Balance(balance)),
        speechOutputProvider.overrideWithValue(FakeSpeech()),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        locale: locale,
        home: Scaffold(
          body: Align(
            alignment: Alignment.topCenter,
            child: SizedBox(
              height: contentHeight ?? size.height,
              child: LayoutBuilder(
                builder: (context, constraints) => Column(
                  key: key,
                  children: [
                    const Expanded(child: Center(child: Text('page content'))),
                    InlineChat(
                      entry: 'calendar_inline',
                      hintText: locale == testZh ? '跟秘书说说这一天…' : 'Tell your secretary about this day…',
                      maxPanelHeight: constraints.maxHeight * 0.5,
                      availableHeight: constraints.maxHeight,
                      contextBuilder: () => ChatContext.calendar(DateTime(2026, 12, 22)),
                      voiceFactory: () => VoiceInputController(capture: FakeCapture(), connector: connector, tokens: FakeTokens()),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    ));
    await settle(tester);
  }

  double panelHeight(WidgetTester tester) => tester.getSize(panel).height;

  testWidgets('进入页面：输入条在，占位文字是页面给的，面板收起（高度 0）', (tester) async {
    await pumpInline(tester);

    expect(input, findsOneWidget);
    expect(tester.widget<TextField>(input).decoration!.hintText, '跟秘书说说这一天…');
    expect(handle, findsOneWidget);
    expect(panelHeight(tester), 0);
    expect(find.text('page content'), findsOneWidget);
  });

  testWidgets('发送后自动展开成半屏：上半屏的内容仍然可见，消息带着页面上下文发出去', (tester) async {
    chat.emit(ChatState(messages: [chatMessage('1', '之前聊过的话')]));
    await pumpInline(tester);

    await tester.enterText(input, '把会议挪到下午');
    await tester.tap(send);
    await settle(tester);

    expect(chat.sent.single.content, '把会议挪到下午');
    expect(chat.sent.single.context, ChatContext.calendar(DateTime(2026, 12, 22)));
    final content = tester.getSize(find.byType(LayoutBuilder).first).height;
    expect(panelHeight(tester), closeTo(content / 2, 1));
    expect(find.text('之前聊过的话'), findsOneWidget);
    expect(find.text('page content'), findsOneWidget);
  });

  testWidgets('面板里是同一段对话：新来的回复也在面板里', (tester) async {
    await pumpInline(tester);
    await tester.tap(handle);
    await settle(tester);

    chat.emit(ChatState(messages: [chatMessage('1', '改好了：\n· 开会 · 16:00-17:00')]));
    await settle(tester);

    expect(find.text('开会'), findsOneWidget);
    expect(find.text('16:00-17:00'), findsOneWidget);
  });

  testWidgets('不发送也能展开查看对话，再点一次收起；输入条一直在', (tester) async {
    await pumpInline(tester);

    await tester.tap(handle);
    await settle(tester);
    expect(panelHeight(tester), greaterThan(100));
    expect(chat.sent, isEmpty);

    await tester.tap(handle);
    await settle(tester);
    expect(panelHeight(tester), 0);
    expect(input, findsOneWidget);
  });

  testWidgets('收起按钮收起面板；收起不会打断正在进行的回复，再展开能看到回复', (tester) async {
    chat.emit(const ChatState(isStreaming: true, streamingContent: '正在改时间'));
    await pumpInline(tester);
    await tester.tap(handle);
    await settle(tester);
    expect(find.text('正在改时间▌'), findsOneWidget);

    await tester.tap(find.byKey(const Key('inline-chat-collapse')));
    await settle(tester);
    expect(panelHeight(tester), 0);
    expect(chat.state.isStreaming, isTrue);

    await tester.tap(handle);
    await settle(tester);
    expect(find.text('正在改时间▌'), findsOneWidget);
  });

  testWidgets('展开时聊天记录还没加载：先加载；已经有记录：不重复加载', (tester) async {
    await pumpInline(tester);
    await tester.tap(handle);
    await settle(tester);
    expect(chat.loadHistoryCalls, 1);

    chat.emit(ChatState(messages: [chatMessage('1', '有记录')]));
    await tester.tap(handle); // 收起
    await settle(tester);
    await tester.tap(handle); // 再展开
    await settle(tester);
    expect(chat.loadHistoryCalls, 1);
  });

  testWidgets('展开后加载返回空列表（hasMore=false）：收起再展开不重复请求历史', (tester) async {
    await pumpInline(tester);
    await tester.tap(handle); // 第一次展开 → 触发加载
    await settle(tester);
    expect(chat.loadHistoryCalls, 1);

    // 模拟加载完成：0 条消息，hasMore=false（空对话，没有更多了）
    chat.emit(const ChatState(messages: [], hasMore: false));
    await tester.tap(handle); // 收起
    await settle(tester);
    await tester.tap(handle); // 再展开：消息仍然为空，但 hasMore=false，不应再请求
    await settle(tester);
    expect(chat.loadHistoryCalls, 1); // 不重复加载
  });

  testWidgets('每次进入页面默认收起；打开页面不会往对话里添加任何消息', (tester) async {
    await pumpInline(tester, key: const ValueKey('first'));
    await tester.tap(handle);
    await settle(tester);
    expect(panelHeight(tester), greaterThan(100));

    await tester.pumpWidget(const SizedBox());
    chat = FakeChatNotifier();
    auth = RecordingAuth();
    await pumpInline(tester, key: const ValueKey('second'));

    expect(panelHeight(tester), 0);
    expect(chat.state.messages, isEmpty);
  });

  testWidgets('面板头部：空闲「随时为您服务」，回复中「正在思考…」，联网时显示进度', (tester) async {
    await pumpInline(tester);
    await tester.tap(handle);
    await settle(tester);
    expect(find.text('随时为您服务'), findsOneWidget);

    chat.emit(const ChatState(isStreaming: true));
    await tester.pump();
    expect(find.text('正在思考…'), findsOneWidget);

    chat.emit(const ChatState(isStreaming: true, statusMessage: '正在联网查资料（消耗 15 点）…'));
    await tester.pump();
    expect(find.text('正在联网查资料（消耗 15 点）…'), findsOneWidget);
  });

  testWidgets('面板头部的朗读开关就是聊天页那个设置：点一下关掉并保存', (tester) async {
    await pumpInline(tester);
    await tester.tap(handle);
    await settle(tester);
    expect(find.byIcon(Icons.volume_up_rounded), findsOneWidget);

    await tester.tap(find.byKey(const Key('inline-chat-voice-toggle')));
    await settle(tester);

    expect(find.byIcon(Icons.volume_off_rounded), findsOneWidget);
    expect(auth.saved, [
      {'voiceReplyEnabled': false}
    ]);
  });

  testWidgets('余额为 0：输入条上方显示余额不足横幅，输入框禁用', (tester) async {
    await pumpInline(tester, balance: 0);

    expect(find.text('点数不足，点击充值继续使用'), findsOneWidget);
    expect(tester.widget<TextField>(input).enabled, isFalse);
  });

  testWidgets('英文：展开后的界面没有汉字', (tester) async {
    chat.emit(ChatState(messages: [chatMessage('1', 'Moved it to 16:00.')]));
    await pumpInline(tester, locale: testEn);
    await tester.tap(handle);
    await settle(tester);

    expectNoCjk(tester);
  });

  Future<TestGesture> hold(WidgetTester tester, String partial) async {
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await tester.pump(const Duration(milliseconds: 50));
    await tester.pump(const Duration(milliseconds: 50));
    connector.connections.single
      ..serverSends(const VoiceReady())
      ..serverSends(VoicePartial(0, partial));
    await settle(tester);
    return gesture;
  }

  testWidgets('上滑松开：带页面上下文发出，面板展开', (tester) async {
    await pumpInline(tester);
    final gesture = await hold(tester, '挪到下午');
    await gesture.moveBy(const Offset(0, -80));
    await gesture.up();
    await settle(tester);
    connector.connections.single.serverSends(const VoiceDone('挪到下午。', 'stop'));
    await settle(tester);
    await settle(tester);

    expect(chat.sent.single.content, '挪到下午。');
    expect(chat.sent.single.context, ChatContext.calendar(DateTime(2026, 12, 22)));
    expect(panelHeight(tester), greaterThan(100));
  });

  for (final (name, partial) in [('短字幕', '明天'), ('字幕四行', '说' * 300)]) {
    testWidgets('横屏面板展开时按住麦克风不溢出（$name）', (tester) async {
      await pumpInline(tester, size: const Size(844, 390), contentHeight: 254);
      await tester.tap(handle);
      await settle(tester);
      expect(panelHeight(tester), closeTo(127, 1));

      final gesture = await hold(tester, partial);
      expect(find.text('↑ 上滑直接发送'), findsOneWidget);
      expect(tester.takeException(), isNull);
      expect(tester.getRect(input).bottom, lessThanOrEqualTo(254));

      await gesture.cancel();
      await settle(tester);
      expect(panelHeight(tester), closeTo(127, 1), reason: '提示收起后面板回到原高度');
    });
  }

  testWidgets('日历页的底部手势条由导航栏占掉，不能再扣一次：254 高、1.2 倍字号、字幕四行不溢出', (tester) async {
    tester.view.padding = const FakeViewPadding(bottom: 21);
    tester.view.viewPadding = const FakeViewPadding(bottom: 21);
    tester.platformDispatcher.textScaleFactorTestValue = 1.2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await pumpInline(tester, size: const Size(844, 390), contentHeight: 254);
    await tester.tap(handle);
    await settle(tester);

    final gesture = await hold(tester, '说' * 300);
    expect(tester.takeException(), isNull);
    expect(tester.getRect(input).bottom, lessThanOrEqualTo(254));
    await gesture.cancel();
    await settle(tester);
  });
}
