import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/chat_context.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('ChatContext', () {
    test('日历上下文：日期按 YYYY-MM-DD 写，个位数补零', () {
      expect(ChatContext.calendar(DateTime(2026, 3, 5)).toJson(), {'type': 'calendar', 'date': '2026-03-05'});
    });

    test('任务上下文：只有类型和任务编号', () {
      expect(const ChatContext.task('123').toJson(), {'type': 'task', 'taskId': '123'});
    });

    test('回答插件的提问：发出去的只有插件编号，问的那句服务端自己查', () {
      expect(const ChatContext.plugin('u-3f2a', question: '今天体重多少？').toJson(), {'type': 'plugin', 'pluginId': 'u-3f2a'});
    });

    test('复盘页上下文：带正在看的月份，个位数补零', () {
      expect(ChatContext.review(DateTime(2026, 3)).toJson(), {'type': 'review', 'month': '2026-03'});
      expect(ChatContext.review(DateTime(2026, 12)).toJson(), {'type': 'review', 'month': '2026-12'});
      expect(ChatContext.review(DateTime(2026, 12)), ChatContext.review(DateTime(2026, 12, 31)));
      expect(ChatContext.review(DateTime(2026, 12)), isNot(ChatContext.review(DateTime(2026, 11))));
    });

    test('相同内容相等，不同内容不相等', () {
      expect(ChatContext.calendar(DateTime(2026, 12, 22)), ChatContext.calendar(DateTime(2026, 12, 22, 18, 30)));
      expect(ChatContext.calendar(DateTime(2026, 12, 22)), isNot(ChatContext.calendar(DateTime(2026, 12, 23))));
      expect(const ChatContext.task('1'), const ChatContext.task('1'));
      expect(const ChatContext.task('1'), isNot(const ChatContext.task('2')));
      expect(const ChatContext.plugin('1', question: '问'), const ChatContext.plugin('1', question: '问'));
      expect(const ChatContext.plugin('1', question: '问'), isNot(const ChatContext.plugin('2', question: '问')));
      expect(const ChatContext.plugin('1', question: '问'), isNot(const ChatContext.task('1')));
    });
  });

  group('ApiService.sendMessage 的请求体', () {
    late FakeHttp http;

    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
      http = FakeHttp();
      ApiService().init(httpClientAdapter: http);
    });

    Future<Map<String, dynamic>> bodyOfSend({ChatContext? context}) async {
      await ApiService().sendMessage('改到 16 点', inputType: 2, context: context).drain<void>();
      final data = http.requests.single.data;
      return (data is String ? jsonDecode(data) : data) as Map<String, dynamic>;
    }

    test('不带上下文（聊天页）：请求体里没有 context', () async {
      expect(await bodyOfSend(), {'content': '改到 16 点', 'inputType': 2, 'entry': 'chat'});
    });

    test('日历页：带日历上下文', () async {
      expect(await bodyOfSend(context: ChatContext.calendar(DateTime(2026, 12, 22))), {
        'content': '改到 16 点',
        'inputType': 2, 'entry': 'chat',
        'context': {'type': 'calendar', 'date': '2026-12-22'},
      });
    });

    test('详情页：带任务上下文', () async {
      expect(await bodyOfSend(context: const ChatContext.task('123')), {
        'content': '改到 16 点',
        'inputType': 2, 'entry': 'chat',
        'context': {'type': 'task', 'taskId': '123'},
      });
    });

    test('提问页：带插件编号，不带问的那句', () async {
      expect(await bodyOfSend(context: const ChatContext.plugin('u-3f2a', question: '今天体重多少？')), {
        'content': '改到 16 点',
        'inputType': 2, 'entry': 'chat',
        'context': {'type': 'plugin', 'pluginId': 'u-3f2a'},
      });
    });
  });
}
