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

  testWidgets('确认框说明数据会被立即清除、不可逆，订单记录会匿名保留，不再提「30天」', (tester) async {
    await openDialog(tester);

    expect(find.text(deleteAccountWarning(zhL10n)), findsOneWidget);
    expect(deleteAccountWarning(zhL10n), contains('此操作不可逆'));
    expect(deleteAccountWarning(zhL10n), contains('清除'));
    expect(deleteAccountWarning(zhL10n), contains('匿名保留'));
    expect(deleteAccountWarning(zhL10n), isNot(contains('30')));
  });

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
