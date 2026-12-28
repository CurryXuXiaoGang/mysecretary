import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/widgets/chat_message_list.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/chat_fakes.dart';
import 'support/l10n_host.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() => SharedPreferences.setMockInitialValues({}));

  Future<FakeChatNotifier> pumpList(WidgetTester tester, ChatState initial,
      {ScrollController? controller, String? question}) async {
    final notifier = FakeChatNotifier(initial);
    await tester.pumpWidget(ProviderScope(
      overrides: [chatProvider.overrideWith((ref) => notifier)],
      child: testMaterialApp(
        theme: AppTheme.light,
        home: Scaffold(body: ChatMessageList(controller: controller ?? ScrollController(), question: question)),
      ),
    ));
    await tester.pumpAndSettle();
    return notifier;
  }

  testWidgets('最新的消息在最下面', (tester) async {
    await pumpList(tester, ChatState(messages: [chatMessage('1', '较早的回复'), chatMessage('2', '最新的回复')]));

    expect(tester.getTopLeft(find.text('最新的回复')).dy, greaterThan(tester.getTopLeft(find.text('较早的回复')).dy));
  });

  testWidgets('正在回复：流式气泡出现在最下面，带光标', (tester) async {
    await pumpList(tester, ChatState(messages: [chatMessage('1', '已经说完的')], isStreaming: true, streamingContent: '正在说'));

    expect(find.text('正在说▌'), findsOneWidget);
    expect(tester.getTopLeft(find.text('正在说▌')).dy, greaterThan(tester.getTopLeft(find.text('已经说完的')).dy));
  });

  testWidgets('插件在问的那句在最下面', (tester) async {
    await pumpList(tester, ChatState(messages: [chatMessage('1', '改好了')]), question: '今天体重多少？');
    expect(tester.getTopLeft(find.text('今天体重多少？')).dy, greaterThan(tester.getTopLeft(find.text('改好了')).dy));
  });

  testWidgets('上一条还没回复完：插件在问的那句还是在最下面', (tester) async {
    await pumpList(tester, ChatState(messages: [chatMessage('1', '改好了')], isStreaming: true, streamingContent: '正在说'),
        question: '今天体重多少？');
    expect(tester.getTopLeft(find.text('今天体重多少？')).dy, greaterThan(tester.getTopLeft(find.text('正在说▌')).dy));
    expect(tester.getTopLeft(find.text('正在说▌')).dy, greaterThan(tester.getTopLeft(find.text('改好了')).dy));
  });

  testWidgets('以「·」开头的行渲染成任务卡片（和聊天页一样）', (tester) async {
    await pumpList(tester, ChatState(messages: [chatMessage('1', '记好了：\n· 开会 · 15:00-16:00')]));

    expect(find.text('开会'), findsOneWidget);
    expect(find.text('15:00-16:00'), findsOneWidget);
  });

  testWidgets('向上滑到头：还有更早的消息就加载一次，没有了就不加载', (tester) async {
    final many = [for (var i = 0; i < 30; i++) chatMessage('$i', '消息 $i 号')];
    final notifier = await pumpList(tester, ChatState(messages: many, hasMore: true));

    await tester.fling(find.byType(ListView), const Offset(0, 3000), 3000);
    await tester.pumpAndSettle();
    expect(notifier.loadHistoryCalls, 1);

    notifier.emit(ChatState(messages: many, hasMore: false));
    await tester.pump();
    await tester.fling(find.byType(ListView), const Offset(0, 3000), 3000);
    await tester.pumpAndSettle();
    expect(notifier.loadHistoryCalls, 1);
  });

  testWidgets('来了新消息：自动滚到最底下', (tester) async {
    final many = [for (var i = 0; i < 30; i++) chatMessage('$i', '消息 $i 号')];
    final controller = ScrollController();
    final notifier = await pumpList(tester, ChatState(messages: many), controller: controller);
    await tester.fling(find.byType(ListView), const Offset(0, 1500), 3000);
    await tester.pumpAndSettle();
    expect(controller.offset, greaterThan(0));

    notifier.emit(ChatState(messages: [...many, chatMessage('99', '新来的')]));
    await tester.pumpAndSettle();

    expect(controller.offset, 0);
  });
}
