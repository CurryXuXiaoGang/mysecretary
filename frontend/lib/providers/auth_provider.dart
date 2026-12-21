import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../l10n/app_language.dart';
import '../models/user.dart';
import '../services/api_error.dart';
import '../services/api_service.dart';
import '../services/task_reminder/task_reminder_scheduler.dart';

class AuthState {
  final AppUser? user;
  final bool isLoading;
  final String? error;

  const AuthState({this.user, this.isLoading = false, this.error});

  AuthState copyWith({AppUser? user, bool? isLoading, String? error}) =>
      AuthState(
        user: user ?? this.user,
        isLoading: isLoading ?? this.isLoading,
        error: error,
      );

  bool get isLoggedIn => user != null;
}

class AuthNotifier extends StateNotifier<AuthState> {
  AuthNotifier({Future<void> Function()? onSignedOut})
      : _onSignedOut = onSignedOut ?? TaskReminderScheduler.shared.clearAll,
        super(const AuthState());

  final Future<void> Function() _onSignedOut;

  final _api = ApiService();
  static const _channel = MethodChannel('com.example.mysecretary/speech');

  Future<String> _getDeviceTimezone() async {
    try {
      return await _channel.invokeMethod<String>('getTimezone') ?? 'Asia/Shanghai';
    } catch (_) {
      return 'Asia/Shanghai';
    }
  }

  Future<void> _syncTimezoneIfNeeded(AppUser user) async {
    final deviceTz = await _getDeviceTimezone();
    if (deviceTz != user.timezone) {
      await _api.updateSettings({'timezone': deviceTz});
    }
  }

  Future<void> checkAuth() async {
    state = state.copyWith(isLoading: true);
    try {
      if (await _api.hasValidToken()) {
        final user = await _api.getMe();
        state = AuthState(user: user);
        await _syncTimezoneIfNeeded(user);
      } else {
        state = const AuthState();
      }
    } catch (_) {
      state = const AuthState();
    }
  }

  // 登录 / 注册成功返回 isNew，失败返回 false 并把原因放进 state.error
  Future<bool> login(String email, String password) =>
      _authenticate(() => _api.login(email, password));

  Future<bool> register(String email, String code, String password, String nickname) =>
      _authenticate(() => _api.register(email, code, password, nickname));

  Future<bool> _authenticate(Future<Map<String, dynamic>> Function() call) async {
    state = state.copyWith(isLoading: true);
    try {
      final resp = await call();
      await _api.saveTokens(
        resp['accessToken'] as String,
        resp['refreshToken'] as String,
      );
      final user = AppUser.fromJson(resp['user'] as Map<String, dynamic>);
      state = AuthState(user: user);
      await _syncTimezoneIfNeeded(user);
      return resp['isNew'] as bool? ?? false;
    } catch (e) {
      state = AuthState(error: errorMessageOf(e, fallback: currentL10n().loginFailed));
      return false;
    }
  }

  // 以下两个不改变登录状态，出错时直接抛出，由页面用 errorMessageOf 展示
  Future<int> sendCode(String email, String purpose) =>
      _api.sendEmailCode(email, purpose);

  Future<void> resetPassword(String email, String code, String newPassword) =>
      _api.resetPassword(email, code, newPassword);

  Future<void> logout() async {
    await _api.logout();
    state = const AuthState();
    await _onSignedOut();
  }

  // 刷新 token 被后端拒绝：本地令牌已由 ApiService 清掉，这里把登录态也置空
  void sessionExpired() {
    state = const AuthState();
  }

  Future<void> updateSettings(Map<String, dynamic> settings) async {
    await _api.updateSettings(settings);
    if (state.user != null) {
      state = state.copyWith(
        user: AppUser.fromJson({
          ...state.user!.id.isNotEmpty ? {'id': state.user!.id} : {},
          'nickname': state.user!.nickname,
          'assistantName': state.user!.assistantName,
          'avatarUrl': state.user!.avatarUrl,
          'timezone': state.user!.timezone,
          ...settings,
        }),
      );
      // 刷新用户信息
      final user = await _api.getMe();
      state = state.copyWith(user: user);
    }
  }
}

final authProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier();
});
