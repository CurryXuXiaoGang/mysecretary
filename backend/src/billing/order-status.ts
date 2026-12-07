// purchase_orders.status 的取值
export const ORDER_STATUS = {
  PENDING: 1,
  PAID: 2,
  CLOSED: 3, // 未付款而关闭（到期、被支付宝关闭）
  REFUNDED: 4,
  REFUNDING: 5, // 用户在 App 里申请退款，点数已扣、等支付宝确认
} as const;

export type OrderStatusName = 'pending' | 'paid' | 'closed' | 'refunded' | 'refunding';

export function orderStatusName(status: number): OrderStatusName {
  switch (status) {
    case ORDER_STATUS.PAID:
      return 'paid';
    case ORDER_STATUS.CLOSED:
      return 'closed';
    case ORDER_STATUS.REFUNDED:
      return 'refunded';
    case ORDER_STATUS.REFUNDING:
      return 'refunding';
    default:
      return 'pending';
  }
}
