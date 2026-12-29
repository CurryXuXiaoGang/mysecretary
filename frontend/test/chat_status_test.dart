import 'dart:async';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = (_) => <dynamic>[]);
  });

  Future<void> tick() => Future<void>.delayed(Duration.zero);

  test('status 帧显示在状态里，收到 text 后清除，状态文字不进流式内容和待朗读内容', () async {
    final controller = StreamController<Map<String, dynamic>>();
    final notifier = ChatNotifier(sendStream: (content, {inputType = 1, context, entry = 'chat'}) => controller.stream);

    // 监听流程中出现过的 pendingSpeech 值
    final collectedSpeech = <String>[];
    notifier.addListener((s) {
      if (s.pendingSpeech != null) collectedSpeech.add(s.pendingSpeech!);
    });

    final sending = notifier.sendMessage('明天北京天气');
    await tick();
    expect(notifier.state.statusMessage, isNull);

    controller.add({'type': 'status', 'message': '正在联网查资料（消耗 15 点）…'});
    await tick();
    expect(notifier.state.statusMessage, '正在联网查资料（消耗 15 点）…');
    expect(notifier.state.headerStatusLabel('正在思考…', '随时为您服务'), '正在联网查资料（消耗 15 点）…');
    expect(notifier.state.streamingContent, '');

    controller.add({'type': 'text', 'content': '明天有小雨。'});
    await tick();
    expect(notifier.state.statusMessage, isNull);
    expect(notifier.state.headerStatusLabel('正在思考…', '随时为您服务'), '正在思考…');
    expect(notifier.state.streamingContent, '明天有小雨。');

    controller.add({'type': 'done', 'outputTokens': 5});
    await controller.close();
    await sending;

    expect(notifier.state.isStreaming, isFalse);
    expect(notifier.state.statusMessage, isNull);
    // 流程中出现过 '明天有小雨。'（done 帧后 loadHistory 之前被设入）
    expect(collectedSpeech, contains('明天有小雨。'));
    // 状态文字没有进入朗读内容
    expect(collectedSpeech.any((s) => s.contains('正在联网查资料')), isFalse);
  });

  test('不认识的帧类型被忽略，不中断流', () async {
    final controller = StreamController<Map<String, dynamic>>();
    final notifier = ChatNotifier(sendStream: (content, {inputType = 1, context, entry = 'chat'}) => controller.stream);

    // 监听流程中出现过的 pendingSpeech 值
    final collectedSpeech = <String>[];
    notifier.addListener((s) {
      if (s.pendingSpeech != null) collectedSpeech.add(s.pendingSpeech!);
    });

    final sending = notifier.sendMessage('你好');
    controller.add({'type': 'something_new', 'x': 1});
    controller.add({'type': 'text', 'content': '你好呀'});
    controller.add({'type': 'done', 'outputTokens': 1});
    await controller.close();
    await sending;

    expect(collectedSpeech, contains('你好呀'));
  });

  test('出错时清除状态', () async {
    final controller = StreamController<Map<String, dynamic>>();
    final notifier = ChatNotifier(sendStream: (content, {inputType = 1, context, entry = 'chat'}) => controller.stream);

    final sending = notifier.sendMessage('明天北京天气');
    controller.add({'type': 'status', 'message': '正在联网查资料（消耗 15 点）…'});
    await tick();
    controller.add({'type': 'error', 'message': 'LLM 服务调用失败，请稍后重试'});
    await controller.close();
    await sending;

    expect(notifier.state.statusMessage, isNull);
    expect(notifier.state.isStreaming, isFalse);
    expect(notifier.state.error, 'LLM 服务调用失败，请稍后重试');
  });

  test('顶部状态行文案：空闲时「随时为您服务」，流式时「正在思考…」，有状态时显示状态', () {
    expect(const ChatState().headerStatusLabel('正在思考…', '随时为您服务'), '随时为您服务');
    expect(const ChatState(isStreaming: true).headerStatusLabel('正在思考…', '随时为您服务'), '正在思考…');
    expect(const ChatState(isStreaming: true, statusMessage: '正在联网查资料（消耗 15 点）…').headerStatusLabel('正在思考…', '随时为您服务'), '正在联网查资料（消耗 15 点）…');
    expect(const ChatState(isStreaming: false, statusMessage: '残留的状态').headerStatusLabel('正在思考…', '随时为您服务'), '随时为您服务');
  });
}
