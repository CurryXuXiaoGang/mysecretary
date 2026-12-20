import 'package:flutter/services.dart';
import '../../l10n/app_localizations.dart';

String speechLocaleOf(String languageCode) => languageCode == 'en' ? 'en-US' : 'zh-CN';

Future<String> recognizeSpeech(MethodChannel channel, {required String languageCode, required String prompt}) async {
  final text = await channel.invokeMethod<String>('startSpeech', {
    'locale': speechLocaleOf(languageCode),
    'prompt': prompt,
  });
  return text ?? '';
}

// 原生只保证错误码稳定，文案在这里按语言给；其余错误显示系统给的描述
String voiceErrorMessage(AppLocalizations l, PlatformException e) {
  switch (e.code) {
    case 'PERMISSION_DENIED':
      return l.chatVoiceUnavailable(l.voiceReasonPermission);
    case 'UNAVAILABLE':
      return l.voiceUnavailable;
    default:
      return l.chatVoiceUnavailable(e.message ?? e.code);
  }
}
