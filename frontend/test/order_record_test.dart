import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/order_record.dart';

void main() {
  Map<String, dynamic> json([Map<String, dynamic> over = const {}]) => {
        'orderId': '12',
        'packageName': '标准包',
        'amountCents': 1000,
        'points': 1200,
        'paidAt': '2026-12-02T02:15:00.000Z',
        'status': 'paid',
        'refundable': true,
        'reason': null,
        'refundDeadline': '2027-02-02T02:15:00.000Z',
        ...over,
      };

  test('解析服务端返回的一条充值记录', () {
    final r = OrderRecord.fromJson(json());
    expect(r.orderId, '12');
    expect(r.packageName, '标准包');
    expect(r.amountCents, 1000);
    expect(r.points, 1200);
    expect(r.status, RecordStatus.paid);
    expect(r.refundable, isTrue);
    expect(r.reason, isNull);
    expect(r.paidAt, DateTime.parse('2026-12-02T02:15:00.000Z'));
    expect(r.refundDeadline, DateTime.parse('2027-02-02T02:15:00.000Z'));
  });

  test('三种状态：已付款、退款中、已退款', () {
    expect(OrderRecord.fromJson(json({'status': 'paid'})).status, RecordStatus.paid);
    expect(OrderRecord.fromJson(json({'status': 'refunding'})).status, RecordStatus.refunding);
    expect(OrderRecord.fromJson(json({'status': 'refunded'})).status, RecordStatus.refunded);
  });

  test('不能退款的原因', () {
    expect(OrderRecord.fromJson(json({'refundable': false, 'reason': 'used'})).reason, RefundBlock.used);
    expect(OrderRecord.fromJson(json({'refundable': false, 'reason': 'expired'})).reason, RefundBlock.expired);
    expect(OrderRecord.fromJson(json({'refundable': false, 'reason': 'unsupported_channel'})).reason, RefundBlock.unsupportedChannel);
    expect(OrderRecord.fromJson(json({'refundable': false, 'reason': 'something_new'})).reason, RefundBlock.other);
  });

  test('服务端说不能退就是不能退：refundable 缺失或不是 true 时按不能退处理', () {
    expect(OrderRecord.fromJson(json({'refundable': null})).refundable, isFalse);
    expect(OrderRecord.fromJson(json({'refundable': 'yes'})).refundable, isFalse);
  });

  test('退款结果', () {
    final r = RefundResult.fromJson({'status': 'refunded', 'amountCents': 500, 'points': 500});
    expect(r.refunded, isTrue);
    expect(r.amountCents, 500);
    expect(RefundResult.fromJson({'status': 'refunding', 'amountCents': 500, 'points': 500}).refunded, isFalse);
  });
}
