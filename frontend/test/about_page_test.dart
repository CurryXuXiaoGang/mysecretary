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
}
