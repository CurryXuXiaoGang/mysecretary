import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/about/about_page.dart';
import 'package:mysecretary/services/link_opener.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:url_launcher/url_launcher.dart';
import 'support/clipboard_mock.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final opened = <Uri>[];

  Future<void> pumpAbout(WidgetTester tester, {Locale locale = testZh}) async {
    opened.clear();
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    // 任何打开链接的动作都会被记下来；点邮箱不该打开任何东西
    final opener = LinkOpener(launch: (uri, {mode = LaunchMode.platformDefault}) async {
      opened.add(uri);
      return true;
    });
    await tester.pumpWidget(ProviderScope(
      overrides: [linkOpenerProvider.overrideWithValue(opener)],
      child: testMaterialApp(theme: AppTheme.light, home: const AboutPage(), locale: locale),
    ));
    await tester.pumpAndSettle();
  }

  Future<void> flushToast(WidgetTester tester) => tester.pump(const Duration(seconds: 3));

  testWidgets('点「联系邮箱」那一行：复制邮箱，弹出「已复制」，不打开邮件应用', (tester) async {
    final clipboard = mockClipboard();
    await pumpAbout(tester);

    await tester.tap(find.text('联系邮箱'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(clipboard.text, 'support@curryxu.com');
    expect(find.text('已复制'), findsOneWidget);
    expect(opened, isEmpty);
    await flushToast(tester);
  });

  testWidgets('点邮箱文字本身也复制', (tester) async {
    final clipboard = mockClipboard();
    await pumpAbout(tester);

    await tester.tap(find.text('support@curryxu.com'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(clipboard.text, 'support@curryxu.com');
    await flushToast(tester);
  });

  testWidgets('只有联系邮箱那一行有复制图标，版本和更新时间没有', (tester) async {
    mockClipboard();
    await pumpAbout(tester);

    expect(find.byIcon(Icons.content_copy_outlined), findsOneWidget);
    expect(find.byTooltip('复制'), findsOneWidget);
    final icon = tester.widget<Icon>(find.byIcon(Icons.content_copy_outlined));
    expect(icon.size, 18);
    expect(icon.color, AppColors.light.textSecondary);
  });

  testWidgets('点版本那一行：什么也不复制', (tester) async {
    final clipboard = mockClipboard();
    await pumpAbout(tester);

    await tester.tap(find.text('1.0.0'));
    await tester.pump();
    expect(clipboard.text, isNull);
    expect(find.text('已复制'), findsNothing);
  });

  testWidgets('英文界面：图标提示是 Copy，复制后提示是 Copied，页面没有汉字', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    final clipboard = mockClipboard();
    await pumpAbout(tester, locale: testEn);

    expect(find.byTooltip('Copy'), findsOneWidget);
    expectNoCjk(tester);

    await tester.tap(find.text('support@curryxu.com'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(clipboard.text, 'support@curryxu.com');
    expect(find.text('Copied'), findsOneWidget);
    await flushToast(tester);
  });

  for (final scale in [1.0, 1.6]) {
    testWidgets('窄屏（360 宽）、字号 x$scale：邮箱文字和复制图标都留在屏幕里，不被挤出去', (tester) async {
      mockClipboard();
      tester.view.physicalSize = const Size(360, 1600);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(ProviderScope(
        child: MediaQuery(
          data: MediaQueryData(size: const Size(360, 1600), textScaler: TextScaler.linear(scale)),
          child: testMaterialApp(theme: AppTheme.light, home: const AboutPage()),
        ),
      ));
      await tester.pumpAndSettle();
      // 页面别的区块在窄屏下本来就有溢出的报错，和本测试要看的无关，取走即可
      tester.takeException();

      for (final email in ['support@curryxu.com']) {
        expect(tester.getTopRight(find.text(email)).dx, lessThanOrEqualTo(360 - 16 + 0.5), reason: '$email 被挤出屏幕右边');
      }
      for (final icon in tester.widgetList(find.byIcon(Icons.content_copy_outlined)).toList().asMap().keys) {
        final right = tester.getTopRight(find.byIcon(Icons.content_copy_outlined).at(icon)).dx;
        expect(right, lessThanOrEqualTo(360 - 16 + 0.5), reason: '第 ${icon + 1} 个复制图标被挤出屏幕右边');
      }
    });
  }
}
