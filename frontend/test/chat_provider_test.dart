import 'dart:async';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

const _weight = ChatContext.plugin('u-1', question: '今天体重多少？');

Map<String, dynamic> _saved(String id, int role, String content) =>
    {'id': id, 'userId': 'u', 'role': role, 'content': content, 'inputType': 1,
     'createdAt': DateTime.now().add(Duration(milliseconds: int.parse(id))).toUtc().toIso8601String()}; // 刚存进去的

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http; // 只用来取聊天历史
  late StreamController<Map<String, dynamic>> reply;
  late ChatNotifier chat;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp()..body = <dynamic>[];
    ApiService().init(httpClientAdapter: http);
    reply = StreamController();
    chat = ChatNotifier(sendStream: (content, {inputType = 1, context, entry = 'chat'}) => reply.stream);
  });

  Future<void> tick() => Future<void>.delayed(const Duration(milliseconds: 5));
  List<(int, String)> onScreen() => [for (final m in chat.state.messages) (m.role, m.content)];

  /// 下一次取历史先扣着，返回的 Completer 完成了才送到；送到的是 [body]，之后再取的是 [later]
  Completer<void> hold(List<Object> body, {List<Object> later = const []}) {
    final arrives = Completer<void>();
    var first = true;
    http
      ..beforeFetch = (o) {
        o.extra['body'] = first ? body : later;
        final wait = first ? arrives.future : Future<void>.value();
        first = false;
        return wait;
      }
      ..bodyOf = ((o) => o.extra['body'] as Object);
    return arrives;
  }

  test('回答插件的提问：先补上问的那句，再加用户的话', () async {
    unawaited(chat.sendMessage('62.4', context: _weight));
    expect(onScreen(), [(2, '今天体重多少？'), (1, '62.4')]);
    expect(chat.state.isStreaming, isTrue);
  });

  test('别的消息照旧，只加用户的话', () async {
    unawaited(chat.sendMessage('改到 16 点', context: const ChatContext.task('1')));
    expect(onScreen(), [(1, '改到 16 点')]);
  });

  test('从通知打开 App，历史晚到：刚发的话还在，正在来的回复也不断', () async {
    final arrives = hold([_saved('1', 1, '昨天说的')]);
    final loading = chat.loadHistory(refresh: true);
    await tick();
    unawaited(chat.sendMessage('62.4', context: _weight));
    reply.add({'type': 'text', 'content': '记'});
    await tick();

    arrives.complete();
    await loading;

    expect(onScreen(), [(1, '昨天说的'), (2, '今天体重多少？'), (1, '62.4')]);
    expect([chat.state.isStreaming, chat.state.streamingContent, chat.state.isLoading], [true, '记', false]);
  });

  test('历史比整条回复还晚到：再取一次，回复不会没了', () async {
    final arrives = hold([_saved('1', 1, '昨天说的')], later: [
      _saved('1', 1, '昨天说的'),
      _saved('2', 2, '今天体重多少？'),
      _saved('3', 1, '62.4'),
      _saved('4', 2, '记好了'),
    ]);
    final loading = chat.loadHistory(refresh: true);
    await tick();
    final sending = chat.sendMessage('62.4', context: _weight);
    reply
      ..add({'type': 'text', 'content': '记好了'})
      ..add({'type': 'done'});
    await tick();

    arrives.complete();
    await Future.wait([loading, sending]);

    expect(onScreen(), [(1, '昨天说的'), (2, '今天体重多少？'), (1, '62.4'), (2, '记好了')]);
    expect(http.requests, hasLength(2));
  });

  test('回复完重新取：换成服务端存的，不重复', () async {
    http.body = [_saved('2', 2, '今天体重多少？'), _saved('3', 1, '62.4'), _saved('4', 2, '记好了')];
    final sending = chat.sendMessage('62.4', context: _weight);
    reply.add({'type': 'done'});
    await sending;
    expect(onScreen(), [(2, '今天体重多少？'), (1, '62.4'), (2, '记好了')]);
    expect(http.requests, hasLength(1));
  });
}
