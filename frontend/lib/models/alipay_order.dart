enum OrderStatus { pending, paid, closed, refunded }

OrderStatus orderStatusOf(Object? value) {
  switch (value) {
    case 'paid':
      return OrderStatus.paid;
    case 'closed':
      return OrderStatus.closed;
    case 'refunded':
      return OrderStatus.refunded;
    default:
      return OrderStatus.pending;
  }
}

class AlipayOrder {
  final String orderId;
  final OrderStatus status;
  final String? orderStr;
  final int? pointsAdded;

  const AlipayOrder({required this.orderId, required this.status, this.orderStr, this.pointsAdded});

  factory AlipayOrder.fromJson(Map<String, dynamic> json) => AlipayOrder(
        orderId: json['orderId'].toString(),
        status: orderStatusOf(json['status']),
        orderStr: json['orderStr'] as String?,
        pointsAdded: (json['pointsAdded'] as num?)?.toInt(),
      );
}

class AlipayOrderStatus {
  final String orderId;
  final OrderStatus status;
  final int points;

  const AlipayOrderStatus({required this.orderId, required this.status, required this.points});

  factory AlipayOrderStatus.fromJson(Map<String, dynamic> json) => AlipayOrderStatus(
        orderId: json['orderId'].toString(),
        status: orderStatusOf(json['status']),
        points: (json['points'] as num?)?.toInt() ?? 0,
      );
}
