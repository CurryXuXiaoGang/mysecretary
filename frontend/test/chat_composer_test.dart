import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/pages/chat/widgets/chat_composer.dart';
import 'package:mysecretary/pages/chat/widgets/voice_mic_button.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'package:mysecretary/services/voice/voice_input_controller.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';
import 'package:mysecretary/services/voice/voice_gesture_hint.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';
import 'support/chat_fakes.dart';
import 'support/l10n_host.dart';
import 'support/voice_fakes.dart';

class _Balance extends BillingNotifier {
  _Balance(int? balance) : super(FakeBillingApi()) {
    state = balance == null ? null : CreditBalance(balance: balance, estimatedReplies: 0);
  }
  void set(int balance) => state = CreditBalance(balance: balance, estimatedReplies: 0);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeChatNotifier chat;
  late FakeSpeech speech;
  late FakeCapture capture;
  late FakeConnector connector;
  late FakeTokens tokens;
  late int sendCallbacks;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    chat = FakeChatNotifier();
    speech = FakeSpeech();
    capture = FakeCapture();
    connector = FakeConnector();
    tokens = FakeTokens();
    sendCallbacks = 0;
  });

  final input = find.byKey(const Key('chat-input'));
  final send = find.byKey(const Key('chat-send'));

  Future<void> pumpComposer(
    WidgetTester tester, {
    int? balance = 50,
    ChatContext? Function()? contextBuilder,
    String? hintText,
    Locale locale = testZh,
    BillingNotifier? notifier,
  }) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [
        chatProvider.overrideWith((ref) => chat),
        billingProvider.overrideWith((ref) => notifier ?? _Balance(balance)),
        speechOutputProvider.overrideWithValue(speech),
      ],
      child: testMaterialApp(
        theme: AppTheme.light,
        locale: locale,
        home: Scaffold(
          body: Align(
            alignment: Alignment.bottomCenter,
            child: ChatComposer(
              contextBuilder: contextBuilder,
              hintText: hintText,
              onSend: () => sendCallbacks++,
              voiceFactory: () => VoiceInputController(capture: capture, connector: connector, tokens: tokens),
            ),
          ),
        ),
      ),
    ));
    await tester.pump();
  }

  TextField field(WidgetTester tester) => tester.widget<TextField>(input);
  IconButton sendButton(WidgetTester tester) => tester.widget<IconButton>(send);
  // 输入框内部的滚动位置：pixels 是现在滚到哪，maxScrollExtent 是最底
  ScrollPosition inputScroll(WidgetTester tester) =>
      tester.state<ScrollableState>(find.descendant(of: input, matching: find.byType(Scrollable))).position;
  void expectInputAtEnd(WidgetTester tester) {
    final scroll = inputScroll(tester);
    expect(scroll.maxScrollExtent, greaterThan(0), reason: '文字要超过 4 行，这条断言才有意义');
    expect(scroll.pixels, scroll.maxScrollExtent);
  }
  Future<void> advance(WidgetTester tester, [int times = 1]) async {
    for (var i = 0; i < times; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
  }

  group('发送', () {
    testWidgets('输入文字点发送：交给聊天状态，输入框清空，通知宿主', (tester) async {
      await pumpComposer(tester);

      await tester.enterText(input, '  明天下午三点开会  ');
      await tester.tap(send);
      await tester.pump();

      expect(chat.sent, hasLength(1));
      expect(chat.sent.single.content, '明天下午三点开会');
      expect(chat.sent.single.inputType, 1);
      expect(chat.sent.single.context, isNull);
      expect(field(tester).controller!.text, isEmpty);
      expect(sendCallbacks, 1);
    });

    testWidgets('空白内容不发送', (tester) async {
      await pumpComposer(tester);

      await tester.enterText(input, '   ');
      await tester.tap(send);
      await tester.pump();

      expect(chat.sent, isEmpty);
    });

    testWidgets('发送那一刻才去取页面上下文', (tester) async {
      var selected = DateTime(2026, 12, 22);
      await pumpComposer(tester, contextBuilder: () => ChatContext.calendar(selected));

      await tester.enterText(input, '加一个健身');
      selected = DateTime(2026, 12, 25);
      await tester.tap(send);
      await tester.pump();

      expect(chat.sent.single.context, ChatContext.calendar(DateTime(2026, 12, 25)));
    });

    testWidgets('超过 500 个字符：提示太长，不发送，文字还在', (tester) async {
      await pumpComposer(tester);

      await tester.enterText(input, '字' * 501);
      await tester.tap(send);
      await tester.pump();

      expect(find.text('内容太长，请精简或分成几条说'), findsOneWidget);
      expect(chat.sent, isEmpty);
      expect(field(tester).controller!.text, hasLength(501));
      expect(sendCallbacks, 0);
    });

    testWidgets('回复进行中：发送键不可用', (tester) async {
      await pumpComposer(tester);
      chat.emit(const ChatState(isStreaming: true));
      await tester.pump();

      expect(sendButton(tester).onPressed, isNull);
    });
  });

  group('发送键的读屏名字', () {
    for (final (locale, name) in [(testZh, '发送'), (const Locale('en'), 'Send')]) {
      testWidgets('按名字找得到（${locale.languageCode}）：平时、回复还在写、点数不足时都在', (tester) async {
        final named = find.descendant(of: send, matching: find.byTooltip(name));
        await pumpComposer(tester, locale: locale);
        expect(named, findsOneWidget);

        chat.emit(const ChatState(isStreaming: true));
        await tester.pump();
        expect(named, findsOneWidget, reason: '回复还在写');

        await tester.pumpWidget(const SizedBox());
        chat = FakeChatNotifier(); // 上一个随 ProviderScope 一起关掉了
        await pumpComposer(tester, balance: 0, locale: locale);
        expect(named, findsOneWidget, reason: '点数不足');
      });
    }
  });

  group('收起键盘', () {
    bool focused(WidgetTester tester) =>
        tester.state<EditableTextState>(find.descendant(of: input, matching: find.byType(EditableText))).widget.focusNode.hasFocus;

    testWidgets('点输入框外面空白的地方：收起；点输入框、发送、麦克风：不收', (tester) async {
      await pumpComposer(tester);
      await tester.tap(input);
      await tester.pump();
      expect(focused(tester), isTrue);
      await tester.tap(send);
      await tester.pump();
      expect(focused(tester), isTrue);
      await tester.tap(find.byType(VoiceMicButton));
      await tester.pump();
      expect(focused(tester), isTrue);
      await tester.tapAt(const Offset(200, 60));
      await tester.pump();
      expect(focused(tester), isFalse);
    });

    testWidgets('在外面拖动（翻对话）：也收起', (tester) async {
      await pumpComposer(tester);
      await tester.tap(input);
      await tester.pump();
      await tester.dragFrom(const Offset(200, 60), const Offset(0, 120));
      await tester.pump();
      expect(focused(tester), isFalse);
    });
  });

  group('占位文字和余额', () {
    testWidgets('默认占位文字是聊天页的；页面可以换成自己的', (tester) async {
      await pumpComposer(tester);
      expect(field(tester).decoration!.hintText, '有什么想安排的…');

      await pumpComposer(tester, hintText: '跟秘书说说这一天…');
      expect(field(tester).decoration!.hintText, '跟秘书说说这一天…');
    });

    testWidgets('余额为 0：输入框、发送键、麦克风键都禁用，占位文字提示充值', (tester) async {
      await pumpComposer(tester, balance: 0, hintText: '跟秘书说说这一天…');

      expect(field(tester).enabled, isFalse);
      expect(field(tester).decoration!.hintText, '点数不足，请先充值');
      expect(sendButton(tester).onPressed, isNull);
      expect(tester.widget<VoiceMicButton>(find.byType(VoiceMicButton)).disabled, isTrue);
    });

    testWidgets('余额还没加载出来：允许输入', (tester) async {
      await pumpComposer(tester, balance: null);

      expect(field(tester).enabled, isTrue);
    });

    testWidgets('英文：占位文字和提示没有汉字', (tester) async {
      await pumpComposer(tester, locale: testEn);
      expect(field(tester).decoration!.hintText, enL10n.chatInputHint);
      expect(RegExp(r'[一-鿿]').hasMatch(field(tester).decoration!.hintText!), isFalse);
    });
  });

  group('语音输入', () {
    Future<TestGesture> holdMic(WidgetTester tester) async {
      final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
      await advance(tester);
      await advance(tester);
      return gesture;
    }

    testWidgets('按住说话：实时出字，松开后文字留在输入框，不自动发送；再点发送带语音标记', (tester) async {
      await pumpComposer(tester);

      final gesture = await holdMic(tester);
      expect(capture.started, isTrue);
      expect(speech.calls, contains('stop'));
      connector.connections.single.serverSends(const VoiceReady());
      connector.connections.single.serverSends(const VoicePartial(0, '明天'));
      await advance(tester);
      expect(field(tester).controller!.text, '明天');

      await gesture.up();
      await advance(tester, 4);
      expect(connector.connections.single.sent, contains('stop'));
      connector.connections.single.serverSends(const VoiceDone('明天开会。', 'stop'));
      await advance(tester);
      await advance(tester);

      expect(field(tester).controller!.text, '明天开会。');
      expect(chat.sent, isEmpty);
      expect(speech.calls, contains('reconfigure'));

      await tester.tap(send);
      await tester.pump();
      expect(chat.sent.single.content, '明天开会。');
      expect(chat.sent.single.inputType, 2);
    });

    testWidgets('已有文字时说话：识别结果接在后面', (tester) async {
      await pumpComposer(tester);
      await tester.enterText(input, '下周');

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      connector.connections.single.serverSends(const VoicePartial(0, '一开会'));
      await advance(tester);

      expect(field(tester).controller!.text, '下周一开会');
      await gesture.up();
      await advance(tester);
      connector.connections.single.serverSends(const VoiceDone('一开会', 'stop'));
      await advance(tester);
      await advance(tester);

      // VoiceDone 提交后，输入框最终文字是底稿加最终识别结果
      expect(field(tester).controller!.text, '下周一开会');
    });

    testWidgets('触摸被系统取消：输入框回到按下之前的文字，不发送', (tester) async {
      await pumpComposer(tester);
      await tester.enterText(input, '原来的字');

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      connector.connections.single.serverSends(const VoicePartial(0, '会被丢掉'));
      await advance(tester);
      await gesture.cancel();
      await advance(tester);
      await advance(tester);

      expect(field(tester).controller!.text, '原来的字');
      expect(chat.sent, isEmpty);
      expect(connector.connections.single.sent, contains('cancel'));
    });

    testWidgets('没有麦克风权限：提示，输入框不变', (tester) async {
      await pumpComposer(tester);
      capture.permission = false;

      final gesture = await holdMic(tester);
      await gesture.up();
      await advance(tester);
      await advance(tester);

      expect(find.text('需要麦克风权限才能语音输入，请在系统设置中开启'), findsOneWidget);
      expect(field(tester).controller!.text, isEmpty);
    });

    // 服务端推来 count 个字的中间结果，整段替换上一次的
    Future<void> recognize(WidgetTester tester, int count) async {
      connector.connections.single.serverSends(VoicePartial(0, '说' * count));
      await advance(tester);
    }

    testWidgets('说得超过 4 行：识别文字每变一次，输入框都滚到最后一行', (tester) async {
      await pumpComposer(tester);

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      await recognize(tester, 300);
      expectInputAtEnd(tester);
      final before = inputScroll(tester).pixels;

      await recognize(tester, 450);
      expectInputAtEnd(tester);
      expect(inputScroll(tester).pixels, greaterThan(before));

      await gesture.up();
      await advance(tester);
    }, variant: const TargetPlatformVariant({TargetPlatform.android, TargetPlatform.iOS}));

    testWidgets('识别文字刚到就离开页面：不出错', (tester) async {
      await pumpComposer(tester);
      await holdMic(tester);

      connector.connections.single.serverSends(VoicePartial(0, '说' * 300));
      await tester.pumpWidget(const SizedBox());

      expect(tester.takeException(), isNull);
    });

    testWidgets('识别结果被改写：变短、变长都停在最后一行，短到不足 4 行也不出错', (tester) async {
      await pumpComposer(tester);

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      for (final count in [450, 300, 400]) {
        await recognize(tester, count);
        expectInputAtEnd(tester);
      }
      await recognize(tester, 1);
      expect(inputScroll(tester).pixels, 0);

      await gesture.up();
      await advance(tester);
    }, variant: const TargetPlatformVariant({TargetPlatform.android, TargetPlatform.iOS}));

    testWidgets('松开后停在最后一行，之后自己往上翻不会被拉回去', (tester) async {
      await pumpComposer(tester);

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      await recognize(tester, 300);
      await gesture.up();
      await advance(tester, 4);
      connector.connections.single.serverSends(VoiceDone('说' * 400, 'stop'));
      await advance(tester, 2);
      expect(field(tester).controller!.text, hasLength(400));
      expectInputAtEnd(tester);

      await tester.drag(input, const Offset(0, 60));
      await tester.pump(const Duration(seconds: 2));
      expect(inputScroll(tester).pixels, lessThan(inputScroll(tester).maxScrollExtent));
    });

    testWidgets('原来就有很长的文字，说话后触摸被系统取消：回到原来的文字，停在末尾', (tester) async {
      await pumpComposer(tester);
      await tester.enterText(input, '原' * 250);

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      await recognize(tester, 200);
      expectInputAtEnd(tester);
      // 先拖回最上面。不拖的话，文字变短时输入框会自己收到末尾，取消后没滚也测不出来
      await tester.drag(input, const Offset(0, 300));
      await advance(tester);
      expect(inputScroll(tester).pixels, 0);
      await gesture.cancel();
      await advance(tester, 2);

      expect(field(tester).controller!.text, '原' * 250);
      expectInputAtEnd(tester);
    });

    testWidgets('日历页和详情页的用法（自己的占位文字、带页面上下文）：同样滚到最后一行', (tester) async {
      await pumpComposer(
        tester,
        hintText: '跟秘书说说这一天…',
        contextBuilder: () => ChatContext.calendar(DateTime(2026, 12, 24)),
      );

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      await recognize(tester, 300);
      expectInputAtEnd(tester);

      await gesture.up();
      await advance(tester);
    });
  });

  group('松手之后', () {
    const hint = '下次按住时上滑直接发送，下滑改字';
    final clear = find.byKey(const Key('voice-clear'));

    // 按住、识别出 partial、按 slide 滑动、松手；不给服务端结果
    Future<void> speak(WidgetTester tester, {double slide = 0, String partial = '明天'}) async {
      final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
      await advance(tester, 2);
      connector.connections.last
        ..serverSends(const VoiceReady())
        ..serverSends(VoicePartial(0, partial));
      await advance(tester);
      if (slide != 0) await gesture.moveBy(Offset(0, slide));
      await advance(tester);
      await gesture.up();
      await advance(tester, 2);
    }

    Future<void> done(WidgetTester tester, [String text = '明天开会。', String reason = 'stop']) async {
      connector.connections.last.serverSends(VoiceDone(text, reason));
      await advance(tester, 3);
    }

    Future<bool> hintDone() async => (await SharedPreferences.getInstance()).getBool(voiceGestureHintDoneKey) ?? false;
    String text(WidgetTester tester) => field(tester).controller!.text;
    const up = -80.0, down = 40.0;

    testWidgets('上滑松开：等到完整结果才发送，带页面上下文和语音标记', (tester) async {
      await pumpComposer(tester, contextBuilder: () => const ChatContext.task('7'));
      await tester.enterText(input, '下周');
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pump();
      await speak(tester, slide: up, partial: '一开会');
      expect(chat.sent, isEmpty, reason: '字幕还没定稿');
      await done(tester, '一下午开会。');
      expect(chat.sent.single.content, '下周一下午开会。');
      expect(chat.sent.single.inputType, 2);
      expect(chat.sent.single.context, const ChatContext.task('7'));
      expect(text(tester), isEmpty);
      expect(sendCallbacks, 1);
      expect(clear, findsNothing);
      expect(tester.testTextInput.isVisible, isFalse);
    });

    testWidgets('上滑但只有超时兜底：不发送，提示结果可能不完整', (tester) async {
      await pumpComposer(tester);
      await speak(tester, slide: up);
      await tester.pump(const Duration(seconds: 4));
      await advance(tester, 2);
      expect(chat.sent, isEmpty);
      expect(text(tester), '明天');
      expect(find.text('结果可能不完整，确认后再发送'), findsOneWidget);
    });

    testWidgets('上滑时秘书还在回复：留在框里并提示，不调用发送', (tester) async {
      await pumpComposer(tester);
      chat.emit(const ChatState(isStreaming: true));
      await speak(tester, slide: up);
      await done(tester);
      expect(chat.sent, isEmpty);
      expect(text(tester), '明天开会。');
      expect(find.text('秘书还在回复，稍后再点发送'), findsOneWidget);
    });

    testWidgets('整理中点数用完：不发送，文字还在', (tester) async {
      final balance = _Balance(50);
      await pumpComposer(tester, notifier: balance);
      await speak(tester, slide: up);
      balance.set(0);
      await done(tester);
      expect(chat.sent, isEmpty);
      expect(text(tester), '明天开会。');
    });

    testWidgets('上滑超过 500 字：按点发送的规则提示并保留', (tester) async {
      await pumpComposer(tester);
      await speak(tester, slide: up);
      await done(tester, '字' * 501);
      expect(chat.sent, isEmpty);
      expect(text(tester), hasLength(501));
      expect(find.text('内容太长，请精简或分成几条说'), findsOneWidget);
    });

    testWidgets('停在发送状态直到上限：只放进框里，提示 60 秒', (tester) async {
      await pumpComposer(tester);
      final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
      await advance(tester, 2);
      connector.connections.single.serverSends(const VoiceReady());
      await advance(tester);
      await gesture.moveBy(const Offset(0, up));
      await tester.pump(const Duration(seconds: 61));
      await done(tester, '很长。', 'max_duration');
      expect(chat.sent, isEmpty);
      expect(text(tester), '很长。');
      expect(find.text('已达到 60 秒上限'), findsOneWidget);
      expect(find.text(hint), findsNothing);
      await gesture.up();
    });

    testWidgets('整理中切后台：取消，不发送', (tester) async {
      addTearDown(() => tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed));
      await pumpComposer(tester);
      await tester.enterText(input, '原来');
      await speak(tester, slide: up);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      await advance(tester, 3);
      expect(connector.connections.single.sent, contains('cancel'));
      expect(chat.sent, isEmpty);
      expect(text(tester), '原来');
    });

    testWidgets('下滑松开：放进框里并弹键盘，光标在末尾', (tester) async {
      await pumpComposer(tester);
      await speak(tester, slide: down);
      expect(tester.testTextInput.isVisible, isFalse);
      await done(tester);
      expect(chat.sent, isEmpty);
      expect(tester.testTextInput.isVisible, isTrue);
      expect(field(tester).controller!.selection, const TextSelection.collapsed(offset: 5));
    });

    testWidgets('下滑时框原来就有焦点：键盘也弹得出来', (tester) async {
      await pumpComposer(tester);
      await tester.tap(input);
      await tester.pump();
      tester.testTextInput.hide();
      await speak(tester, slide: down);
      await done(tester);
      expect(tester.testTextInput.isVisible, isTrue);
    });

    testWidgets('下滑超时兜底的结果也弹键盘', (tester) async {
      await pumpComposer(tester);
      await speak(tester, slide: down);
      await tester.pump(const Duration(seconds: 4));
      await advance(tester, 2);
      expect(text(tester), '明天');
      expect(tester.testTextInput.isVisible, isTrue);
    });

    testWidgets('下滑但结果为空、或出错：不弹键盘', (tester) async {
      await pumpComposer(tester);
      await speak(tester, slide: down);
      await done(tester, '');
      expect(tester.testTextInput.isVisible, isFalse);
      await speak(tester, slide: down);
      connector.connections.last.serverSends(const VoiceError('busy'));
      await advance(tester, 3);
      expect(tester.testTextInput.isVisible, isFalse);
    });

    testWidgets('原地松开：不弹键盘；清除按钮恢复原有文字，输入框不变高', (tester) async {
      await pumpComposer(tester);
      await tester.enterText(input, '帮我');
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pump();
      final height = tester.getSize(input).height;
      expect(clear, findsNothing);
      await speak(tester);
      expect(clear, findsNothing, reason: '整理中不出现');
      await done(tester);
      expect(tester.testTextInput.isVisible, isFalse);
      expect(tester.getSize(input).height, height);
      expect(tester.getSize(clear).width, greaterThanOrEqualTo(40));
      expect(tester.getSize(clear).height, greaterThanOrEqualTo(40));
      expect(find.byTooltip('清除这次语音'), findsOneWidget);
      await tester.tap(clear);
      await advance(tester);
      expect(text(tester), '帮我');
      expect(clear, findsNothing);
      expect(tester.testTextInput.isVisible, isFalse);
      await tester.tap(send);
      await tester.pump();
      expect(chat.sent.single.inputType, 1);
    });

    testWidgets('改过字、发送、开始下一次录音后：清除按钮消失', (tester) async {
      await pumpComposer(tester);
      await speak(tester);
      await done(tester);
      expect(clear, findsOneWidget);
      await tester.enterText(input, '明天开个会。');
      await tester.pump();
      expect(clear, findsNothing);

      await speak(tester);
      await done(tester);
      expect(clear, findsOneWidget);
      final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
      await advance(tester, 2);
      expect(clear, findsNothing);
      await gesture.cancel();
      await advance(tester, 3);
      expect(clear, findsNothing);

      await speak(tester);
      await done(tester);
      await tester.tap(send);
      await tester.pump();
      expect(clear, findsNothing);
    });

    testWidgets('首次原地松开提示一次手势，停 5 秒；第二次不再提示', (tester) async {
      await pumpComposer(tester);
      await speak(tester);
      await done(tester);
      expect(find.text(hint), findsOneWidget);
      expect(tester.widget<SnackBar>(find.byType(SnackBar)).duration, const Duration(seconds: 5));
      expect(await hintDone(), isTrue);
      await tester.pumpAndSettle(const Duration(seconds: 6));
      await speak(tester);
      await done(tester);
      expect(find.text(hint), findsNothing);
    });

    for (final (name, slide) in [('上滑', up), ('下滑', down)]) {
      testWidgets('先用过$name：记为提示过，之后原地松开不提示', (tester) async {
        await pumpComposer(tester);
        await speak(tester, slide: slide);
        await done(tester);
        expect(find.text(hint), findsNothing);
        expect(await hintDone(), isTrue);
        await speak(tester);
        await done(tester);
        expect(find.text(hint), findsNothing);
      });
    }

    testWidgets('英文：清除按钮和首次提示', (tester) async {
      await pumpComposer(tester, locale: testEn);
      await speak(tester);
      await done(tester, 'Meet tomorrow.');
      expect(find.byTooltip('Clear this voice input'), findsOneWidget);
      expect(find.text('Next time: swipe up while holding to send, down to edit'), findsOneWidget);
    });

    testWidgets('下滑后离开了这个页面：结果回来不弹键盘', (tester) async {
      await pumpComposer(tester);
      await speak(tester, slide: down);
      tester.state<NavigatorState>(find.byType(Navigator)).push(MaterialPageRoute<void>(builder: (_) => const Scaffold()));
      await advance(tester, 10);
      await done(tester);
      expect(tester.testTextInput.isVisible, isFalse);
    });

    testWidgets('点数用完、输入框停用时不显示清除按钮', (tester) async {
      final balance = _Balance(50);
      await pumpComposer(tester, notifier: balance);
      await speak(tester);
      await done(tester);
      expect(clear, findsOneWidget);
      balance.set(0);
      await tester.pump();
      expect(clear, findsNothing);
    });
  });
}
