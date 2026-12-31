import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/about/about_page.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

void main() {
  testWidgets('关于页中文', (tester) async {
    await tester.pumpWidget(ProviderScope(child: testMaterialApp(theme: AppTheme.light, home: const AboutPage())));
    expect(find.text('关于我们'), findsOneWidget);
  });

  testWidgets('关于页英文没有汉字，名称是 mysecretary', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await tester.pumpWidget(ProviderScope(
      child: testMaterialApp(theme: AppTheme.light, home: const AboutPage(), locale: testEn),
    ));
    expectNoCjk(tester);
    expect(find.textContaining('mysecretary'), findsWidgets);
  });

  for (final locale in [testZh, testEn]) {
    testWidgets('语音一格写明上滑发送；窄屏 2 倍字号不溢出（${locale.languageCode}）', (tester) async {
      AppLanguage.current = locale.languageCode;
      addTearDown(() => AppLanguage.current = 'zh');
      tester.view.physicalSize = const Size(320, 2400);
      tester.view.devicePixelRatio = 1.0;
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await tester.pumpWidget(ProviderScope(
        child: testMaterialApp(theme: AppTheme.light, home: const AboutPage(), locale: locale),
      ));
      expect(tester.takeException(), isNull);
      expect(find.text(locale == testZh ? '按住说话，上滑发送' : 'Hold to talk, swipe up to send'), findsOneWidget);
    });
  }
}
