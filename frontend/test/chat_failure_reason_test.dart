import 'dart:async';
import 'dart:io';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/chat/widgets/chat_message_list.dart';
import 'package:mysecretary/pages/chat/widgets/inline_chat.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/providers/plugins_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/auth_fakes.dart';
import 'support/builder_host.dart';
import 'support/fake_http.dart';
import 'support/l10n_host.dart';

const _network = '网络连接失败，请检查网络后重试';
DioException _offline() => DioException.connectionError(requestOptions: RequestOptions(path: '/chat/messages'), reason: 'offline');

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;
  late Stream<Map<String, dynamic>> Function() stream;
  late ChatNotifier chat;
  Future<void> Function()? afterReply;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    FlutterSecureStorage.setMockInitialValues({});
    AppLanguage.current = 'zh';
    http = FakeHttp()..body = [{'id': '1', 'role': 2, 'content': '早先的回复', 'createdAt': '2026-12-01T00:00:00Z'}];
    ApiService().init(httpClientAdapter: http);
    afterReply = null;
    chat = ChatNotifier(
      sendStream: (content, {inputType = 1, context, entry = 'chat'}) => stream(),
      onMessageDone: ({required ask}) async => afterReply?.call(),
    );
  });

  Stream<Map<String, dynamic>> gives(List<Map<String, dynamic>> chunks, [Object? error]) async* {
    yield* Stream.fromIterable(chunks);
    if (error != null) throw error;
  }
  (bool, String?) result() => (chat.state.isStreaming, chat.state.error);

  group('原因写给人看', () {
    test('Scenario 没网时发消息', () async {
      stream = () => gives([], _offline());
      await chat.sendMessage('明天三点开会');
      expect(result(), (false, _network));
      expect(chat.state.messages.last.content, '明天三点开会');
    });
    test('Scenario 凌晨排期时段：用服务端给的说明', () async {
      http
        ..statusOf = ((_) => 403)
        ..body = {'message': '正在为你计算今天的安排，5 点以后再来'};
      final real = ChatNotifier();
      await real.sendMessage('在吗');
      expect(real.state.error, '正在为你计算今天的安排，5 点以后再来');
    });
    test('服务端出错，没有说明：写统一的提示，不露英文报错', () async {
      http
        ..statusOf = ((_) => 502)
        ..body = '<html>Bad Gateway</html>';
      final real = ChatNotifier();
      await real.sendMessage('在吗');
      expect(real.state.error, '操作失败，请稍后重试');
    });
    test('回到一半，读到系统自己的英文错误：也是网络断了', () async {
      stream = () => gives([{'type': 'text', 'content': '好的'}], const HttpException('Connection closed while receiving data'));
      await chat.sendMessage('在吗');
      expect(result(), (false, _network));
      expect(chat.state.streamingContent, '');
    });
    test('Scenario 回到一半断了，没有说回完了：停下，写原因，还能再发', () async {
      stream = () => gives([{'type': 'text', 'content': '好的'}]);
      await chat.sendMessage('在吗');
      expect(result(), (false, _network));
      stream = () => gives([{'type': 'text', 'content': '在'}, {'type': 'done'}]);
      await chat.sendMessage('再发一句');
      expect(result(), (false, null));
      expect(chat.state.messages.where((m) => m.content == '再发一句'), hasLength(1));
    });
    test('服务端用流说出错了：用它的说明；没给说明的写统一的提示', () async {
      stream = () => gives([{'type': 'error', 'message': 'LLM 服务调用失败，请稍后重试'}]);
      await chat.sendMessage('在吗');
      expect(chat.state.error, 'LLM 服务调用失败，请稍后重试');
      stream = () => gives([{'type': 'error'}]);
      await chat.sendMessage('在吗');
      expect(chat.state.error, '操作失败，请稍后重试');
    });
    test('Scenario 凌晨排期时段，话已经发出去了：流里说的也用它的说明', () async {
      stream = () => gives([{'type': 'error', 'message': '正在为你计算今天的安排，5 点以后再来'}]);
      await chat.sendMessage('在吗');
      expect(result(), (false, '正在为你计算今天的安排，5 点以后再来'));
    });
    test('点数不足：只有横幅，不写原因', () async {
      stream = () => gives([{'type': 'error', 'code': 'insufficient_credits'}]);
      await chat.sendMessage('在吗');
      expect([chat.state.error, chat.state.errorCode], [null, 'insufficient_credits']);
    });
    test('回复好了，只是随后同步日历没成：不算没得到回答', () async {
      afterReply = () async => throw _offline();
      stream = () => gives([{'type': 'text', 'content': '好'}, {'type': 'done'}]);
      await chat.sendMessage('在吗');
      expect(result(), (false, null));
      expect(chat.state.completedReplies, 1);
    });
  });

  test('原因留到再发一句、重新打开聊天页；中间来了问候也还在', () async {
    stream = () => gives([], _offline());
    await chat.sendMessage('在吗');
    chat..addProactiveGreeting('早上好')..consumePendingSpeech();
    expect(chat.state.error, _network);
    await chat.loadHistory(refresh: true);
    expect(chat.state.error, isNull);
    await chat.sendMessage('在吗');
    final hold = StreamController<Map<String, dynamic>>();
    stream = () => hold.stream;
    unawaited(chat.sendMessage('再说一句'));
    expect(result(), (true, null));
  });
  test('记录没取到：写原因，原来的还在；取到了就收起来，翻更早的也一样', () async {
    await chat.loadHistory(refresh: true);
    http.statusOf = (_) => 503;
    await chat.loadHistory(refresh: true);
    expect([chat.state.loadError, chat.state.messages.length, chat.state.isLoading], ['操作失败，请稍后重试', 1, false]);
    http.statusOf = (_) => 200;
    await chat.loadHistory(refresh: true);
    expect(chat.state.loadError, isNull);
  });
  test('翻更早的没取到，另外记着：最新的又取到了也不影响它；再翻时取到了才收起来', () async {
    http.body = [for (var i = 1; i <= 20; i++) {'id': '$i', 'role': 2, 'content': '第 $i 条', 'createdAt': '2026-12-01T00:00:00Z'}];
    await chat.loadHistory(refresh: true);
    http.statusOf = (_) => 503;
    await chat.loadHistory();
    expect([chat.state.olderError, chat.state.loadError], ['操作失败，请稍后重试', null]);
    http.statusOf = (_) => 200;
    await chat.loadHistory(refresh: true);
    expect(chat.state.olderError, isNotNull);
    await chat.loadHistory();
    expect(chat.state.olderError, isNull);
  });

  test('翻更早的还没回来，列表整段换过了，它才失败：不写到新的列表上', () async {
    http.body = [for (var i = 1; i <= 20; i++) {'id': '$i', 'role': 2, 'content': '第 $i 条', 'createdAt': '2026-12-01T00:00:00Z'}];
    await chat.loadHistory(refresh: true);
    final slow = Completer<void>();
    http.beforeFetch = (o) async {
      if (!o.queryParameters.containsKey('before_id')) return;
      await slow.future;
      throw _offline();
    };
    final older = chat.loadHistory();
    await Future<void>.delayed(const Duration(milliseconds: 5));
    http.body = [for (var i = 41; i <= 60; i++) {'id': '$i', 'role': 2, 'content': '第 $i 条', 'createdAt': '2026-12-02T00:00:00Z'}];
    await chat.loadHistory(refresh: true);
    slow.complete();
    await older;
    expect([chat.state.messages.first.id, chat.state.olderError], ['41', null]);
  });

  group('点「重试」', () {
    setUp(() async {
      await chat.loadHistory(refresh: true);
      stream = () => gives([], _offline());
      await chat.sendMessage('明天三点开会');
      http.statusOf = (_) => 503;
      await chat.retryHistory(); // 记录也没取到
      expect([chat.state.error, chat.state.loadError], [_network, '操作失败，请稍后重试']);
      http.statusOf = (_) => 200;
    });

    test('取到了，那句话还是没有回答：它的原因留着', () async {
      await chat.retryHistory();
      expect([chat.state.error, chat.state.loadError], [_network, null]);
    });
    test('取到了回答：那句话的原因收起来', () async {
      final now = DateTime.now().toUtc().toIso8601String();
      http.body = [
        {'id': '2', 'role': 1, 'content': '明天三点开会', 'createdAt': now},
        {'id': '3', 'role': 2, 'content': '加好了', 'createdAt': now},
      ];
      await chat.retryHistory();
      expect([chat.state.error, chat.state.messages.last.content], [null, '加好了']);
    });
    test('没点「重试」、又说了一句：那句也没回成，记录的原因还写着', () async {
      await chat.sendMessage('再说一句');
      expect([chat.state.error, chat.state.loadError], [_network, '操作失败，请稍后重试']);
    });
  });

  group('画在哪里', () {
    Future<void> pump(WidgetTester tester, Widget body, {Locale locale = testZh}) async {
      await tester.pumpWidget(ProviderScope(
        overrides: [
          authProvider.overrideWith((_) => LoggedInAuth()),
          chatProvider.overrideWith((_) => chat),
          pluginsProvider.overrideWith((_) => FakePlugins()),
        ],
        child: testMaterialApp(theme: AppTheme.light, locale: locale, home: Scaffold(body: body)),
      ));
      await tester.pump();
    }
    final list = ScrollController();
    double top(WidgetTester tester, String text) => tester.getTopLeft(find.text(text)).dy;

    testWidgets('就在没得到回答的那句下面；后来又来了每日卡片，也还在那句下面', (tester) async {
      await tester.runAsync(() => chat.loadHistory(refresh: true));
      stream = () => gives([], _offline());
      await tester.runAsync(() => chat.sendMessage('明天三点开会'));
      chat.addPluginDailyCards([PluginCardRecord.fromJson(const {'pluginId': 'u-1', 'pluginName': '每日一句', 'card': {'blocks': [{'type': 'text', 'text': '今天的卡片'}]}})]);
      await pump(tester, ChatMessageList(controller: list));
      expect(top(tester, _network), inInclusiveRange(top(tester, '明天三点开会'), top(tester, '今天的卡片')));
      expect(tester.widget<Text>(find.text(_network)).style!.color, AppColors.light.danger);
      expect(find.text('重试'), findsNothing);
    });
    testWidgets('后来又取到在电脑上说的话：原因还在没发出去的那句下面，不跑到别的话下面', (tester) async {
      await tester.runAsync(() => chat.loadHistory(refresh: true));
      stream = () => gives([], _offline());
      await tester.runAsync(() => chat.sendMessage('明天三点开会'));
      http.body = [...http.body as List, {'id': '2', 'role': 1, 'content': '在电脑上说的', 'createdAt': DateTime.now().toUtc().toIso8601String()}];
      await tester.runAsync(chat.refresh);
      await pump(tester, ChatMessageList(controller: list));
      final rows = ['明天三点开会', _network, '在电脑上说的'];
      expect([...rows]..sort((a, b) => top(tester, a).compareTo(top(tester, b))), rows);
    });
    testWidgets('聊天记录没取到：写在最下面，点「重试」转圈、不能连点；取到了收起来', (tester) async {
      await tester.runAsync(() => chat.loadHistory(refresh: true));
      stream = () => gives([], _offline());
      await tester.runAsync(() => chat.sendMessage('明天三点开会'));
      http.statusOf = (_) => 503;
      await tester.runAsync(chat.retryHistory);
      await pump(tester, ChatMessageList(controller: list));
      const reason = '操作失败，请稍后重试';
      final rows = ['早先的回复', '明天三点开会', _network, reason];
      expect([...rows]..sort((a, b) => top(tester, a).compareTo(top(tester, b))), rows); // 从上到下

      final gate = (await tester.runAsync(() async => Completer<void>()))!; // 取记录用的是真的时间
      http
        ..statusOf = ((_) => 200)
        ..beforeFetch = (_) => gate.future;
      await tester.runAsync(() => tester.tap(find.text('重试')));
      await tester.pump();
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
      expect([find.text(reason).evaluate().length, find.text('重试').evaluate().length], [1, 0]);
      gate.complete();
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await tester.pump();
      expect(find.text(reason), findsNothing);
      expect(find.text(_network), findsOneWidget); // 那句话还是没有回答
      expect(find.byType(CircularProgressIndicator), findsNothing);
    });
    testWidgets('清空了测试数据、回复又没正常结束：那句已经清掉了，原因写在最下面', (tester) async {
      await tester.runAsync(() => chat.loadHistory(refresh: true));
      stream = () => gives([{'type': 'tool_result', 'tool': 'reset_test_account'}, {'type': 'error', 'message': '出错了'}]);
      await tester.runAsync(() => chat.sendMessage('清理数据'));
      await pump(tester, ChatMessageList(controller: list));
      expect(top(tester, '出错了'), greaterThan(top(tester, '早先的回复')));
    });
    testWidgets('翻更早的没取到：写在最上面，「重试」取的还是更早那一页', (tester) async {
      await tester.runAsync(() => chat.loadHistory(refresh: true));
      http.statusOf = (_) => 503;
      await tester.runAsync(chat.loadHistory);
      await pump(tester, ChatMessageList(controller: list));
      expect(top(tester, '操作失败，请稍后重试'), lessThan(top(tester, '早先的回复')));
      http
        ..statusOf = ((_) => 200)
        ..body = <Object>[]
        ..requests.clear();
      await tester.runAsync(() async {
        await tester.tap(find.text('重试'));
        await Future<void>.delayed(const Duration(milliseconds: 20));
      });
      await tester.pump();
      expect([for (final r in http.requests) r.queryParameters['before_id']], ['1']);
      expect(find.text('操作失败，请稍后重试'), findsNothing);
    });
    testWidgets('正在回复时，先不画记录没取到的原因', (tester) async {
      http.statusOf = (_) => 503;
      await tester.runAsync(() => chat.loadHistory(refresh: true));
      final hold = StreamController<Map<String, dynamic>>();
      stream = () => hold.stream;
      unawaited(chat.sendMessage('在吗'));
      await pump(tester, ChatMessageList(controller: list));
      expect(find.text('操作失败，请稍后重试'), findsNothing);
    });
    testWidgets('Scenario 在日历页的聊天框里没发出去：展开的对话里也写着', (tester) async {
      stream = () => gives([], _offline());
      await pump(tester, Column(mainAxisAlignment: MainAxisAlignment.end, children: [
        InlineChat(hintText: '跟秘书说说这一天…', contextBuilder: () => null, maxPanelHeight: 300, availableHeight: 600, entry: 'calendar_inline'),
      ]));
      await tester.enterText(find.byKey(const Key('chat-input')), '明天三点开会');
      await tester.tap(find.byKey(const Key('chat-send')));
      await tester.pumpAndSettle();
      expect(top(tester, _network), greaterThan(top(tester, '明天三点开会')));
    });
    testWidgets('英文界面', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      stream = () => gives([], _offline());
      await tester.runAsync(() => chat.sendMessage('hi'));
      await pump(tester, ChatMessageList(controller: list), locale: testEn);
      expect(find.text(enL10n.errorNetwork), findsOneWidget);
    });
  });
}
