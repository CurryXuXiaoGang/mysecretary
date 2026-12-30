import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/main.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');

Map<String, dynamic> _saved(int id, int role, String content, {Duration ago = Duration.zero}) => {
      'id': '$id', 'userId': 'u', 'role': role, 'content': content, 'inputType': 1,
      'createdAt': DateTime.now().subtract(ago).add(Duration(milliseconds: id)).toUtc().toIso8601String(),
    };
final _card = PluginCardRecord.fromJson(const {
  'pluginId': 'u-1', 'pluginName': '每日一句', 'card': {'blocks': [{'type': 'text', 'text': '今天的卡片'}]},
});

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http; // 只用来取聊天记录
  late List<Object> history;
  late StreamController<Map<String, dynamic>> reply;
  late ChatNotifier chat;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    history = [_saved(1, 2, '早先的回复', ago: const Duration(hours: 1))];
    http = FakeHttp()..bodyOf = (_) => history;
    ApiService().init(httpClientAdapter: http);
    chat = ChatNotifier(sendStream: (content, {inputType = 1, context, entry = 'chat'}) => (reply = StreamController()).stream);
  });

  Future<void> tick() => Future<void>.delayed(const Duration(milliseconds: 5));
  List<String> seen() => [for (final m in chat.state.messages) m.isPluginDailyCard ? '卡片' : m.content];
  /// 说一句，秘书回一句；存进服务端的是 [saves]
  Future<void> talk(String text, String answer, List<Object> saves) async {
    final sending = chat.sendMessage(text);
    history = [...history, ...saves];
    reply..add({'type': 'text', 'content': answer})..add({'type': 'done'});
    await sending;
  }

  test('Scenario 收到问候以后说了一句：问候和卡片还在上面，下面是这句话和回复', () async {
    await chat.loadHistory(refresh: true);
    chat..addProactiveGreeting('早上好')..addPluginDailyCards([_card]);
    await talk('加一条三点开会', '加好了', [_saved(2, 1, '加一条三点开会'), _saved(3, 2, '加好了')]);
    expect(seen(), ['早先的回复', '早上好', '卡片', '加一条三点开会', '加好了']);
    expect(chat.state.messages.last.id, '3'); // 换成服务端存的，不是两份
  });

  test('再打开聊天页（切了一次标签）：都还在', () async {
    await chat.loadHistory(refresh: true);
    chat..addProactiveGreeting('早上好')..addPluginDailyCards([_card]);
    await chat.loadHistory(refresh: true);
    expect(seen(), ['早先的回复', '早上好', '卡片']);
  });

  test('没发出去的话：后来说成了别的，它还在原处；其实存上了的只显示一份', () async {
    await chat.loadHistory(refresh: true);
    final failing = chat.sendMessage('没发出去的');
    reply.add({'type': 'error', 'message': '出错了'});
    await failing;
    await talk('你好', '在的', [_saved(2, 1, '你好'), _saved(3, 2, '在的')]);
    expect(seen(), ['早先的回复', '没发出去的', '你好', '在的']);

    history = [...history.take(1), _saved(4, 1, '没发出去的'), _saved(5, 2, '晚到的回复'), ...history.skip(1)];
    await chat.loadHistory(refresh: true);
    expect(seen().where((x) => x == '没发出去的'), hasLength(1));
  });

  test('翻出来的更早的消息：说完一句还在，还能接着往上翻', () async {
    history = [for (var i = 21; i <= 40; i++) _saved(i, 2, '第 $i 条', ago: const Duration(hours: 1))];
    await chat.loadHistory(refresh: true);
    chat.addProactiveGreeting('早上好');
    final recent = history;
    history = [for (var i = 1; i <= 20; i++) _saved(i, 2, '第 $i 条', ago: const Duration(hours: 2))];
    await chat.loadHistory();
    expect(http.requests.last.queryParameters['before_id'], '21');
    history = recent.skip(2).toList();
    await talk('你好', '在的', [_saved(41, 1, '你好'), _saved(42, 2, '在的')]);
    expect(seen().take(2), ['第 1 条', '第 2 条']);
    expect(seen().skip(40), ['早上好', '你好', '在的']);
    expect(chat.state.hasMore, isTrue);
  });

  test('最上面是只在本机的（记录还空着时就问候了）：往上翻时不拿它当起点', () async {
    history = [];
    await chat.loadHistory(refresh: true);
    chat.addProactiveGreeting('早上好');
    final before = http.requests.length;
    await chat.loadHistory();
    expect(http.requests, hasLength(before));
  });

  test('正在回复时卡片才取回来：等回完了再放，不插在问题和回答中间', () async {
    await chat.loadHistory(refresh: true);
    final sending = chat.sendMessage('你好');
    chat.addPluginDailyCards([_card]);
    expect(seen(), ['早先的回复', '你好']);
    history = [...history, _saved(2, 1, '你好'), _saved(3, 2, '在的')];
    reply..add({'type': 'text', 'content': '在的'})..add({'type': 'done'});
    await sending;
    expect(seen(), ['早先的回复', '你好', '在的', '卡片']);
  });

  test('回完了，重取却断了网：回复还看得见', () async {
    await chat.loadHistory(refresh: true);
    final sending = chat.sendMessage('你好');
    http.statusOf = (_) => 503;
    reply..add({'type': 'text', 'content': '在的'})..add({'type': 'done'});
    await sending;
    expect(seen(), ['早先的回复', '你好', '在的']);
  });

  test('说完就切走，5 分钟以后才读到「回完了」：同一条回复只有一份', () async {
    await chat.loadHistory(refresh: true);
    final sending = chat.sendMessage('你好');
    final saved = DateTime.now().subtract(const Duration(minutes: 5)).add(const Duration(milliseconds: 50));
    await Future<void>.delayed(const Duration(milliseconds: 120)); // 服务端那时就存好了，和读到时差 5 分钟以上
    history = [...history, for (final (id, role, text) in [(2, 1, '你好'), (3, 2, '在的')])
      {..._saved(id, role, text), 'createdAt': saved.add(Duration(milliseconds: id)).toUtc().toIso8601String()}];
    reply..add({'type': 'text', 'content': '在的'})..add({'type': 'done'});
    await sending;
    expect(seen(), ['早先的回复', '你好', '在的']);
  });

  test('先取的晚到，后取的已经用上了：旧的不盖掉新的', () async {
    final slow = Completer<void>();
    var calls = 0;
    http
      ..beforeFetch = (o) async {
        o.extra['body'] = history; // 服务端收到请求那一刻的
        if (++calls == 1) await slow.future;
      }
      ..bodyOf = (o) => o.extra['body'] as Object;
    final first = chat.loadHistory(refresh: true);
    await tick();
    history = [...history, _saved(2, 2, '新的')];
    await chat.loadHistory(refresh: true);
    slow.complete();
    await first;
    expect(seen(), ['早先的回复', '新的']);
  });

  test('先取的没取到、还晚到，后取的已经用上了：不写原因', () async {
    final slow = Completer<void>();
    var calls = 0;
    http.beforeFetch = (o) async {
      if (++calls > 1) return;
      await slow.future;
      throw DioException.connectionError(requestOptions: o, reason: '断网了');
    };
    final first = chat.loadHistory(refresh: true);
    await tick();
    await chat.loadHistory(refresh: true);
    slow.complete();
    await first;
    expect([seen(), chat.state.loadError, chat.state.isLoading], [['早先的回复'], null, false]);
  });

  group('回复途中切走，连接断了', () {
    late List<String?> reasons; // 页面上出现过的原因
    var synced = 0;
    bool? asked; // 同步系统日历时能不能弹权限请求
    setUp(() async {
      synced = 0;
      asked = null;
      chat = ChatNotifier(
        sendStream: (content, {inputType = 1, context, entry = 'chat'}) => (reply = StreamController()).stream,
        onMessageDone: ({required ask}) async {
          synced++;
          asked = ask;
        },
      );
      await chat.loadHistory(refresh: true);
      reasons = [];
      chat.addListener((s) => reasons.add(s.error), fireImmediately: false);
    });

    test('Scenario 其实回好了：一直没写过没网；和回完了一样，同步日历、排提醒', () async {
      final sending = chat.sendMessage('明天三点开会');
      chat.goingAway();
      reply.addError(Exception('断了')); // 还在后台的时候就断了
      await tick();
      expect(chat.state.isStreaming, isTrue);
      history = [...history, _saved(2, 1, '明天三点开会'), _saved(3, 2, '加好了')];
      chat.cameBack();
      await sending;
      expect([chat.state.isStreaming, seen()], [false, ['早先的回复', '明天三点开会', '加好了']]);
      expect(reasons.nonNulls, isEmpty);
      expect([synced, chat.state.completedReplies, chat.state.pendingSpeech], [1, 1, null]);
      expect(asked, isFalse); // 是切回来补看到的：不能弹权限请求
    });

    /// 说一句、切走再回来，连接断了。[then]：1 秒以后
    Future<void> drops(WidgetTester tester, {required int status, required void Function() then}) async {
      unawaited(chat.sendMessage('明天三点开会'));
      chat
        ..goingAway()
        ..cameBack();
      http.statusOf = (_) => status;
      reply.addError(Exception('断了'));
      await tester.pump(const Duration(seconds: 1));
      expect([chat.state.isStreaming, chat.state.error], [true, null]); // 还在看，先不写原因
      then();
      await tester.pump(const Duration(seconds: 10));
      await tester.pump();
      expect(chat.state.isStreaming, isFalse);
    }
    void answered() => history = [...history, _saved(2, 1, '明天三点开会'), _saved(3, 2, '加好了')];

    testWidgets('人还在后台：断了多久都不下结论，也不去取；回来了再看', (tester) async {
      final before = http.requests.length;
      unawaited(chat.sendMessage('明天三点开会'));
      chat.goingAway();
      reply.addError(Exception('断了'));
      await tester.pump(const Duration(minutes: 1));
      expect([chat.state.isStreaming, chat.state.error, http.requests.length], [true, null, before]);
      answered();
      chat.cameBack();
      await tester.pump(const Duration(seconds: 1));
      await tester.pump();
      expect([seen().last, reasons.nonNulls, synced], ['加好了', isEmpty, 1]);
    });

    testWidgets('回来时秘书还差几秒回完：等到了，不写没网', (tester) async {
      await drops(tester, status: 200, then: answered);
      expect([seen().last, reasons.nonNulls, synced], ['加好了', isEmpty, 1]);
    });

    testWidgets('刚回来网络还没通，几秒以后通了：也不写没网', (tester) async {
      await drops(tester, status: 503, then: () {
        answered();
        http.statusOf = (_) => 200;
      });
      expect([seen().last, reasons.nonNulls, synced], ['加好了', isEmpty, 1]);
    });

    testWidgets('服务端收到了、要想十几秒才回完：等到了，不写没网', (tester) async {
      history = [...history, _saved(2, 1, '明天三点开会')];
      unawaited(chat.sendMessage('明天三点开会'));
      chat
        ..goingAway()
        ..cameBack();
      reply.addError(Exception('断了'));
      for (var i = 0; i < 12; i++) {
        await tester.pump(const Duration(seconds: 1));
      }
      expect([chat.state.isStreaming, chat.state.error], [true, null]);
      history = [...history, _saved(3, 2, '加好了')];
      await tester.pump(const Duration(seconds: 3));
      await tester.pump();
      expect([chat.state.isStreaming, seen().last, reasons.nonNulls, synced], [false, '加好了', isEmpty, 1]);
    });

    testWidgets('服务端收到了、一直没回好（它自己出错了）：半分钟以后写原因', (tester) async {
      history = [...history, _saved(2, 1, '明天三点开会')];
      unawaited(chat.sendMessage('明天三点开会'));
      chat
        ..goingAway()
        ..cameBack();
      reply.addError(Exception('断了'));
      for (var i = 0; i < 40; i++) {
        await tester.pump(const Duration(seconds: 1));
      }
      expect([chat.state.isStreaming, chat.state.error], [false, '网络连接失败，请检查网络后重试']);
    });

    testWidgets('真的没有回好：原因照写，不同步；之后切回来取到了回答，再收起来', (tester) async {
      await drops(tester, status: 200, then: () {});
      expect([seen().last, chat.state.error, synced], ['明天三点开会', '网络连接失败，请检查网络后重试', 0]);
      answered();
      unawaited(chat.refresh());
      await tester.pump(const Duration(seconds: 1));
      await tester.pump();
      expect([seen().last, chat.state.error], ['加好了', null]);
    });

    testWidgets('一直连不上（每次都要等很久）：十秒左右写原因，不一直显示正在思考', (tester) async {
      http.beforeFetch = (o) => Future.delayed(const Duration(seconds: 10), () => throw DioException.connectionTimeout(timeout: const Duration(seconds: 10), requestOptions: o));
      unawaited(chat.sendMessage('明天三点开会'));
      chat
        ..goingAway()
        ..cameBack();
      reply.addError(Exception('断了'));
      await tester.pump();
      for (var i = 0; i < 12; i++) {
        await tester.pump(const Duration(seconds: 1));
      }
      expect([chat.state.isStreaming, chat.state.error], [false, '网络连接失败，请检查网络后重试']);
      await tester.pump(const Duration(seconds: 20));
    });

    test('服务端明说出错的：马上写它的说明，不用等；切走时在电脑上说的，补上', () async {
      final sending = chat.sendMessage('明天三点开会');
      chat
        ..goingAway()
        ..cameBack();
      await chat.refresh(); // 还在回复，这次没取
      history = [...history, _saved(2, 1, '在电脑上说的'), _saved(3, 2, '电脑上回的')];
      final slow = Completer<void>();
      http.beforeFetch = (_) => slow.future;
      reply.add({'type': 'error', 'message': 'LLM 服务调用失败'});
      await tick();
      expect([chat.state.isStreaming, chat.state.error], [false, 'LLM 服务调用失败']);
      slow.complete();
      await sending;
      expect(seen(), containsAll(['在电脑上说的', '电脑上回的']));
    });

    testWidgets('看的途中又切走：先停下，回来接着看，不在后台把机会用完', (tester) async {
      unawaited(chat.sendMessage('明天三点开会'));
      chat
        ..goingAway()
        ..cameBack();
      reply.addError(Exception('断了'));
      await tester.pump(const Duration(seconds: 1)); // 看过一次，还没回好
      chat.goingAway();
      await tester.pump(const Duration(minutes: 1));
      expect([chat.state.isStreaming, chat.state.error], [true, null]);
      answered();
      chat.cameBack();
      await tester.pump(const Duration(seconds: 3));
      await tester.pump();
      expect([seen().last, reasons.nonNulls], ['加好了', isEmpty]);
    });

    test('没切走过的不多看一眼：马上写原因', () async {
      final before = http.requests.length;
      final sending = chat.sendMessage('明天三点开会');
      reply.addError(Exception('断了'));
      await sending;
      expect(http.requests, hasLength(before));
    });
  });

  group('有没有得到回答，看的是说的那一句', () {
    test('没网没发出去，人到电脑上说了别的、也有回答，再切回手机：这句的原因还在', () async {
      await chat.loadHistory(refresh: true);
      final sending = chat.sendMessage('明天三点开会');
      reply.addError(Exception('断网'));
      await sending;
      history = [...history, _saved(2, 1, '在电脑上说的'), _saved(3, 2, '电脑上回的')];
      await chat.refresh();
      expect([seen(), chat.state.error], [['早先的回复', '明天三点开会', '在电脑上说的', '电脑上回的'], '网络连接失败，请检查网络后重试']);
      expect(chat.state.messages.firstWhere((m) => m.id == chat.state.lastSaid).content, '明天三点开会'); // 画在这一句下面
    });

    test('这一句后来存进去、有了回答：原因收起来，后面又在电脑上说的不影响', () async {
      await chat.loadHistory(refresh: true);
      final sending = chat.sendMessage('明天三点开会');
      reply.addError(Exception('断网'));
      await sending;
      history = [...history, _saved(2, 1, '明天三点开会'), _saved(3, 2, '加好了'), _saved(4, 1, '在电脑上说的', ago: const Duration(seconds: -5))];
      await chat.refresh();
      expect([seen().last, chat.state.error], ['在电脑上说的', null]);
    });

    test('正在回复时取到过已经存好的回复，之后才读到「回完了」：只有一份，再取也是', () async {
      await chat.loadHistory(refresh: true);
      final sending = chat.sendMessage('你好');
      reply.add({'type': 'text', 'content': '在的'});
      await tick();
      history = [...history, _saved(2, 1, '你好'), _saved(3, 2, '在的')];
      await chat.loadHistory(refresh: true); // 切了一次标签
      reply.add({'type': 'done'});
      await sending;
      expect(seen(), ['早先的回复', '你好', '在的']);
      await chat.loadHistory(refresh: true);
      expect(seen(), ['早先的回复', '你好', '在的']);
    });

    test('没切走过，连接悄悄断了，回答已经看得见：不写没网', () async {
      await chat.loadHistory(refresh: true);
      final sending = chat.sendMessage('你好');
      history = [...history, _saved(2, 1, '你好'), _saved(3, 2, '在的')];
      await chat.loadHistory(refresh: true);
      reply.addError(Exception('断了'));
      await sending;
      expect([seen(), chat.state.error], [['早先的回复', '你好', '在的'], null]);
    });

    test('同样的话说第二遍没发出去：不把上一遍的回答当成它的', () async {
      await chat.loadHistory(refresh: true);
      await talk('你好', '在的', [_saved(2, 1, '你好'), _saved(3, 2, '在的')]);
      final sending = chat.sendMessage('你好');
      reply.addError(Exception('断网'));
      await sending;
      await chat.refresh();
      expect([seen(), chat.state.error], [['早先的回复', '你好', '在的', '你好'], '网络连接失败，请检查网络后重试']);
    });
  });

  test('切回来的重取还没回来，又说了一句：晚到的那份旧的，不盖掉后来的', () async {
    await chat.loadHistory(refresh: true);
    final slow = Completer<void>();
    var calls = 0;
    http
      ..beforeFetch = (o) async {
        o.extra['body'] = history; // 服务端收到请求那一刻的
        if (++calls == 1) await slow.future;
      }
      ..bodyOf = (o) => o.extra['body'] as Object;
    final first = chat.refresh();
    await tick();
    await talk('明天三点开会', '加好了', [_saved(2, 1, '明天三点开会'), _saved(3, 2, '加好了')]);
    slow.complete();
    await first;
    expect(seen(), ['早先的回复', '明天三点开会', '加好了']);
  });

  test('切回来时 App 叫重取，聊天页等的是同一次；上一次的还没回来，也另取', () async {
    await chat.loadHistory(refresh: true);
    final before = http.requests.length;
    final slow = Completer<void>();
    http.beforeFetch = (_) => slow.future;
    unawaited(chat.refresh());
    await tick();
    http.beforeFetch = null;
    history = [...history, _saved(2, 2, '新的')];
    unawaited(chat.refresh());
    await chat.refreshed;
    expect(seen(), ['早先的回复', '新的']);
    expect(http.requests, hasLength(before + 1));
    slow.complete();
    await tick();
    expect(http.requests, hasLength(before + 2));
  });

  test('在聊天里清空了测试数据：以前的整段不要，问候也不留', () async {
    await chat.loadHistory(refresh: true);
    chat.addProactiveGreeting('早上好');
    final sending = chat.sendMessage('清理数据');
    history = [_saved(8, 1, '清理数据'), _saved(9, 2, '清空了')];
    reply..add({'type': 'tool_result', 'tool': 'reset_test_account'})..add({'type': 'text', 'content': '清空了'})..add({'type': 'done'});
    await sending;
    expect(seen(), ['清理数据', '清空了']);
  });

  test('清空测试数据以前就去取的记录，清空以后才到：不用', () async {
    await chat.loadHistory(refresh: true);
    final sending = chat.sendMessage('清理数据');
    final slow = Completer<void>();
    var calls = 0;
    http
      ..beforeFetch = (o) async {
        o.extra['body'] = history; // 服务端收到请求那一刻的
        if (++calls == 1) return slow.future;
        throw DioException.connectionError(requestOptions: o, reason: '断网了');
      }
      ..bodyOf = (o) => o.extra['body'] as Object;
    final early = chat.loadHistory(refresh: true);
    await tick();
    reply..add({'type': 'tool_result', 'tool': 'reset_test_account'})..add({'type': 'done'});
    await sending;
    slow.complete();
    await early;
    expect(seen(), isEmpty);
  });

  test('没开朗读，这句回复没人读走；再说一句，回的一字不差：照样交出去读', () async {
    final toRead = <String>[];
    var last = chat.state.pendingSpeech;
    chat.addListener((s) {
      if (s.pendingSpeech != null && s.pendingSpeech != last) toRead.add(s.pendingSpeech!);
      last = s.pendingSpeech;
    });
    for (var i = 0; i < 2; i++) {
      await talk('好的', '记下了', const []);
    }
    expect(toRead, ['记下了', '记下了']);
  });

  test('Scenario 在别处清掉的记录：跟着没有，只在本机的还在', () async {
    await chat.loadHistory(refresh: true);
    chat.addProactiveGreeting('早上好');
    history = [];
    await chat.loadHistory(refresh: true);
    expect(seen(), ['早上好']);
  });

  test('换了人登录：整个重来，没有上一个人的内容', () async {
    final auth = FakeAccountAuth(testUser);
    final container = ProviderContainer(overrides: [authProvider.overrideWith((_) => auth)]);
    addTearDown(container.dispose);
    container.read(chatProvider.notifier).addProactiveGreeting('早上好，小明');
    final old = container.read(chatProvider.notifier);
    await auth.logout();
    expect(container.read(chatProvider).messages, isEmpty);
    expect(identical(container.read(chatProvider.notifier), old), isFalse);
  });

  testWidgets('Scenario 切一次标签：真的 App 里问候和每日卡片都还在，也不再问候一遍', (tester) async {
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
    addTearDown(() => messenger.setMockMethodCallHandler(_calendarChannel, null));
    http.bodyOf = (o) => switch (o.path) {
          '/plugins' => [
              {'id': 'u-1', 'name': '每日一句', 'intro': '…', 'icon': {'glyph': '句', 'color': '#2563EB'}, 'needsAccount': false, 'hasDailyCard': true, 'installed': true, 'mine': true, 'needsFix': false},
            ],
          '/plugins/daily-cards' => [{'pluginId': 'u-1', 'pluginName': '每日一句', 'card': {'blocks': [{'type': 'text', 'text': '今天的卡片'}]}}],
          '/chat/messages' => history,
          _ => {'tasks': [], 'marks': <String, int>{}, 'success': true},
        };
    Future<void> run() async {
      for (var i = 0; i < 30; i++) {
        await tester.pump(const Duration(milliseconds: 50));
      }
    }

    await tester.pumpWidget(ProviderScope(
      overrides: [
        // 从零点就可以问候，什么时候跑都有一句
        authProvider.overrideWith((_) => FakeAccountAuth(testUser.copyWith(morningGreetingTime: '00:00:00'))),
        testLanguageOverride,
      ],
      child: const MySecretaryApp(),
    ));
    await run();
    expect(find.text('智能问候'), findsOneWidget);
    expect(find.text('今天的卡片'), findsOneWidget);
    await tester.tap(find.text('日历').last);
    await run();
    await tester.tap(find.text('聊天').last);
    await run();
    expect(find.text('智能问候'), findsOneWidget);
    expect(find.text('今天的卡片'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 10));
  });
}
