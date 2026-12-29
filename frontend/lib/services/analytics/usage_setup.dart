import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../providers/auth_provider.dart';
import '../api_service.dart';
import '../crash/crash_reporter.dart' show packageVersion;
import 'usage.dart';
import 'usage_tracker.dart';

/// 开始记使用统计。[platform] 是 null（调试版、别的系统）时不记
Future<void> startUsage(String? platform) async {
  if (platform == null) return;
  try {
    Usage.tracker = UsageTracker(
      platform: platform,
      prefs: await SharedPreferences.getInstance(),
      readToken: ApiService().readAccessToken,
      send: ApiService().sendUsage,
      readVersion: packageVersion,
    )..start();
  } catch (e) {
    debugPrint('使用统计没有启动: $e');
  }
}

/// 跟着登录的账号走：换了账号、退出、关掉开关、进了测试账户都马上生效
void followUsageAccount(ProviderContainer container) {
  container.listen(authProvider, (_, next) {
    final user = next.user;
    Usage.tracker?.setAccount(user?.id, on: user != null && user.usageStats && !user.isTestAccount);
  }, fireImmediately: true);
}
