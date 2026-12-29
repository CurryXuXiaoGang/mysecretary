import 'dart:async';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    // 回复结束后会重新拉聊天历史，这里给空列表
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = (_) => <dynamic>[]);
  });

  Future<void> tick() => Future<void>.delayed(Duration.zero);

  ChatNotifier notifierWith(Stream<Map<String, dynamic>> Function() stream, {List<ChatContext?>? seen}) => ChatNotifier(
        sendStream: (content, {inputType = 1, context, entry = 'chat'}) {
          seen?.add(context);
          return stream();
        },
      );

  test('一开始是 0', () {
    expect(const ChatState().completedReplies, 0);
  });

  test('回复正常结束（done）：加一，并且重新拉历史之后仍然保持', () async {
    final notifier = notifierWith(() => Stream.fromIterable([
          {'type': 'text', 'content': '好的'},
          {'type': 'done', 'outputTokens': 1},
        ]));

    await notifier.sendMessage('你好');

    expect(notifier.state.completedReplies, 1);
    expect(notifier.state.isStreaming, isFalse);
  });

  test('回复以错误结束（error 帧）：同样加一，因为错误之前工具可能已经改了任务', () async {
    final notifier = notifierWith(() => Stream.fromIterable([
          {'type': 'error', 'message': 'LLM 服务调用失败，请稍后重试'},
        ]));

    await notifier.sendMessage('删掉明天的任务');

    expect(notifier.state.completedReplies, 1);
    expect(notifier.state.error, 'LLM 服务调用失败，请稍后重试');
  });

  test('流中途抛异常：同样加一', () async {
    final notifier = notifierWith(() async* {
      yield {'type': 'text', 'content': '正在'};
      throw Exception('connection reset');
    });

    await notifier.sendMessage('你好');

    expect(notifier.state.completedReplies, 1);
    expect(notifier.state.isStreaming, isFalse);
  });

  test('连续两次回复：计数一直往上加', () async {
    final notifier = notifierWith(() => Stream.fromIterable([
          {'type': 'done', 'outputTokens': 1},
        ]));

    await notifier.sendMessage('一');
    await notifier.sendMessage('二');

    expect(notifier.state.completedReplies, 2);
  });

  test('正在回复时再次发送被忽略，计数不变', () async {
    final controller = StreamController<Map<String, dynamic>>();
    final notifier = notifierWith(() => controller.stream);

    final first = notifier.sendMessage('一');
    await tick();
    await notifier.sendMessage('二');
    expect(notifier.state.completedReplies, 0);

    controller.add({'type': 'done', 'outputTokens': 1});
    await controller.close();
    await first;
    expect(notifier.state.completedReplies, 1);
  });

  test('只刷新历史（比如打开聊天页）不改变计数', () async {
    final notifier = notifierWith(() => const Stream.empty());

    await notifier.loadHistory(refresh: true);

    expect(notifier.state.completedReplies, 0);
  });

  test('上下文原样交给发送函数；没有上下文时是空', () async {
    final seen = <ChatContext?>[];
    final notifier = notifierWith(() => Stream.fromIterable([
          {'type': 'done', 'outputTokens': 1},
        ]), seen: seen);

    await notifier.sendMessage('改到 16 点', context: const ChatContext.task('123'));
    await notifier.sendMessage('你好');

    expect(seen, [const ChatContext.task('123'), null]);
  });
}
