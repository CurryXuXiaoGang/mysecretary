// 测试模式开关：内存里的一个布尔，由登录态写入（见 AuthNotifier）。
// 打开时，日历同步和本地通知调度一律不执行，手机上真实的系统日历和提醒不受影响。
class TestMode {
  TestMode._();
  static bool active = false;
}
