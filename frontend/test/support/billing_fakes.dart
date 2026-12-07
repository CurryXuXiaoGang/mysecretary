import 'dart:async';
import 'package:dio/dio.dart';
import 'package:mysecretary/models/alipay_order.dart';
import 'package:mysecretary/models/credit_balance.dart';
import 'package:mysecretary/models/credit_package.dart';
import 'package:mysecretary/models/order_record.dart';
import 'package:mysecretary/services/alipay_payment.dart';
import 'package:mysecretary/services/billing_api.dart';

const serverPackages = [
  CreditPackage(code: 'starter', name: '入门包', points: 100, priceCents: 100),
  CreditPackage(code: 'standard', name: '标准包', points: 1200, priceCents: 1000),
  CreditPackage(code: 'premium', name: '高级包', points: 3000, priceCents: 2500),
  CreditPackage(code: 'professional', name: '专业包', points: 5000, priceCents: 4000),
];

DioException apiError(int status, Map<String, dynamic> body) {
  final options = RequestOptions(path: '/billing/x');
  return DioException(
    requestOptions: options,
    type: DioExceptionType.badResponse,
    response: Response(requestOptions: options, statusCode: status, data: body),
  );
}

class FakeBillingApi implements BillingApi {
  CreditBalance balance = CreditBalance(balance: 50, estimatedReplies: 25);
  List<CreditPackage> packages = List.of(serverPackages);
  Object? packagesError;

  AlipayOrder order = const AlipayOrder(orderId: '7', status: OrderStatus.pending, orderStr: 'signed-order-string');
  Object? createError;
  final createCalls = <Map<String, Object?>>[];

  // 每次查单依次取一项：AlipayOrderStatus 直接返回，其他对象当作异常抛出
  final statusQueue = <Object>[];
  Completer<void>? statusGate;
  int statusCalls = 0;
  // 订单变成已付款时，服务端余额同步增加
  int creditOnPaid = 0;

  int balanceCalls = 0;

  // 充值记录和退款
  List<OrderRecord> orders = [];
  Object? ordersError;
  int ordersCalls = 0;
  RefundResult refundResult = const RefundResult(status: 'refunded', amountCents: 0, points: 0);
  Object? refundError;
  final refundCalls = <String>[];
  Completer<void>? refundGate;
  // 服务端处理退款的那一刻发生的变化（比如列表里这笔变成已退款）
  void Function()? onRefund;

  @override
  Future<CreditBalance> getBalance() async {
    balanceCalls++;
    return balance;
  }

  @override
  Future<List<OrderRecord>> getOrders() async {
    ordersCalls++;
    if (ordersError != null) throw ordersError!;
    return List.of(orders);
  }

  @override
  Future<RefundResult> refundOrder(String orderId) async {
    refundCalls.add(orderId);
    if (refundGate != null) await refundGate!.future;
    onRefund?.call();
    if (refundError != null) throw refundError!;
    return refundResult;
  }

  @override
  Future<List<CreditPackage>> getPackages() async {
    if (packagesError != null) throw packagesError!;
    return packages;
  }

  @override
  Future<AlipayOrder> createAlipayOrder({required String packageCode}) async {
    createCalls.add({'packageCode': packageCode});
    if (createError != null) throw createError!;
    return order;
  }

  @override
  Future<AlipayOrderStatus> getAlipayOrder(String orderId) async {
    statusCalls++;
    if (statusGate != null) await statusGate!.future;
    final next = statusQueue.isEmpty ? pending(orderId) : statusQueue.removeAt(0);
    if (next is AlipayOrderStatus) {
      if (next.status == OrderStatus.paid) {
        balance = CreditBalance(balance: balance.balance + creditOnPaid, estimatedReplies: balance.estimatedReplies);
      }
      return next;
    }
    throw next;
  }

  static AlipayOrderStatus pending(String id) => AlipayOrderStatus(orderId: id, status: OrderStatus.pending, points: 0);
  static AlipayOrderStatus paid(String id, int points) => AlipayOrderStatus(orderId: id, status: OrderStatus.paid, points: points);
  static AlipayOrderStatus closed(String id) => AlipayOrderStatus(orderId: id, status: OrderStatus.closed, points: 0);
}

class FakeAlipayLauncher implements AlipayLauncher {
  bool installed = true;
  int installedChecks = 0;
  String? result = '9000';
  Object? payError;
  final payCalls = <String>[];

  @override
  Future<bool> isInstalled() async {
    installedChecks++;
    return installed;
  }

  @override
  Future<String?> pay(String orderStr) async {
    payCalls.add(orderStr);
    if (payError != null) throw payError!;
    return result;
  }
}

// 不真的等待，直接进入下一轮
Future<void> noDelay(Duration _) async {}
