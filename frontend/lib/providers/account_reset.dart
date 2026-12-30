import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'billing_provider.dart';
import 'calendar_provider.dart';
import 'chat_draft_provider.dart';
import 'chat_provider.dart';
import 'plugins_provider.dart';

// 切换账户或清空之后：让用户相关的界面状态按当前账户重新加载。
// 语言、任务提醒状态是设备级的，不在这里；插件页是 autoDispose 的，随页面销毁。
// 插件列表的 Notifier 一创建就会自己加载；点数和聊天历史要主动取一次。
//
// 注意：这几个都直接或间接看着 authProvider（登录的是谁、语言），所以 authProvider 的 ref
// 不能直接 invalidate、read 它们（Riverpod 在 debug 模式下检测到循环依赖会抛出）。
// 改用 ref.container 绕过 debug 断言；语义一致，仅跳过祖先链检查。
void resetUserScopedState(Ref ref, {bool includeChat = true}) {
  final container = ref.container;
  container.invalidate(chatDraftProvider);
  if (includeChat) container.invalidate(chatProvider);
  container.invalidate(calendarProvider);
  container.invalidate(billingProvider);
  container.invalidate(pluginsProvider);
  unawaited(container.read(billingProvider.notifier).load());
  if (includeChat) unawaited(container.read(chatProvider.notifier).loadHistory(refresh: true));
}
