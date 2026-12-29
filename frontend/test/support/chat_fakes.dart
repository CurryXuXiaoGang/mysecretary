import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/models/chat_message.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/speech_output.dart';
import 'auth_fakes.dart';

class SentMessage {
  const SentMessage(this.content, this.inputType, this.context, this.entry);
  final String content;
  final int inputType;
  final ChatContext? context;
  final String entry;
}

// 不连服务端的聊天状态：记下发了什么、拉了几次历史，状态由测试直接设置
class FakeChatNotifier extends ChatNotifier {
  FakeChatNotifier([ChatState initial = const ChatState()]) {
    state = initial;
  }

  final sent = <SentMessage>[];
  int loadHistoryCalls = 0;

  void emit(ChatState next) => state = next;

  @override
  Future<void> loadHistory({bool refresh = false}) async {
    loadHistoryCalls++;
  }

  @override
  Future<void> sendMessage(String content,
      {int inputType = 1, ChatContext? context, String entry = 'chat'}) async {
    sent.add(SentMessage(content, inputType, context, entry));
  }
}

ChatMessage chatMessage(String id, String content, {int role = 2}) => ChatMessage(
      id: id,
      userId: 'u1',
      role: role,
      content: content,
      inputType: 1,
      isProactiveGreeting: false,
      countedInQuota: false,
      createdAt: DateTime(2026, 12, 22, 15, 30),
    );

class FakeSpeech implements SpeechOutput {
  final calls = <String>[];

  List<String> get spoken => [for (final c in calls) if (c.startsWith('speak:')) c.substring(6)];

  @override
  Future<void> prepare(String languageTag) async => calls.add('prepare:$languageTag');

  @override
  Future<void> speak(String text, String languageTag) async => calls.add('speak:$text');

  @override
  Future<void> stop() async => calls.add('stop');

  @override
  Future<void> reconfigureAudioSession() async => calls.add('reconfigure');
}

// 已登录，并记下保存了哪些设置；保存「语音回复」之后用户资料里的值也跟着变，和线上一致
class RecordingAuth extends AuthNotifier {
  RecordingAuth({bool voiceReplyEnabled = true}) : super(onSignedOut: () async {}) {
    state = AuthState(user: testUser.copyWith(voiceReplyEnabled: voiceReplyEnabled));
  }

  // 用户资料还没加载出来
  RecordingAuth.signedOut() : super(onSignedOut: () async {});

  final saved = <Map<String, dynamic>>[];

  // 模拟服务端的用户资料变了（别处修改、重新登录）
  void serverChangedVoiceReply(bool value) => state = AuthState(user: testUser.copyWith(voiceReplyEnabled: value));

  @override
  Future<void> updateSettings(Map<String, dynamic> settings) async {
    saved.add(settings);
    final value = settings['voiceReplyEnabled'];
    if (value is bool && state.user != null) state = state.copyWith(user: state.user!.copyWith(voiceReplyEnabled: value));
  }
}
