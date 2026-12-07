import { ORDER_STATUS } from '../order-status';

export type RefundReason = 'used' | 'expired' | 'refunding' | 'refunded' | 'unsupported_channel';

export interface RefundJudgement {
  refundable: boolean;
  reason: RefundReason | null;
}

export interface PoolOrder {
  id: string;
  channel: string;
  status: number;
  creditCount: number; // 点
  paidAt: Date | null;
  // 付款时间加两个月是否还晚于现在（由数据库按日历月算好）
  withinWindow: boolean;
}

// 点数消耗顺序：先赠送点数，再按付款时间由早到晚的各笔「已付款」订单；已退款、退款中的订单点数早已不在余额里，不参与。
// 一笔订单一点没用 当且仅当 累计消耗 <= 赠送点数 + 付款更早的各有效订单的点数之和。
export function judgeRefunds(input: { giftMilli: number; consumedMilli: number; orders: PoolOrder[] }): Map<string, RefundJudgement> {
  const result = new Map<string, RefundJudgement>();
  const pools = input.orders
    .filter((o) => o.status === ORDER_STATUS.PAID)
    .sort((a, b) => (a.paidAt?.getTime() ?? 0) - (b.paidAt?.getTime() ?? 0) || Number(BigInt(a.id) - BigInt(b.id)));

  let offset = input.giftMilli;
  for (const o of pools) {
    if (o.channel !== 'alipay') result.set(o.id, { refundable: false, reason: 'unsupported_channel' });
    else if (!o.withinWindow) result.set(o.id, { refundable: false, reason: 'expired' });
    else if (input.consumedMilli > offset) result.set(o.id, { refundable: false, reason: 'used' });
    else result.set(o.id, { refundable: true, reason: null });
    offset += o.creditCount * 1000;
  }

  for (const o of input.orders) {
    if (o.status === ORDER_STATUS.REFUNDED) result.set(o.id, { refundable: false, reason: 'refunded' });
    if (o.status === ORDER_STATUS.REFUNDING) result.set(o.id, { refundable: false, reason: 'refunding' });
  }
  return result;
}
