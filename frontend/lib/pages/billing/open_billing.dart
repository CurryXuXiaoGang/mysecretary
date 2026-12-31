import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';
import '../../services/analytics/usage.dart';
import '../../services/analytics/usage_events.dart';

/// 打开充值页。[from]：banner（余额不足时的提示：聊天的横幅、复盘页写建议）、settings（「我的」页）
void openBilling(BuildContext context, {required String from}) {
  Usage.record(UsageEvent.billingViewed, {'from': from});
  context.push('/billing');
}
