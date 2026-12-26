// ============================================================
// 应用配置文件
// apiBaseUrl 默认指向云端；本地联调用 --dart-define 覆盖
// ============================================================

class AppConfig {
  // 后端 API 地址（含 /api 前缀）
  // 本地调试：--dart-define=API_BASE_URL=http://localhost:3000/api（配合 adb reverse 走 USB 联调）
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://mysecretary.curryxu.com/api',
  );

  // 登录服务地址（账号、令牌、用户协议）。本机联调：--dart-define=LOGIN_URL=http://localhost:5174（先启动主页）
  static const String loginUrl = String.fromEnvironment('LOGIN_URL', defaultValue: 'https://curryxu.com');

  // 支付宝沙箱联调时用 --dart-define=ALIPAY_SANDBOX=true 构建，支付 SDK 才会连沙箱环境；正式包不要加
  static const bool alipaySandbox = bool.fromEnvironment('ALIPAY_SANDBOX');

  // 每条文字消息最大字数
  static const int maxTextLength = 500;
}
