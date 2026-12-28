import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../l10n/app_language.dart';
import '../l10n/app_localizations.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';
import 'auth_provider.dart';

const _kLanguageKey = 'appLanguage';

String? _valid(String? code) => code == 'zh' || code == 'en' ? code : null;

class LanguageState {
  final String? explicit;
  final String? server;
  final String system;

  const LanguageState({this.explicit, this.server, required this.system});

  String get code => explicit ?? server ?? system;
  Locale get locale => Locale(code);
}

class LanguageNotifier extends StateNotifier<LanguageState> {
  LanguageNotifier({String? system, this.syncToServer, this.onChanged})
      : super(LanguageState(system: system ?? systemLanguageCode())) {
    AppLanguage.current = state.code;
  }

  final Future<void> Function(String code)? syncToServer;
  final void Function(String code)? onChanged;

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    _update(LanguageState(
      explicit: _valid(prefs.getString(_kLanguageKey)),
      server: state.server,
      system: state.system,
    ));
    // 服务端语言已知时（fireImmediately 比 load() 早到），补做一次同步
    if (state.server != null) await syncIfNeeded(state.server);
  }

  void onServerLanguage(String? code) {
    _update(LanguageState(explicit: state.explicit, server: _valid(code), system: state.system));
  }

  Future<void> choose(String code) async {
    final valid = _valid(code);
    if (valid == null) return;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kLanguageKey, valid);
    _update(LanguageState(explicit: valid, server: state.server, system: state.system));
    await _sync(valid);
  }

  Future<void> syncIfNeeded(String? serverLanguage) async {
    final explicit = state.explicit;
    if (explicit != null && explicit != serverLanguage) await _sync(explicit);
  }

  // 离线时失败没关系：本机选择已经生效，下次登录或启动会再同步
  Future<void> _sync(String code) async {
    try {
      await syncToServer?.call(code);
    } catch (_) {}
  }

  void _update(LanguageState next) {
    final previousCode = state.code;
    state = next;
    AppLanguage.current = next.code;
    if (next.code != previousCode) onChanged?.call(next.code);
  }
}

final languageProvider = StateNotifierProvider<LanguageNotifier, LanguageState>((ref) {
  final notifier = LanguageNotifier(
    syncToServer: (code) async {
      if (ref.read(authProvider).isLoggedIn) {
        await ref.read(authProvider.notifier).updateSettings({'language': code});
      }
    },
    onChanged: (code) {
      try {
        final l = lookupAppLocalizations(Locale(code));
        TaskReminderScheduler.shared.onLanguageChanged(
          tasks: l.reminderChannelName,
          plugins: l.pluginReminderChannelName,
        );
      } catch (e) {
        debugPrint('通知渠道名更新失败: $e');
      }
    },
  );
  ref.listen<AuthState>(authProvider, (previous, next) {
    notifier.onServerLanguage(next.user?.language);
    final justLoggedIn = next.isLoggedIn && !(previous?.isLoggedIn ?? false);
    if (justLoggedIn) notifier.syncIfNeeded(next.user!.language);
  }, fireImmediately: true);
  return notifier;
});
