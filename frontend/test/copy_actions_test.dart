import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:mysecretary/services/copy_hint.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:mysecretary/widgets/copy_actions.dart';
import 'support/clipboard_mock.dart';
import 'support/l10n_host.dart';

Future<void> _pump(
  WidgetTester tester, {
  String? text = '要复制的文字',
  bool enabled = true,
  ThemeData? theme,
  Locale locale = testZh,
}) async {
  await tester.pumpWidget(testMaterialApp(
    theme: theme ?? AppTheme.light,
    locale: locale,
    home: Scaffold(
      body: Center(
        child: CopyOnLongPress(
          text: text,
          enabled: enabled,
          child: const SizedBox(width: 200, height: 60, child: Text('气泡内容')),
        ),
      ),
    ),
  ));
}

Future<void> _longPress(WidgetTester tester) async {
  await tester.longPress(find.text('气泡内容'));
  await tester.pumpAndSettle();
}

// 让「已复制」提示的定时器走完，避免测试结束时还有未完成的计时器
Future<void> _flushToast(WidgetTester tester) => tester.pump(const Duration(seconds: 3));

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('长按后弹出只有「复制」的菜单；点它后剪贴板是传入的文字并弹出「已复制」', (tester) async {
    final clipboard = mockClipboard();
    await _pump(tester);
    await _longPress(tester);

    expect(find.text('复制'), findsOneWidget);
    expect(find.byType(PopupMenuItem<bool>), findsOneWidget);

    await tester.tap(find.text('复制'));
    await tester.pumpAndSettle();

    expect(clipboard.text, '要复制的文字');
    expect(find.text('已复制'), findsOneWidget);
    expect(find.text('复制'), findsNothing);
    await _flushToast(tester);
  });

  testWidgets('菜单出现在手指按下的位置附近', (tester) async {
    mockClipboard();
    await _pump(tester);
    final press = tester.getCenter(find.text('气泡内容'));
    await tester.longPressAt(press);
    await tester.pumpAndSettle();

    final menuTopLeft = tester.getTopLeft(find.byType(PopupMenuItem<bool>));
    expect((menuTopLeft - press).distance, lessThan(80));
  });

  testWidgets('文字为空时长按没有菜单', (tester) async {
    mockClipboard();
    await _pump(tester, text: '');
    await _longPress(tester);
    expect(find.text('复制'), findsNothing);
  });

  testWidgets('文字为 null 时长按没有菜单', (tester) async {
    mockClipboard();
    await _pump(tester, text: null);
    await _longPress(tester);
    expect(find.text('复制'), findsNothing);
  });

  testWidgets('不可复制（enabled 为 false）时长按没有菜单', (tester) async {
    mockClipboard();
    await _pump(tester, enabled: false);
    await _longPress(tester);
    expect(find.text('复制'), findsNothing);
  });

  testWidgets('点菜单以外的地方只收起菜单，不复制，也没有提示', (tester) async {
    final clipboard = mockClipboard();
    await _pump(tester);
    await _longPress(tester);
    expect(find.text('复制'), findsOneWidget);

    await tester.tapAt(const Offset(2, 2));
    await tester.pumpAndSettle();

    expect(find.text('复制'), findsNothing);
    expect(clipboard.text, isNull);
    expect(find.text('已复制'), findsNothing);
  });

  testWidgets('菜单开着时整页已经不在了：点「复制」什么也不做', (tester) async {
    final clipboard = mockClipboard();
    await tester.pumpWidget(testMaterialApp(theme: AppTheme.light, home: const Scaffold(body: Text('上一页'))));
    final navigator = tester.state<NavigatorState>(find.byType(Navigator));
    final page = MaterialPageRoute<void>(
      builder: (_) => const Scaffold(
        body: Center(child: CopyOnLongPress(text: '要复制的文字', child: SizedBox(width: 200, height: 60, child: Text('气泡内容')))),
      ),
    );
    unawaited(navigator.push(page));
    await tester.pumpAndSettle();
    await _longPress(tester);
    navigator.removeRoute(page);
    await tester.pumpAndSettle();
    expect(find.text('上一页'), findsOneWidget);

    await tester.tap(find.text('复制'));
    await tester.pumpAndSettle();
    expect(clipboard.text, isNull);
    expect(find.text('已复制'), findsNothing);
  });

  testWidgets('连续复制两次只留一条「已复制」提示', (tester) async {
    mockClipboard();
    await _pump(tester);
    for (var i = 0; i < 2; i++) {
      await _longPress(tester);
      await tester.tap(find.text('复制'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
    }
    expect(find.text('已复制'), findsOneWidget);
    await _flushToast(tester);
  });

  testWidgets('英文界面：菜单是 Copy，提示是 Copied', (tester) async {
    mockClipboard();
    await _pump(tester, locale: testEn);
    await _longPress(tester);
    expect(find.text('Copy'), findsOneWidget);
    await tester.tap(find.text('Copy'));
    await tester.pumpAndSettle();
    expect(find.text('Copied'), findsOneWidget);
    await _flushToast(tester);
  });

  for (final entry in {'浅色': (AppTheme.light, AppColors.light), '深色': (AppTheme.dark, AppColors.dark)}.entries) {
    testWidgets('${entry.key}主题：菜单无阴影，底色、边框、文字和图标取自令牌', (tester) async {
      mockClipboard();
      final (theme, colors) = entry.value;
      await _pump(tester, theme: theme);
      await _longPress(tester);

      final menu = tester.widget<Material>(
        find.ancestor(of: find.text('复制'), matching: find.byType(Material)).first,
      );
      expect(menu.elevation, 0);
      expect(menu.color, colors.card);
      final shape = menu.shape as RoundedRectangleBorder;
      expect(shape.side.color, colors.border);
      expect(shape.side.width, 1);
      expect(shape.borderRadius, AppRadius.md);

      final label = tester.widget<Text>(find.text('复制'));
      expect(label.style?.color, colors.textPrimary);
      final icon = tester.widget<Icon>(find.byIcon(Icons.content_copy_outlined));
      expect(icon.color, colors.textSecondary);
    });
  }

  testWidgets('copyTextWithToast：直接写剪贴板并弹提示（给备注按钮用）', (tester) async {
    final clipboard = mockClipboard();
    await tester.pumpWidget(testMaterialApp(
      theme: AppTheme.light,
      home: Scaffold(
        body: Builder(
          builder: (context) => TextButton(
            onPressed: () => copyTextWithToast(context, '整段备注', what: 'note'),
            child: const Text('点我'),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('点我'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(clipboard.text, '整段备注');
    expect(find.text('已复制'), findsOneWidget);
    await _flushToast(tester);
  });

  group('弹出复制菜单就记为已提示过（之后不再弹「长按可以复制」）', () {
    setUp(() => SharedPreferences.setMockInitialValues({}));

    testWidgets('长按弹出菜单：标记写入，不再该提示', (tester) async {
      mockClipboard();
      await _pump(tester);
      expect(await shouldShowCopyHint(), isTrue);

      await _longPress(tester);

      expect(find.text('复制'), findsOneWidget);
      expect(await shouldShowCopyHint(), isFalse);
    });

    testWidgets('菜单弹出后点菜单以外收起、没复制：标记也已写入', (tester) async {
      final clipboard = mockClipboard();
      await _pump(tester);
      await _longPress(tester);
      await tester.tapAt(const Offset(2, 2));
      await tester.pumpAndSettle();

      expect(clipboard.text, isNull);
      expect(await shouldShowCopyHint(), isFalse);
    });

    testWidgets('没有弹出菜单（文字为空或不可复制）：标记不写', (tester) async {
      mockClipboard();
      await _pump(tester, text: '');
      await _longPress(tester);
      await _pump(tester, enabled: false);
      await _longPress(tester);

      expect(find.text('复制'), findsNothing);
      expect(await shouldShowCopyHint(), isTrue);
    });
  });
}
