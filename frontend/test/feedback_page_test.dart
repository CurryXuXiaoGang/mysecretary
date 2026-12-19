import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/feedback/feedback_page.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/english_render.dart';
import 'support/l10n_host.dart';

// 记下每次提交，behavior 决定这次提交怎么结束
class _Submits {
  final calls = <(String, String)>[];
  Future<void> Function()? behavior;

  Future<void> call(String content, String category) {
    calls.add((content, category));
    return behavior?.call() ?? Future.value();
  }
}

void main() {
  late _Submits submits;
  setUp(() => submits = _Submits());

  void screen(WidgetTester tester, Size size) {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
  }

  // 从一个首页推进反馈页：成功后页面会弹出回到首页
  Widget fromHome({Locale locale = testZh}) => testMaterialApp(
        theme: AppTheme.light,
        locale: locale,
        home: Builder(
          builder: (ctx) => Scaffold(
            body: TextButton(
              onPressed: () => Navigator.of(ctx).push(MaterialPageRoute<void>(builder: (_) => FeedbackPage(submit: submits.call))),
              child: const Text('打开反馈'),
            ),
          ),
        ),
      );

  Future<void> open(WidgetTester tester, {Locale locale = testZh}) async {
    await tester.pumpWidget(fromHome(locale: locale));
    await tester.tap(find.text('打开反馈'));
    await tester.pumpAndSettle();
  }

  final submitButton = find.byType(FilledButton);
  bool buttonEnabled(WidgetTester tester) => tester.widget<FilledButton>(submitButton).onPressed != null;
  String fieldText(WidgetTester tester) => tester.widget<TextField>(find.byType(TextField)).controller!.text;

  testWidgets('打开页面：公开提示和提交按钮同时在屏幕上，分类默认「问题」，没有内容时按钮不可用', (tester) async {
    screen(tester, const Size(800, 1600));
    await open(tester);

    final onScreen = Offset.zero & const Size(800, 1600);
    expect(find.text('内容会匿名公开在 GitHub，请勿填写个人信息'), findsOneWidget);
    expect(feedbackPublicNotice(zhL10n), '内容会匿名公开在 GitHub，请勿填写个人信息');
    expect(onScreen.contains(tester.getCenter(find.text(feedbackPublicNotice(zhL10n)))), isTrue);
    expect(onScreen.contains(tester.getCenter(submitButton)), isTrue);
    expect(tester.widget<ChoiceChip>(find.widgetWithText(ChoiceChip, '问题')).selected, isTrue);
    expect(buttonEnabled(tester), isFalse);
  });

  testWidgets('只有空白时按钮不可用，有内容后可用', (tester) async {
    screen(tester, const Size(800, 1600));
    await open(tester);

    await tester.enterText(find.byType(TextField), '   \n  ');
    await tester.pump();
    expect(buttonEnabled(tester), isFalse);

    await tester.enterText(find.byType(TextField), '日历页点今天没反应');
    await tester.pump();
    expect(buttonEnabled(tester), isTrue);
  });

  testWidgets('小屏幕上输入很多行之后，公开提示仍和提交按钮同时可见', (tester) async {
    screen(tester, const Size(400, 700));
    await open(tester);

    await tester.enterText(find.byType(TextField), List.generate(60, (i) => '第 $i 行').join('\n'));
    await tester.pump();

    final onScreen = Offset.zero & const Size(400, 700);
    expect(onScreen.contains(tester.getCenter(find.text(feedbackPublicNotice(zhL10n)))), isTrue);
    expect(onScreen.contains(tester.getCenter(submitButton)), isTrue);
  });

  testWidgets('输入超过 2000 个 UTF-16 码元时被截断，不会把一个表情从中间切开', (tester) async {
    screen(tester, const Size(800, 1600));
    await open(tester);

    await tester.enterText(find.byType(TextField), 'a' * 2500);
    expect(fieldText(tester).length, feedbackMaxLength);

    await tester.enterText(find.byType(TextField), '${'a' * 1999}😀');
    expect(fieldText(tester).length, 1999);
  });

  testWidgets('提交：带上去掉首尾空白的内容和所选分类，成功后回到上一页并提示', (tester) async {
    screen(tester, const Size(800, 1600));
    await open(tester);

    await tester.enterText(find.byType(TextField), '  按钮点不动  ');
    await tester.tap(find.widgetWithText(ChoiceChip, '建议'));
    await tester.pump();
    await tester.tap(submitButton);
    await tester.pumpAndSettle();

    expect(submits.calls, [('按钮点不动', 'idea')]);
    expect(find.byType(FeedbackPage), findsNothing);
    expect(find.text('已收到，感谢反馈'), findsOneWidget);
  });

  testWidgets('提交进行中按钮不可用，也发不出第二个请求', (tester) async {
    screen(tester, const Size(800, 1600));
    final gate = Completer<void>();
    submits.behavior = () => gate.future;
    await open(tester);

    await tester.enterText(find.byType(TextField), '提交中');
    await tester.pump();
    await tester.tap(submitButton);
    await tester.pump();

    expect(buttonEnabled(tester), isFalse);
    await tester.tap(submitButton, warnIfMissed: false);
    await tester.pump();
    expect(submits.calls, hasLength(1));

    gate.complete();
    await tester.pumpAndSettle();
    expect(find.byType(FeedbackPage), findsNothing);
  });

  testWidgets('提交失败：留在页面，内容和分类不变，提示失败，之后可以再次提交', (tester) async {
    screen(tester, const Size(800, 1600));
    submits.behavior = () => Future<void>.error(Exception('boom'));
    await open(tester);

    await tester.enterText(find.byType(TextField), '网络不好的时候写的反馈');
    await tester.tap(find.widgetWithText(ChoiceChip, '其他'));
    await tester.pump();
    await tester.tap(submitButton);
    await tester.pumpAndSettle();

    expect(find.byType(FeedbackPage), findsOneWidget);
    expect(find.text('提交失败，请稍后重试'), findsOneWidget);
    expect(fieldText(tester), '网络不好的时候写的反馈');
    expect(tester.widget<ChoiceChip>(find.widgetWithText(ChoiceChip, '其他')).selected, isTrue);
    expect(buttonEnabled(tester), isTrue);

    submits.behavior = null;
    await tester.tap(submitButton);
    await tester.pumpAndSettle();
    expect(submits.calls, [('网络不好的时候写的反馈', 'other'), ('网络不好的时候写的反馈', 'other')]);
    expect(find.byType(FeedbackPage), findsNothing);
  });

  testWidgets('被限流：直接显示服务端给的中文提示，内容保留', (tester) async {
    screen(tester, const Size(800, 1600));
    submits.behavior = () => Future<void>.error(apiError(429, {'statusCode': 429, 'message': '今天提交次数已达上限，请明天再试'}));
    await open(tester);

    await tester.enterText(find.byType(TextField), '第 6 条');
    await tester.pump();
    await tester.tap(submitButton);
    await tester.pumpAndSettle();

    expect(find.text('今天提交次数已达上限，请明天再试'), findsOneWidget);
    expect(fieldText(tester), '第 6 条');
  });

  testWidgets('英文界面下反馈页没有汉字', (tester) async {
    screen(tester, const Size(800, 1600));
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await open(tester, locale: testEn);
    expectNoCjk(tester, allow: {'打开反馈'});
    expect(find.text('Feedback'), findsOneWidget);
  });
}
