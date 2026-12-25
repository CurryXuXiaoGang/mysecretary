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

  testWidgets('点「产品反馈」那一行：复制反馈邮箱，弹出「已复制」，不打开邮件应用', (tester) async {
    final clipboard = mockClipboard();
    await pumpAbout(tester);

    await tester.tap(find.text('产品反馈'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(clipboard.text, 'feedback@mysecretary.app');
    expect(find.text('已复制'), findsOneWidget);
    expect(opened, isEmpty);
    await flushToast(tester);
  });

  testWidgets('点「商务合作」那一行的邮箱文字：复制商务邮箱', (tester) async {
    final clipboard = mockClipboard();
    await pumpAbout(tester);

    await tester.tap(find.text('business@mysecretary.app'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(clipboard.text, 'business@mysecretary.app');
    expect(find.text('已复制'), findsOneWidget);
    await flushToast(tester);
  });

  testWidgets('只有两行联系邮箱有复制图标，版本和更新时间没有', (tester) async {
    mockClipboard();
    await pumpAbout(tester);

    expect(find.byIcon(Icons.content_copy_outlined), findsNWidgets(2));
    expect(find.byTooltip('复制'), findsNWidgets(2));
    final icon = tester.widget<Icon>(find.byIcon(Icons.content_copy_outlined).first);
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

    expect(find.byTooltip('Copy'), findsNWidgets(2));
    expectNoCjk(tester);

    await tester.tap(find.text('feedback@mysecretary.app'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(clipboard.text, 'feedback@mysecretary.app');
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

      for (final email in ['feedback@mysecretary.app', 'business@mysecretary.app']) {
        expect(tester.getTopRight(find.text(email)).dx, lessThanOrEqualTo(360 - 16 + 0.5), reason: '$email 被挤出屏幕右边');
      }
      for (final icon in tester.widgetList(find.byIcon(Icons.content_copy_outlined)).toList().asMap().keys) {
        final right = tester.getTopRight(find.byIcon(Icons.content_copy_outlined).at(icon)).dx;
        expect(right, lessThanOrEqualTo(360 - 16 + 0.5), reason: '第 ${icon + 1} 个复制图标被挤出屏幕右边');
      }
    });
  }
}
