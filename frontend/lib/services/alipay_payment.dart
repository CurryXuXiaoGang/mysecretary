import 'package:tobias/tobias.dart';
import '../config/app_config.dart';
import '../l10n/app_language.dart';
import '../models/alipay_order.dart';
import 'api_error.dart';
import 'billing_api.dart';

// 手机上的支付宝：封装一层，页面和测试都不直接依赖插件
abstract class AlipayLauncher {
  Future<bool> isInstalled();
  // 返回支付宝 SDK 给的 resultStatus（可能为 null）；只是提示，不能当作已付款的证据
  Future<String?> pay(String orderStr);
}

class TobiasAlipayLauncher implements AlipayLauncher {
  final Tobias _tobias = Tobias();

  @override
  Future<bool> isInstalled() => _tobias.isAliPayInstalled;

  @override
  Future<String?> pay(String orderStr) async {
    final result = await _tobias.pay(
      orderStr,
      evn: AppConfig.alipaySandbox ? AliPayEvn.sandbox : AliPayEvn.online,
    );
    return result['resultStatus']?.toString();
  }
}

enum PaymentOutcome { paid, cancelled, failed, notInstalled, stillPending, error }

class PaymentResult {
  final PaymentOutcome outcome;
  final int points;
  final String? message;

  const PaymentResult(this.outcome, {this.points = 0, this.message});
}

// 一次支付：下单 -> 拉起支付宝 -> 向服务端确认。只有服务端说"已付款"才算成功
class AlipayPaymentFlow {
  static const _cancelled = '6001';
  static const _failed = '4000';

  final BillingApi api;
  final AlipayLauncher launcher;
  final Duration pollInterval;
  final int maxPolls;
  final Future<void> Function(Duration) delay;

  AlipayPaymentFlow({
    required this.api,
    required this.launcher,
    this.pollInterval = const Duration(seconds: 2),
    this.maxPolls = 30,
    this.delay = _realDelay,
  });

  static Future<void> _realDelay(Duration d) => Future<void>.delayed(d);

  // [onConfirming]：进入"确认中"阶段（已经拉起过支付宝）时调用，用来显示提示
  Future<PaymentResult> pay({required String packageCode, void Function()? onConfirming}) async {
    try {
      if (!await launcher.isInstalled()) return const PaymentResult(PaymentOutcome.notInstalled);

      final order = await api.createAlipayOrder(packageCode: packageCode);
      if (order.status == OrderStatus.paid) {
        return PaymentResult(PaymentOutcome.paid, points: order.pointsAdded ?? 0);
      }
      final orderStr = order.orderStr;
      if (orderStr == null || orderStr.isEmpty) {
        return PaymentResult(PaymentOutcome.error, message: currentL10n().billingOrderFailed);
      }

      String? hint;
      try {
        hint = await launcher.pay(orderStr);
      } catch (_) {
        hint = null; // 结果未知：交给服务端确认
      }
      if (hint == _cancelled) return const PaymentResult(PaymentOutcome.cancelled);
      if (hint == _failed) return const PaymentResult(PaymentOutcome.failed);

      onConfirming?.call();
      return await _confirm(order.orderId);
    } catch (e) {
      return PaymentResult(PaymentOutcome.error, message: errorMessageOf(e, fallback: currentL10n().billingTopUpFailed));
    }
  }

  Future<PaymentResult> _confirm(String orderId) async {
    for (var i = 0; i < maxPolls; i++) {
      try {
        final status = await api.getAlipayOrder(orderId);
        if (status.status == OrderStatus.paid) return PaymentResult(PaymentOutcome.paid, points: status.points);
        if (status.status != OrderStatus.pending) return const PaymentResult(PaymentOutcome.failed);
      } catch (_) {
        // 网络抖动：继续等下一轮，到点还没结果就按"仍在确认"处理
      }
      if (i < maxPolls - 1) await delay(pollInterval);
    }
    return const PaymentResult(PaymentOutcome.stillPending);
  }
}
