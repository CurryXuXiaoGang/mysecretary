import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:mysecretary/l10n/app_localizations.dart' show AppLocalizations, lookupAppLocalizations;
import 'package:mysecretary/providers/language_provider.dart';

const testZh = Locale('zh');
const testEn = Locale('en');

Widget testMaterialApp({required Widget home, ThemeData? theme, Locale locale = testZh}) => MaterialApp(
      theme: theme,
      locale: locale,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      home: home,
    );

Widget testMaterialAppRouter({
  required RouterConfig<Object> routerConfig,
  ThemeData? theme,
  Locale locale = testZh,
  Widget Function(BuildContext, Widget?)? builder,
}) =>
    MaterialApp.router(
      theme: theme,
      locale: locale,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      routerConfig: routerConfig,
      builder: builder,
    );

// 语言跟着 languageProvider 变，用来测试"切换语言后界面立即变化"
Widget testReactiveApp({required RouterConfig<Object> routerConfig, ThemeData? theme}) => Consumer(
      builder: (context, ref, _) => MaterialApp.router(
        theme: theme,
        locale: ref.watch(languageProvider).locale,
        supportedLocales: AppLocalizations.supportedLocales,
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        routerConfig: routerConfig,
      ),
    );

// 用真实的 MySecretaryApp 的测试用它把语言固定成中文（测试环境的系统语言是 en-US）
final testLanguageOverride = languageProvider.overrideWith((ref) => LanguageNotifier(system: 'zh'));

final zhL10n = lookupAppLocalizations(testZh);
final enL10n = lookupAppLocalizations(testEn);
