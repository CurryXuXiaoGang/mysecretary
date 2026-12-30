import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../l10n/app_language.dart';
import '../models/user.dart';
import '../services/analytics/usage.dart';
import '../services/api_error.dart';
import '../services/api_service.dart';
import '../services/device_timezone.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';
import '../services/test_mode.dart';
import 'account_reset.dart';

class AuthState {
  final AppUser? user;
  final bool isLoading;
  final String? error;
  final String? offline; // 本机的登录还在，只是没连上：为什么。停在「连不上」页

  // 只在登录失败时有值
  final bool mfaRequired;
  final int? retryAfterSeconds;

  const AuthState({
    this.user,
    this.isLoading = false,
    this.error,
    this.offline,
    this.mfaRequired = false,
    this.retryAfterSeconds,
  });

  AuthState copyWith({AppUser? user, bool? isLoading, String? error}) =>
      AuthState(
        user: user ?? this.user,
        isLoading: isLoading ?? this.isLoading,
        error: error,
        offline: offline,
      );

  bool get isLoggedIn => user != null;
}

class AuthNotifier extends StateNotifier<AuthState> {
  AuthNotifier({Future<void> Function()? onSignedOut, void Function(bool includeChat)? onAccountChanged})
      : _onSignedOut = onSignedOut ?? TaskReminderScheduler.shared.clearAll,
        _onAccountChanged = onAccountChanged,
        super(const AuthState());

  final Future<void> Function() _onSignedOut;
  // 切换账户或清空之后，让用户相关的界面状态重新加载；includeChat 为假时聊天已经刷新过
  final void Function(bool includeChat)? _onAccountChanged;

  final _api = ApiService();

  // 没改成下次打开再改，不算没登录上
  Future<void> _syncTimezoneIfNeeded(AppUser user) async {
    final deviceTz = await deviceTimezone();
    if (deviceTz == user.timezone) return;
    try {
      await _api.updateSettings({'timezone': deviceTz});
    } catch (e) {
      debugPrint('更新时区失败: $e');
    }
  }

  Future<void> checkAuth() async {
    state = state.copyWith(isLoading: true);
    try {
      if (await _api.hasValidToken()) {
        final user = await _api.getMe();
        TestMode.active = user.isTestAccount;
        state = AuthState(user: user);
        await _syncTimezoneIfNeeded(user);
      } else {
        TestMode.active = false;
        state = const AuthState();
      }
    } catch (e) {
      TestMode.active = false;
      state = AuthState(offline: await _api.stillSignedIn(e) ? failureReasonOf(e) : null);
    }
  }

  // 登录 / 注册成功返回 true；失败返回 false 并把原因放进 state.error。
  // 令牌由登录服务给，资料再向秘书取；取资料失败时令牌保留，重开 App 可以进来
  Future<bool> login(String email, String password, {String? code}) =>
      _authenticate(() => _api.login(email, password, code: code));

  Future<bool> register(String email, String code, String password, String nickname, String termsVersion) =>
      _authenticate(() => _api.register(email, code, password, nickname, termsVersion));

  Future<bool> _authenticate(Future<Map<String, dynamic>> Function() call) async {
    state = state.copyWith(isLoading: true);
    try {
      final resp = await call();
      await _api.saveTokens(
        resp['accessToken'] as String,
        resp['refreshToken'] as String,
      );
      final user = await _api.getMe();
      TestMode.active = false;
      state = AuthState(user: user);
      await _syncTimezoneIfNeeded(user);
      return true;
    } catch (e) {
      state = AuthState(
        error: errorMessageOf(e, fallback: currentL10n().loginFailed),
        mfaRequired: isMfaRequired(e),
        retryAfterSeconds: retryAfterSecondsOf(e),
      );
      return false;
    }
  }

  // 引导页保存完成
  Future<void> completeOnboarding(Map<String, dynamic> settings) async {
    await _api.updateSettings({...settings, 'onboardingCompleted': true});
    final user = state.user;
    if (user != null) state = state.copyWith(user: user.copyWith(needsOnboarding: false));
  }

  // 以下两个不改变登录状态，出错时直接抛出，由页面用 errorMessageOf 展示
  Future<int> sendCode(String email, String purpose) =>
      _api.sendEmailCode(email, purpose);

  Future<void> resetPassword(String email, String code, String newPassword) =>
      _api.resetPassword(email, code, newPassword);

  Future<void> logout() async {
    await Usage.tracker?.signingOut(); // 在清掉令牌之前
    await _api.logout();
    TestMode.active = false;
    state = const AuthState();
    Usage.tracker?.forgetAll();
    await _onSignedOut();
  }

  // 刷新 token 被后端拒绝：本地令牌已由 ApiService 清掉，这里把登录态也置空。
  // 账号可能已在别处注销（分不出来），本机的使用统计数据和排着的提醒一并清掉
  void sessionExpired() {
    TestMode.active = false;
    state = const AuthState();
    Usage.tracker?.forgetAll();
    unawaited(_onSignedOut());
  }

