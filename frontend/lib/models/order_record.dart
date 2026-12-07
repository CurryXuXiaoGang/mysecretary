enum RecordStatus { paid, refunding, refunded }

// 服务端判定「不能退款」的原因；other 是客户端不认识的新原因
enum RefundBlock { used, expired, refunding, refunded, unsupportedChannel, other }

RecordStatus _statusOf(Object? value) {
  switch (value) {
    case 'refunding':
      return RecordStatus.refunding;
    case 'refunded':
      return RecordStatus.refunded;
    default:
      return RecordStatus.paid;
  }
}

RefundBlock? _blockOf(Object? value) {
  switch (value) {
    case null:
      return null;
    case 'used':
      return RefundBlock.used;
    case 'expired':
      return RefundBlock.expired;
    case 'refunding':
      return RefundBlock.refunding;
    case 'refunded':
      return RefundBlock.refunded;
    case 'unsupported_channel':
      return RefundBlock.unsupportedChannel;
    default:
      return RefundBlock.other;
  }
}

// 一条充值记录。能不能退款完全由服务端判定，客户端只展示
class OrderRecord {
  final String orderId;
  final String packageName;
  final int amountCents;
  final int points;
  final DateTime? paidAt;
  final RecordStatus status;
  final bool refundable;
  final RefundBlock? reason;
  final DateTime? refundDeadline;

  const OrderRecord({
    required this.orderId,
    required this.packageName,
    required this.amountCents,
    required this.points,
    required this.paidAt,
    required this.status,
    required this.refundable,
    required this.reason,
    required this.refundDeadline,
  });

  factory OrderRecord.fromJson(Map<String, dynamic> json) => OrderRecord(
        orderId: json['orderId'].toString(),
        packageName: json['packageName'] as String? ?? '充值',
        amountCents: (json['amountCents'] as num?)?.toInt() ?? 0,
        points: (json['points'] as num?)?.toInt() ?? 0,
        paidAt: json['paidAt'] == null ? null : DateTime.tryParse(json['paidAt'] as String),
        status: _statusOf(json['status']),
        refundable: json['refundable'] == true,
        reason: _blockOf(json['reason']),
        refundDeadline: json['refundDeadline'] == null ? null : DateTime.tryParse(json['refundDeadline'] as String),
      );
}

class RefundResult {
  // 'refunded' 已退款；'refunding' 支付宝还在处理
  final String status;
  final int amountCents;
  final int points;

  const RefundResult({required this.status, required this.amountCents, required this.points});

  bool get refunded => status == 'refunded';

  factory RefundResult.fromJson(Map<String, dynamic> json) => RefundResult(
        status: json['status'] as String? ?? 'refunding',
        amountCents: (json['amountCents'] as num?)?.toInt() ?? 0,
        points: (json['points'] as num?)?.toInt() ?? 0,
      );
}
