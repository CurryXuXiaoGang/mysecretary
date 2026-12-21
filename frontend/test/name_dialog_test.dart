import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/settings/name_dialog.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

void main() {
  late List<String> saved;

  Future<void> open(
    WidgetTester tester, {
    String initial = '小明',
    Future<void> Function(String)? onSave,
    Locale locale = testZh,
  }) async {
    saved = [];
    await tester.pumpWidget(testMaterialApp(
      locale: locale,
      home: Scaffold(
        body: Builder(
          builder: (context) => TextButton(
            onPressed: () => showNameDialog(
              context,
              title: 'T',
              initial: initial,
              onSave: (name) {
                saved.add(name);
                return onSave?.call(name) ?? Future.value();
              },
            ),
            child: const Text('open'),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
  }

  Future<void> typeAndSave(WidgetTester tester, String text) async {
    await tester.enterText(find.byKey(const Key('name-field')), text);
    await tester.tap(find.byKey(const Key('name-save')));
    await tester.pumpAndSettle();
  }

  testWidgets('预填当前名字', (tester) async {
    await open(tester, initial: '小明');
    expect(tester.widget<TextField>(find.byKey(const Key('name-field'))).controller!.text, '小明');
  });

  testWidgets('留空或只有空格：不调用保存，提示「请输入名字」，对话框保持打开', (tester) async {
    await open(tester);
    await typeAndSave(tester, '   ');
    expect(saved, isEmpty);
    expect(find.text('请输入名字'), findsOneWidget);
    expect(find.byType(AlertDialog), findsOneWidget);
  });

  testWidgets('超过 20 个字符：不调用保存，提示最多 20 个字符', (tester) async {
    await open(tester);
    await typeAndSave(tester, 'x' * 21);
    expect(saved, isEmpty);
    expect(find.text('名字最多 20 个字符'), findsOneWidget);
  });

  testWidgets('保存成功：交给调用方的是去掉首尾空白后的名字，对话框关闭', (tester) async {
    await open(tester);
    await typeAndSave(tester, '  小红 ');
    expect(saved, ['小红']);
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('保存失败：提示失败并保持打开，可以重试', (tester) async {
    var fail = true;
    await open(tester, onSave: (_) async {
      if (fail) throw Exception('network');
    });
    await typeAndSave(tester, '小红');
    expect(find.text('保存失败，请稍后重试'), findsOneWidget);
    expect(find.byType(AlertDialog), findsOneWidget);

    fail = false;
    await tester.tap(find.byKey(const Key('name-save')));
    await tester.pumpAndSettle();
    expect(saved, ['小红', '小红']);
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('英文界面：提示和按钮都是英文', (tester) async {
    await open(tester, locale: testEn);
    await typeAndSave(tester, '');
    expect(find.text('Enter a name'), findsOneWidget);
    expect(find.text('Save'), findsOneWidget);
    expectNoCjk(tester, allow: {'小明'});
  });
}
