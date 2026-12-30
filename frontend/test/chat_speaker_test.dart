import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/widgets/chat_speaker.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/providers/voice_reply_provider.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'support/chat_fakes.dart';
import 'support/l10n_host.dart';

class _CannotSave extends RecordingAuth {
  @override
  Future<void> updateSettings(Map<String, dynamic> settings) =>
      Future.delayed(const Duration(milliseconds: 1), () => throw Exception('断网了'));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeSpeech speech;
  late FakeChatNotifier chat;
  late RecordingAuth auth;

  setUp(() {
    speech = FakeSpeech();
    chat = FakeChatNotifier();
    auth = RecordingAuth();
  });

  List<Override> overrides() => [
        speechOutputProvider.overrideWithValue(speech),
        chatProvider.overrideWith((ref) => chat),
        authProvider.overrideWith((ref) => auth),
      ];

  Future<void> pumpSpeaker(WidgetTester tester, {bool warmUp = false}) async {
    await tester.pumpWidget(ProviderScope(
      overrides: overrides(),
      child: testMaterialApp(home: ChatSpeaker(warmUp: warmUp, child: const Text('页面'))),
    ));
    await tester.pump();
  }

  void reply(String text) => chat.emit(ChatState(pendingSpeech: text));

  group('ChatSpeaker', () {
    testWidgets('语音回复开着：回复完成后读出来，并取走待朗读文字', (tester) async {
      await pumpSpeaker(tester);

      reply('好的，开会改到 16 点了');
      await tester.pump();

      expect(speech.spoken, ['好的，开会改到 16 点了']);
      expect(chat.state.pendingSpeech, isNull);
    });

    testWidgets('语音回复关着：不读，待朗读文字也不取走', (tester) async {
      auth = RecordingAuth(voiceReplyEnabled: false);
      await pumpSpeaker(tester);

      reply('好的');
      await tester.pump();

      expect(speech.spoken, isEmpty);
      expect(chat.state.pendingSpeech, '好的');
    });

    testWidgets('读的时候把开关关掉：立刻停止朗读，设置保存到服务端', (tester) async {
      await pumpSpeaker(tester);
      final container = ProviderScope.containerOf(tester.element(find.text('页面')));

      await container.read(voiceReplyProvider.notifier).toggle();
      await tester.pump();

      expect(speech.calls, contains('stop'));
      expect(auth.saved, [
        {'voiceReplyEnabled': false}
      ]);
    });

    testWidgets('点喇叭没存上：翻回来，和「我的」页的开关一致，不报错', (tester) async {
      auth = _CannotSave();
      await pumpSpeaker(tester);
      final container = ProviderScope.containerOf(tester.element(find.text('页面')));
      final voice = container.read(voiceReplyProvider.notifier);

      final saving = voice.toggle();
      expect(container.read(voiceReplyProvider), isFalse); // 先变，不用等
      await tester.pump(const Duration(milliseconds: 2));
      await saving;
      expect(container.read(voiceReplyProvider), isTrue);

      final both = Future.wait([voice.toggle(), voice.toggle()]); // 网慢，没等结果又点了一下
      await tester.pump(const Duration(milliseconds: 2));
      await both;
      expect(container.read(voiceReplyProvider), isTrue);
    });

    testWidgets('聊天页用 warmUp：一打开就把朗读引擎准备好', (tester) async {
      await pumpSpeaker(tester, warmUp: true);

      expect(speech.calls.where((c) => c.startsWith('prepare:')), hasLength(1));
    });

    testWidgets('聊天框不用 warmUp：打开时不碰朗读引擎', (tester) async {
      await pumpSpeaker(tester);

      expect(speech.calls, isEmpty);
    });

    testWidgets('离开页面：停止朗读', (tester) async {
      await pumpSpeaker(tester);
      speech.calls.clear();

      await tester.pumpWidget(const SizedBox());

      expect(speech.calls, contains('stop'));
    });

    testWidgets('详情页压在日历页上：两个宿主都在，一条回复只读一遍，由最上面的那个读', (tester) async {
      final navigator = GlobalKey<NavigatorState>();
      await tester.pumpWidget(ProviderScope(
        overrides: overrides(),
        child: MaterialApp(
          navigatorKey: navigator,
          home: const ChatSpeaker(child: Scaffold(body: Text('日历页'))),
        ),
      ));
      navigator.currentState!.push(MaterialPageRoute<void>(
        builder: (_) => const ChatSpeaker(child: Scaffold(body: Text('详情页'))),
      ));
      await tester.pumpAndSettle();

      reply('第一条回复');
      await tester.pump();

      expect(speech.spoken, ['第一条回复']);
      expect(chat.state.pendingSpeech, isNull);

      // 回到日历页之后，下一条回复由日历页读
      navigator.currentState!.pop();
      await tester.pumpAndSettle();
      speech.calls.clear();
      reply('第二条回复');
      await tester.pump();

      expect(speech.spoken, ['第二条回复']);
    });
  });

  group('voiceReplyProvider', () {
    ProviderContainer containerWith(AuthNotifier a) {
      final container = ProviderContainer(overrides: [authProvider.overrideWith((ref) => a)]);
      addTearDown(container.dispose);
      return container;
    }

    test('初始值取自用户资料；用户还没加载时是开', () {
      expect(containerWith(RecordingAuth(voiceReplyEnabled: false)).read(voiceReplyProvider), isFalse);
      expect(containerWith(RecordingAuth.signedOut()).read(voiceReplyProvider), isTrue);
    });

    test('切换：先在本地生效，再保存；再切一次回到开', () async {
      final container = containerWith(auth);

      final saving = container.read(voiceReplyProvider.notifier).toggle();
      expect(container.read(voiceReplyProvider), isFalse);
      await saving;
      await container.read(voiceReplyProvider.notifier).toggle();

      expect(container.read(voiceReplyProvider), isTrue);
      expect(auth.saved, [
        {'voiceReplyEnabled': false},
        {'voiceReplyEnabled': true},
      ]);
    });

    test('用户资料变了（别处修改、重新登录）：跟着变', () {
      final container = containerWith(auth);
      container.read(voiceReplyProvider);

      auth.serverChangedVoiceReply(false);

      expect(container.read(voiceReplyProvider), isFalse);
    });
  });
}
