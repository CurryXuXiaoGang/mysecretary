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

  ChatNotifier build(List<Map<String, dynamic>> frames, void Function() onReset) => ChatNotifier(
        sendStream: (content, {inputType = 1, context, entry = 'chat'}) => Stream.fromIterable(frames),
        onTestAccountReset: () async => onReset(),
      );

  test('收到 reset_test_account 的 tool_result 并且回复结束：调用一次清空回调', () async {
    var called = 0;
    final notifier = build([
      {'type': 'tool_result', 'tool': 'reset_test_account', 'result': '{"done":true}'},
      {'type': 'text', 'content': '已清理'},
      {'type': 'done', 'outputTokens': 7},
    ], () => called++);

    await notifier.sendMessage('清理数据');

    expect(called, 1);
  });

  test('别的工具的 tool_result 不触发', () async {
    var called = 0;
    final notifier = build([
      {'type': 'tool_result', 'tool': 'create_task', 'result': '{"done":true}'},
      {'type': 'done', 'outputTokens': 7},
    ], () => called++);

    await notifier.sendMessage('明天开会');

    expect(called, 0);
  });

  test('没有工具调用的普通回复不触发', () async {
    var called = 0;
    final notifier = build([
      {'type': 'text', 'content': '你好'},
      {'type': 'done', 'outputTokens': 7},
    ], () => called++);

    await notifier.sendMessage('你好');

    expect(called, 0);
  });
}
