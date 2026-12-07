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

  BillingNotifier(this._api) : super(null);

  Future<void> load() async {
    try {
      final q = await _api.getBalance();
      state = q;
    } catch (_) {}
  }

  Future<void> refresh() => load();
}

final billingProvider = StateNotifierProvider<BillingNotifier, CreditBalance?>((ref) {
  return BillingNotifier(ref.watch(billingApiProvider));
});
