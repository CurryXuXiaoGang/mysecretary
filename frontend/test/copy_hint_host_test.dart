import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/widgets/copy_hint_host.dart';
import 'package:mysecretary/providers/chat_provider.dart';
import 'package:mysecretary/services/copy_hint.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/chat_fakes.dart';
import 'support/l10n_host.dart';

const _hintZh = '长按消息或卡片可以复制';
const _hintEn = 'Long-press a message or card to copy';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() => SharedPreferences.setMockInitialValues({}));

  Future<FakeChatNotifier> pumpHost(WidgetTester tester, {Locale locale = testZh, bool visible = true}) async {
    final notifier = FakeChatNotifier();
    await tester.pumpWidget(ProviderScope(
      overrides: [chatProvider.overrideWith((ref) => notifier)],
      child: testMaterialApp(
        theme: AppTheme.light,
        locale: locale,
        home: Scaffold(
          body: TickerMode(
            enabled: visible,
            child: const CopyHintHost(child: Center(child: Text('聊天页'))),
          ),
        ),
      ),
    ));
    return notifier;
  }

  // 回复结束 → 让宿主读完标记、把提示条弹出来
  Future<void> settle(WidgetTester tester) async {
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
  }

  testWidgets('第一次正常答完：弹出提示，约 3 秒后消失', (tester) async {
    final chat = await pumpHost(tester);
    expect(find.text(_hintZh), findsNothing);

    chat.emit(const ChatState(completedReplies: 1));
    await settle(tester);
    expect(find.text(_hintZh), findsOneWidget);

    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();
    expect(find.text(_hintZh), findsNothing);
  });

  testWidgets('提示过之后：再答完一次不再弹', (tester) async {
    final chat = await pumpHost(tester);
    chat.emit(const ChatState(completedReplies: 1));
    await settle(tester);
    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();

    chat.emit(const ChatState(completedReplies: 2));
    await settle(tester);
    expect(find.text(_hintZh), findsNothing);
  });

  testWidgets('退出再打开（重新建一个聊天页）：仍不再弹', (tester) async {
    var chat = await pumpHost(tester);
    chat.emit(const ChatState(completedReplies: 1));
    await settle(tester);
    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();

    await tester.pumpWidget(const SizedBox());
    chat = await pumpHost(tester);
    chat.emit(const ChatState(completedReplies: 1));
    await settle(tester);
    expect(find.text(_hintZh), findsNothing);
  });

  testWidgets('已经用过长按复制（标记已写）：不弹', (tester) async {
    SharedPreferences.setMockInitialValues({copyHintDoneKey: true});
    final chat = await pumpHost(tester);
    chat.emit(const ChatState(completedReplies: 1));
    await settle(tester);
    expect(find.text(_hintZh), findsNothing);
  });

  testWidgets('回复出错结束：不弹，也没用掉机会；下一次正常答完仍弹', (tester) async {
    final chat = await pumpHost(tester);

    chat.emit(const ChatState(completedReplies: 1, error: '调用失败'));
    await settle(tester);
    expect(find.text(_hintZh), findsNothing);
    expect(await shouldShowCopyHint(), isTrue);

    chat.emit(const ChatState(completedReplies: 2));
    await settle(tester);
    expect(find.text(_hintZh), findsOneWidget);
    await tester.pump(const Duration(seconds: 4));
  });

  testWidgets('点数不足没答成的、登录失效聊天整个重来的：不弹，也没用掉机会', (tester) async {
    final chat = await pumpHost(tester);
    chat.emit(const ChatState(completedReplies: 1, errorCode: 'insufficient_credits'));
    await settle(tester);
    chat.emit(const ChatState());
    await settle(tester);
    expect(find.text(_hintZh), findsNothing);
    expect(await shouldShowCopyHint(), isTrue);
  });

  testWidgets('聊天页被别的页面盖住（不可见）：答完不弹，也没用掉机会', (tester) async {
    final chat = await pumpHost(tester, visible: false);
    chat.emit(const ChatState(completedReplies: 1));
    await settle(tester);

    expect(find.text(_hintZh), findsNothing);
    expect(await shouldShowCopyHint(), isTrue);
  });

  testWidgets('英文界面：提示是 Long-press a message or card to copy', (tester) async {
    final chat = await pumpHost(tester, locale: testEn);
    chat.emit(const ChatState(completedReplies: 1));
    await settle(tester);

    expect(find.text(_hintEn), findsOneWidget);
    expect(find.text(_hintZh), findsNothing);
    await tester.pump(const Duration(seconds: 4));
  });
}
