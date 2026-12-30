import 'dart:io';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/credit_balance.dart';
import '../services/alipay_payment.dart';
import '../services/api_service.dart';
import '../services/billing_api.dart';

final billingApiProvider = Provider<BillingApi>((ref) => ApiService());

final alipayLauncherProvider = Provider<AlipayLauncher>((ref) => TobiasAlipayLauncher());

final alipayPaymentFlowProvider = Provider<AlipayPaymentFlow>((ref) => AlipayPaymentFlow(
      api: ref.watch(billingApiProvider),
      launcher: ref.watch(alipayLauncherProvider),
    ));

// 目前只有 Android 接了支付宝；测试里覆盖它来模拟其他平台
final paymentSupportedProvider = Provider<bool>((ref) => Platform.isAndroid);

class BillingNotifier extends StateNotifier<CreditBalance?> {
  final BillingApi _api;
  int _asked = 0; // 第几次去取
  int _got = 0; // 用上的是第几次的

  BillingNotifier(this._api) : super(null);

  /// 取不到就保持原样
  Future<void> load() async {
    final turn = ++_asked;
    try {
      final q = await _api.getBalance();
      if (_got > turn) return; // 后发的已经取到了，先发的晚到，是旧的
      _got = turn;
      state = q;
    } catch (_) {}
  }

  /// 服务端刚说点数不足：余额就是零，不用等取到
  void markEmpty() {
    _got = ++_asked; // 在这之前去取的都算旧的
    state = CreditBalance(balance: 0, estimatedReplies: 0);
  }

  Future<void> refresh() => load();
}

final billingProvider = StateNotifierProvider<BillingNotifier, CreditBalance?>((ref) {
  return BillingNotifier(ref.watch(billingApiProvider));
});
