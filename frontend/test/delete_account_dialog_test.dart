import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/settings/delete_account_dialog.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

void main() {
  bool? result;

  Future<void> openDialog(WidgetTester tester, {Locale locale = testZh}) async {
    result = null;
    await tester.pumpWidget(testMaterialApp(
      locale: locale,
      home: Builder(
        builder: (context) => Scaffold(
          body: TextButton(
            onPressed: () async => result = await confirmDeleteAccount(context),
            child: const Text('注销账户入口'),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('注销账户入口'));
    await tester.pumpAndSettle();
  }

  // 主人定稿的文字，逐字核对
  const zhText = '注销后账户立即停用，聊天记录、任务和日历数据将被清除，您在博客的点赞、收藏和评论也会删除。'
      '您是博客作者的话，文章和图片也会全部删除；想保留文章，请先在博客退出写作。'
      '您上架到插件市场的插件也会停用，已经装了的人不能再使用。此操作不可逆。充值订单和点数流水会匿名保留。确认注销吗？';
  const enText = 'Your account will be deactivated immediately. Chat history, tasks, and calendar data will be deleted, '
      'along with your likes, saved posts, and comments on the blog. If you are a blog author, all your posts and images '
      'will be deleted too; to keep your posts, stop being an author on the blog first. '
      'Plugins you listed in the plugin market will stop working too, and people who installed them can no longer use them. '
      'This cannot be undone. '
      'Orders and credit history will be kept anonymously. Delete your account?';

  testWidgets('确认框说明清除什么（含博客内容）、不可逆、订单匿名保留', (tester) async {
    await openDialog(tester);

    expect(find.text(zhText), findsOneWidget);
    expect(deleteAccountWarning(enL10n), enText);
  });

  for (final locale in [testZh, testEn]) {
    testWidgets('小屏加两倍字号：提示能滚到底，按钮点得到（${locale.languageCode}）', (tester) async {
      tester.view.physicalSize = const Size(320, 568);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await openDialog(tester, locale: locale);

      expect(tester.takeException(), isNull);
      final l = locale == testZh ? zhL10n : enL10n;
      expect(find.ancestor(of: find.text(deleteAccountWarning(l)), matching: find.byType(SingleChildScrollView)),
          findsOneWidget);
      await tester.tap(find.text(l.commonCancel));
      await tester.pumpAndSettle();
      expect(result, isFalse);
    });
  }

  testWidgets('点「确认注销」返回 true', (tester) async {
    await openDialog(tester);
    await tester.tap(find.text('确认注销'));
    await tester.pumpAndSettle();
    expect(result, isTrue);
  });

  testWidgets('点「取消」返回 false', (tester) async {
    await openDialog(tester);
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(result, isFalse);
  });

  testWidgets('英文界面下注销确认框没有汉字', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await openDialog(tester, locale: testEn);
    expectNoCjk(tester, allow: {'注销账户入口'});
    expect(find.text('Delete account'), findsWidgets);
  });
}
