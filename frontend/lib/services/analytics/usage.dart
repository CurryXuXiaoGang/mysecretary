import 'usage_events.dart';
import 'usage_tracker.dart';

/// 各处记使用统计都从这里走。[tracker] 只在发布版有（见 usage_setup.dart），没有时什么都不做
class Usage {
  Usage._();

  static UsageTracker? tracker;

  static void record(UsageEvent event, [Map<String, Object?> props = const {}]) => tracker?.record(event, props);

  /// 系统权限的结果，name：calendar、notification、microphone
  static void permission(String name, bool granted) => tracker?.permission(name, granted);

  /// 业务请求都带上：后端记的事件据此归到同一个会话。开发调试版只带 X-Usage: off，后端什么都不记
  static Map<String, String> get headers => tracker?.headers ?? const {'X-Usage': 'off'};
}
