import 'dart:ui' as ui;
import 'app_localizations.dart';

// 拦截器、provider 这类拿不到 BuildContext 的代码读它；只有 LanguageNotifier 会写
class AppLanguage {
  AppLanguage._();
  static String current = 'zh';
}

String systemLanguageCode() =>
    ui.PlatformDispatcher.instance.locale.languageCode == 'zh' ? 'zh' : 'en';

AppLocalizations currentL10n() => lookupAppLocalizations(ui.Locale(AppLanguage.current));
