import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/settings/habit_dialog.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

void main() {
  late List<String> calls;

  Future<void> open(WidgetTester tester, {
    required Future<String> Function() load,
    required Future<void> Function() clear,
    Locale locale = testZh,
  }) async {
    calls = [];
    await tester.pumpWidget(testMaterialApp(
      locale: locale,
      home: Scaffold(
        body: Builder(
          builder: (context) => TextButton(
            onPressed: () => showHabitDialog(context, load: () { calls.add('load'); return load(); }, clear: () { calls.add('clear'); return clear(); }),
            child: const Text('打开'),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('打开'));
    await tester.pump();
  }

  testWidgets('加载期间显示转圈', (tester) async {
    final completer = Completer<String>();
    await open(tester, load: () => completer.future, clear: () async {});

    expect(find.byKey(const Key('habit-loading')), findsOneWidget);

    completer.complete('喜欢早上开会');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('habit-loading')), findsNothing);
  });

  testWidgets('有内容时显示全文，并提供清除按钮', (tester) async {
    await open(tester, load: () async => '喜欢早上开会\n不吃辣', clear: () async {});
    await tester.pumpAndSettle();

    expect(find.textContaining('喜欢早上开会'), findsOneWidget);
    expect(find.textContaining('不吃辣'), findsOneWidget);
    expect(find.text('清除'), findsOneWidget);
  });

  testWidgets('没有内容时说明助手还没记住任何习惯，不显示清除按钮', (tester) async {
    await open(tester, load: () async => '', clear: () async {});
    await tester.pumpAndSettle();

    expect(find.textContaining('还没有记住'), findsOneWidget);
    expect(find.text('清除'), findsNothing);
  });

  testWidgets('点清除：调用清除、关闭对话框并提示已清除', (tester) async {
    await open(tester, load: () async => '喜欢早上开会', clear: () async {});
    await tester.pumpAndSettle();

    await tester.tap(find.text('清除'));
    await tester.pumpAndSettle();

    expect(calls, ['load', 'clear']);
    expect(find.byType(AlertDialog), findsNothing);
    expect(find.text('已清除助手记住的习惯'), findsOneWidget);
  });

  testWidgets('清除失败：提示失败，对话框仍显示原来的内容，可以重试', (tester) async {
    var shouldFail = true;
    await open(tester, load: () async => '喜欢早上开会', clear: () async {
      if (shouldFail) throw Exception('network');
    });
    await tester.pumpAndSettle();

    await tester.tap(find.text('清除'));
    await tester.pumpAndSettle();

    expect(find.text('清除失败，请稍后重试'), findsOneWidget);
    expect(find.textContaining('喜欢早上开会'), findsOneWidget);
    expect(find.byType(AlertDialog), findsOneWidget);

    shouldFail = false;
    await tester.tap(find.text('清除'));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('加载失败：提示失败并可以重试', (tester) async {
    var shouldFail = true;
    await open(tester, load: () async {
      if (shouldFail) throw Exception('network');
      return '喜欢早上开会';
    }, clear: () async {});
    await tester.pumpAndSettle();

    expect(find.text('加载失败，请稍后重试'), findsOneWidget);

    shouldFail = false;
    await tester.tap(find.text('重试'));
    await tester.pumpAndSettle();
    expect(find.textContaining('喜欢早上开会'), findsOneWidget);
  });

  testWidgets('点关闭只关闭对话框，不清除', (tester) async {
    await open(tester, load: () async => '喜欢早上开会', clear: () async {});
    await tester.pumpAndSettle();

    await tester.tap(find.text('关闭'));
    await tester.pumpAndSettle();

    expect(find.byType(AlertDialog), findsNothing);
    expect(calls, ['load']);
  });

  testWidgets('英文界面下习惯对话框没有汉字', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await open(tester, load: () async => 'Morning meetings preferred', clear: () async {}, locale: testEn);
    await tester.pumpAndSettle();
    expectNoCjk(tester, allow: {'Morning meetings preferred', '打开'});
    expect(find.text('Close'), findsOneWidget);
  });
}