  // 名单内的用户：切到测试账户。失败时状态不动
  Future<bool> switchToTestAccount() async {
    try {
      final resp = await _api.switchToTestAccount();
      await _api.enterTestMode();
      TestMode.active = true;
      state = AuthState(user: AppUser.fromJson(resp['user'] as Map<String, dynamic>));
      _onAccountChanged?.call(true);
      return true;
    } catch (_) {
      return false;
    }
  }

  // 切回我的账户：去掉记号，重新加载我的资料
  Future<bool> switchBack() async {
    if (!await _api.leaveTestMode()) return false;
    TestMode.active = false;
    await checkAuth();
    _onAccountChanged?.call(true);
    return true;
  }

  // 清空成功之后：重新取资料（昵称、秘书名字都恢复了），用户相关状态重新加载
  Future<void> resetTestData() async {
    await _api.resetTestAccount();
    await refreshProfile();
    _onAccountChanged?.call(true);
  }

  // 聊天里的 reset_test_account 成功之后：聊天已经刷新过，不再重建聊天
  Future<void> afterTestDataReset() async {
    await refreshProfile();
    _onAccountChanged?.call(false);
  }

  // 已经不在测试账户名单里，ApiService 已经去掉了记号
  void testSessionLost() {
    TestMode.active = false;
    unawaited(checkAuth().then((_) => _onAccountChanged?.call(true)));
  }

  // 写成功的次数：用来认出「写之前发出、写之后才到」的资料响应
  int _assistantSaves = 0;
  int _userSaves = 0;
  int _settingsSaves = 0;

  Future<AppUser> _fetchMe() async {
    final assistantSaves = _assistantSaves;
    final userSaves = _userSaves;
    final user = await _api.getMe();
    return user.copyWith(
      assistantAvatar: assistantSaves != _assistantSaves ? state.user?.assistantAvatar : null,
      userAvatar: userSaves != _userSaves ? state.user?.userAvatar : null,
    );
  }

  // 头像已经写到账号上：让内存里的资料跟上，免得之后拿旧值盖回去
  void avatarSaved(String userId, {String? assistantAvatar, String? userAvatar}) {
    final user = state.user;
    if (user == null || user.id != userId) return;
    if (assistantAvatar != null) _assistantSaves++;
    if (userAvatar != null) _userSaves++;
    state = state.copyWith(user: user.copyWith(assistantAvatar: assistantAvatar, userAvatar: userAvatar));
  }

  /// 尽力而为地重新取资料；失败就保留现有的。返回取到没有
  Future<bool> refreshProfile() async {
    final before = state.user?.id;
    final saves = _settingsSaves;
    try {
      final user = await _fetchMe();
      // 请求途中退出或换了账户、存过设置：这份资料已经过时
      if (state.user?.id != before || _settingsSaves != saves) return true;
      TestMode.active = user.isTestAccount;
      state = state.copyWith(user: user);
      return true;
    } catch (_) {
      return false;
    }
  }

  /// 没存上才抛错。存上了、随后没取到新资料的不算
  Future<void> updateSettings(Map<String, dynamic> settings) async {
    final before = state.user?.id;
    final saved = await _api.updateSettings(settings);
    // 请求途中退出或换了账户：这次的结果不能拼到别的账户上
    if (state.user != null && state.user!.id == before) {
      _settingsSaves++;
      final language = settings['accountLanguage'];
      // 一项都不能漏，漏了的会变回默认值
      final merged = AppUser.fromJson({
        ...state.user!.id.isNotEmpty ? {'id': state.user!.id} : {},
        'nickname': state.user!.nickname,
        'assistantName': state.user!.assistantName,
        'avatarUrl': state.user!.avatarUrl,
        if (state.user!.hasAvatarFields) 'assistantAvatar': state.user!.assistantAvatar,
        if (state.user!.hasAvatarFields) 'userAvatar': state.user!.userAvatar,
        'isTestAccount': state.user!.isTestAccount,
        'canUseTestAccount': state.user!.canUseTestAccount,
        'needsOnboarding': state.user!.needsOnboarding,
        'usageStats': state.user!.usageStats,
        'voiceReplyEnabled': state.user!.voiceReplyEnabled,
        'morningGreetingTime': state.user!.morningGreetingTime,
        'nightSummaryTime': state.user!.nightSummaryTime,
        'sleepStartTime': state.user!.sleepStartTime,
        'sleepEndTime': state.user!.sleepEndTime,
        'workStartTime': state.user!.workStartTime,
        'workEndTime': state.user!.workEndTime,
        'timezone': state.user!.timezone,
        'language': state.user!.language,
        'languageRev': state.user!.languageRev,
        ...settings,
        // 账号语言：按所选值拼，随后重取资料失败也不弹回旧语言
        if (language != null) 'language': language,
        if (language != null && saved?['languageRev'] != null) 'languageRev': saved!['languageRev'],
      });
      // 改别的设置时拼出来的资料不算重新取到，免得语言被旧值盖回去
      state = state.copyWith(user: language != null ? merged : merged.copyWith(fetched: state.user!.fetched));
      await refreshProfile();
    }
  }
}

final authProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier(onAccountChanged: (includeChat) => resetUserScopedState(ref, includeChat: includeChat));
});
