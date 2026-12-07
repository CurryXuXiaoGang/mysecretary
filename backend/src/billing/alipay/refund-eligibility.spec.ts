import { describe, it, expect } from 'vitest';
import { judgeRefunds, PoolOrder } from './refund-eligibility';

const GIFT = 50_000; // 赠送 50 点，毫点
const order = (id: string, creditCount: number, paidAt: string, over: Partial<PoolOrder> = {}): PoolOrder => ({
  id,
  channel: 'alipay',
  status: 2,
  creditCount,
  paidAt: new Date(paidAt),
  withinWindow: true,
  ...over,
});
const used = (points: number) => points * 1000;

describe('judgeRefunds（整笔一点没用才能退）', () => {
  it('全部点数都没用：每笔都可以退', () => {
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: 0, orders: [order('1', 500, '2026-12-01'), order('2', 1200, '2026-12-05')] });
    expect(r.get('1')).toEqual({ refundable: true, reason: null });
    expect(r.get('2')).toEqual({ refundable: true, reason: null });
  });

  it('先消耗赠送点数：消耗没超过赠送时，订单仍然一点没用', () => {
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(30), orders: [order('1', 500, '2026-12-01')] });
    expect(r.get('1')).toEqual({ refundable: true, reason: null });
  });

  it('消耗恰好等于赠送点数：订单仍然一点没用（边界）', () => {
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(50), orders: [order('1', 500, '2026-12-01')] });
    expect(r.get('1')!.refundable).toBe(true);
  });

  it('多用一点就越过赠送，最早的订单整笔不能退，后面的订单仍然可以退', () => {
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(60), orders: [order('1', 500, '2026-12-01'), order('2', 1200, '2026-12-05')] });
    expect(r.get('1')).toEqual({ refundable: false, reason: 'used' });
    expect(r.get('2')).toEqual({ refundable: true, reason: null });
  });

  it('按付款时间由早到晚归属，和传入顺序无关', () => {
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(60), orders: [order('2', 1200, '2026-12-05'), order('1', 500, '2026-12-01')] });
    expect(r.get('1')!.reason).toBe('used');
    expect(r.get('2')!.refundable).toBe(true);
  });

  it('付款时间相同按订单号先后', () => {
    const r = judgeRefunds({ giftMilli: 0, consumedMilli: used(1), orders: [order('10', 100, '2026-12-01'), order('9', 100, '2026-12-01')] });
    expect(r.get('9')!.reason).toBe('used');
    expect(r.get('10')!.refundable).toBe(true);
  });

  it('越过前面所有订单后，后面的订单才开始被用', () => {
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(551), orders: [order('1', 500, '2026-12-01'), order('2', 1200, '2026-12-05')] });
    expect(r.get('1')!.reason).toBe('used');
    expect(r.get('2')!.reason).toBe('used');
  });

  it('消耗恰好等于「赠送 + 前面的订单」时，后一笔仍然一点没用（边界）', () => {
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(550), orders: [order('1', 500, '2026-12-01'), order('2', 1200, '2026-12-05')] });
    expect(r.get('1')!.reason).toBe('used');
    expect(r.get('2')!.refundable).toBe(true);
  });

  it('已退款的订单不再参与归属：退掉更早的订单后，后面订单的判定不变', () => {
    const before = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(40), orders: [order('1', 500, '2026-12-01'), order('2', 1200, '2026-12-05')] });
    const after = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(40), orders: [order('1', 500, '2026-12-01', { status: 4 }), order('2', 1200, '2026-12-05')] });
    expect(before.get('2')).toEqual({ refundable: true, reason: null });
    expect(after.get('2')).toEqual({ refundable: true, reason: null });
    expect(after.get('1')).toEqual({ refundable: false, reason: 'refunded' });
  });

  it('已退款的订单不再吃掉消耗：更早的订单退掉之后，同样的消耗会落到后面的订单上', () => {
    // 先退掉一笔没用的订单（它的 500 点已经不在余额里），之后用掉 60 点：赠送 50 + 下一笔 10
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(60), orders: [order('1', 500, '2026-12-01', { status: 4 }), order('2', 1200, '2026-12-05')] });
    expect(r.get('2')).toEqual({ refundable: false, reason: 'used' });
  });

  it('退款中的订单不能再退，也不参与归属', () => {
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(55), orders: [order('1', 500, '2026-12-01', { status: 5 }), order('2', 1200, '2026-12-05')] });
    expect(r.get('1')).toEqual({ refundable: false, reason: 'refunding' });
    expect(r.get('2')).toEqual({ refundable: false, reason: 'used' });
  });

  it('超过两个月的订单不能退，原因优先说已超过期限', () => {
    const r = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(0), orders: [order('1', 500, '2026-09-01', { withinWindow: false })] });
    expect(r.get('1')).toEqual({ refundable: false, reason: 'expired' });
    const both = judgeRefunds({ giftMilli: GIFT, consumedMilli: used(500), orders: [order('1', 500, '2026-09-01', { withinWindow: false })] });
    expect(both.get('1')).toEqual({ refundable: false, reason: 'expired' });
  });

  it('超过两个月但没用的订单仍然占着顺序（它的点数还在余额里）', () => {
    const r = judgeRefunds({ giftMilli: 0, consumedMilli: used(10), orders: [order('1', 500, '2026-09-01', { withinWindow: false }), order('2', 1200, '2026-12-05')] });
    expect(r.get('2')).toEqual({ refundable: true, reason: null });
  });

  it('不是支付宝的订单不能在 App 内退款，但仍占着顺序', () => {
    const r = judgeRefunds({ giftMilli: 0, consumedMilli: used(10), orders: [order('1', 500, '2026-12-01', { channel: 'apple_iap' }), order('2', 1200, '2026-12-05')] });
    expect(r.get('1')).toEqual({ refundable: false, reason: 'unsupported_channel' });
    expect(r.get('2')).toEqual({ refundable: true, reason: null });
  });

  it('没有赠送也没有消耗时，空列表不出错', () => {
    expect(judgeRefunds({ giftMilli: 0, consumedMilli: 0, orders: [] }).size).toBe(0);
  });
});
