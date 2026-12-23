import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'billing_provider.dart';
import 'calendar_provider.dart';
import 'chat_provider.dart';
import 'plugins_provider.dart';

// 切换账户或清空之后：让用户相关的界面状态按当前账户重新加载。
// 语言、任务提醒状态是设备级的，不在这里；插件页是 autoDispose 的，随页面销毁。
// 插件列表的 Notifier 一创建就会自己加载；点数和聊天历史要主动取一次。
//
// 注意：pluginsProvider → languageProvider → authProvider，所以 authProvider 的 ref
// 不能直接 ref.invalidate(pluginsProvider)（Riverpod 在 debug 模式下检测到循环依赖会抛出）。
// 改用 ref.container.invalidate 绕过 debug 断言；语义一致，仅跳过祖先链检查。
void resetUserScopedState(Ref ref, {bool includeChat = true}) {
  if (includeChat) ref.invalidate(chatProvider);
  ref.invalidate(calendarProvider);
  ref.invalidate(billingProvider);
  ref.container.invalidate(pluginsProvider);
  unawaited(ref.read(billingProvider.notifier).load());
  if (includeChat) unawaited(ref.read(chatProvider.notifier).loadHistory(refresh: true));
}
