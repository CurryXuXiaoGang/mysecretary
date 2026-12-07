import '../models/alipay_order.dart';
import '../models/credit_balance.dart';
import '../models/credit_package.dart';
import '../models/order_record.dart';

abstract class BillingApi {
  Future<CreditBalance> getBalance();
  Future<List<CreditPackage>> getPackages();
  // 价格和点数由服务端按套餐决定
  Future<AlipayOrder> createAlipayOrder({required String packageCode});
  Future<AlipayOrderStatus> getAlipayOrder(String orderId);
  // 最近 10 条充值记录（含已退款、退款中），能不能退款由服务端判定
  Future<List<OrderRecord>> getOrders();
  // 整笔退款：符合条件时服务端立即退回原支付宝账户
  Future<RefundResult> refundOrder(String orderId);
}
