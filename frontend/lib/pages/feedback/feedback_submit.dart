import 'dart:io';
import 'package:package_info_plus/package_info_plus.dart';
import '../../services/api_service.dart';

// 把平台和 App 版本号一起带上。读不到版本号不影响提交：服务端允许这两项为空
Future<void> submitFeedbackFromDevice(String content, String category) async {
  String? appVersion;
  try {
    appVersion = (await PackageInfo.fromPlatform()).version;
  } catch (_) {
    appVersion = null;
  }
  final platform = Platform.isAndroid ? 'android' : (Platform.isIOS ? 'ios' : null);
  await ApiService().submitFeedback(content: content, category: category, platform: platform, appVersion: appVersion);
}
