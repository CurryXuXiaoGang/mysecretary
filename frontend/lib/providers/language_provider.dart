import 'dart:async';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../l10n/app_language.dart';
import '../l10n/app_localizations.dart';
import '../models/user.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';
import 'auth_provider.dart';

const _kLanguageKey = 'appLanguage';

String? _valid(String? code) => code == 'zh' || code == 'en' ? code : null;

class LanguageState {
  // 本机记着的语言：用户在本机点选的，或最近一次取到的账号语言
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

  String? _userId;
  Object? _fetched;
  // 见过的最大账号语言次数，比它小的资料是旧的
  int _maxRev = 0;
  // 各账户还没回来的保存个数
  final _saving = <String?, int>{};

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    _update(LanguageState(
      // 账号语言可能比本机读取先到
      explicit: state.explicit ?? _valid(prefs.getString(_kLanguageKey)),
      server: state.server,
      system: state.system,
    ));
  }

  // 登录状态里的资料变了。只应用真的重新取到的资料，本地拷贝不算
  void onProfile(AppUser? user) {
    if (user == null) {
      // 退出登录：保留正在显示的语言。本来就没登录时不记，免得把系统语言固定下来
      final keep = _userId == null ? state.explicit : state.code;
      if (_userId != null) unawaited(_remember(state.code));
      _userId = null;
      _fetched = null;
      _maxRev = 0;
      _update(LanguageState(explicit: keep, system: state.system));
      return;
    }
    final fetched = user.fetched ?? user;
    if (identical(fetched, _fetched)) return;
    _fetched = fetched;
    if (_userId != null && user.id != _userId) _maxRev = 0;
    _userId = user.id;

    final rev = user.languageRev;
    if (rev > 0 && rev < _maxRev) return;
    if (rev > _maxRev) _maxRev = rev;
    if ((_saving[user.id] ?? 0) > 0) return;

    final code = _valid(user.language);
    final fromAccount = rev > 0 && code != null;
    if (fromAccount) unawaited(_remember(code));
    _update(LanguageState(explicit: fromAccount ? code : state.explicit, server: code, system: state.system));
  }

  // 只有用户点选走这里，也只有这里写账号
  Future<void> choose(String code) async {
    final valid = _valid(code);
    if (valid == null) return;
    final owner = _userId;
    _saving[owner] = (_saving[owner] ?? 0) + 1;
    try {
      _update(LanguageState(explicit: valid, server: state.server, system: state.system));
      await _remember(valid);
      await syncToServer?.call(valid);
    } catch (_) {
      // 失败不补写：本机先保持所选，下次取到资料时以账号为准
    } finally {
      _saving[owner] = _saving[owner]! - 1;
    }
  }

  Future<void> _remember(String code) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kLanguageKey, code);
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
        await ref.read(authProvider.notifier).updateSettings({'accountLanguage': code});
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
  ref.listen<AuthState>(authProvider, (_, next) => notifier.onProfile(next.user), fireImmediately: true);
  return notifier;
});
