import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { insertOrder, ledger, ORDER_ENTITIES, orderRow, resetOrdersDb } from './testing/orders-fixture';
import { createBillingApp } from './testing/billing-http-fixture';
import { successNotification } from './testing/alipay-test-kit';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(ORDER_ENTITIES);

describe.skipIf(!ds)('充值记录和自助退款的 HTTP 接口（真实登录守卫，线上同款配置）', () => {
  let ctx: Awaited<ReturnType<typeof createBillingApp>>;
  let userId: string;
  let auth: { Authorization: string };

  beforeAll(async () => {
    ctx = await createBillingApp(ds!);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    userId = await resetOrdersDb(ds!);
    auth = { Authorization: `Bearer ${ctx.tokenFor(userId)}` };
    vi.spyOn(ctx.alipay, 'refundTrade').mockResolvedValue({ result: 'success' });
  });

  const balance = async () => Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [userId]))[0]?.balance ?? 0);
  async function paid(credits: number, amountCents: number, interval = '1 day') {
    const order = await insertOrder(ds!, userId, { credits, amountCents });
    await ctx.orders.settleOrder(order.id, `TRADE-${order.id}`);
    await ds!.query(`UPDATE purchase_orders SET paid_at = now() - interval '${interval}' WHERE id = $1`, [order.id]);
    return order;
  }
  const list = (headers: object = auth) => request(ctx.baseUrl).get('/api/billing/orders').set(headers);
  const refund = (id: string, headers: object = auth) => request(ctx.baseUrl).post(`/api/billing/orders/${id}/refund`).set(headers);

  describe('GET /billing/orders', () => {
    it('返回最近的充值记录，每条带状态和服务端判定的能否退款', async () => {
      const a = await paid(500, 500, '3 days');
      const b = await paid(1200, 1000, '1 day');
      await ds!.query('UPDATE purchase_orders SET status = 4 WHERE id = $1', [a.id]);

      const res = await list();

      expect(res.status).toBe(200);
      expect(res.body.orders.map((o: { orderId: string }) => o.orderId)).toEqual([b.id, a.id]);
      expect(res.body.orders[0]).toMatchObject({ packageName: '充值', amountCents: 1000, points: 1200, status: 'paid', refundable: true, reason: null });
      expect(res.body.orders[1]).toMatchObject({ status: 'refunded', refundable: false, reason: 'refunded' });
      expect(typeof res.body.orders[0].refundDeadline).toBe('string');
    });

    it('没有充值记录时返回空列表', async () => {
      const res = await list();
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ orders: [] });
    });

    it('未登录返回 401', async () => {
      expect((await list({})).status).toBe(401);
    });
  });

  describe('POST /billing/orders/:id/refund', () => {
    it('成功：返回已退款，扣回点数，只向支付宝退一次', async () => {
      const order = await paid(500, 500);

      const res = await refund(order.id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'refunded', amountCents: 500, points: 500 });
      expect((await orderRow(ds!, order.id)).status).toBe(4);
      expect(await balance()).toBe(0);
      expect(ctx.alipay.refundTrade).toHaveBeenCalledTimes(1);
    });

    it('不符合资格：409，带原因和一句人话，什么都不改', async () => {
      await ctx.credit.topUp(userId, 50, 'gift_new_user');
      const order = await paid(500, 500);
      await ctx.credit.consume(userId, 60 * 4500);

      const res = await refund(order.id);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ reason: 'used', message: '这笔订单的点数已经被使用，不能退款' });
      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect(ctx.alipay.refundTrade).not.toHaveBeenCalled();
    });

    it('别人的订单：404，如同不存在', async () => {
      const other = String((await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('b@example.com', 'x') RETURNING id`))[0].id);
      const theirs = await insertOrder(ds!, other, { credits: 500, amountCents: 500 });
      await ctx.orders.settleOrder(theirs.id, 'T');

      expect((await refund(theirs.id)).status).toBe(404);
      expect((await orderRow(ds!, theirs.id)).status).toBe(2);
    });

    it('未登录：401，什么都不改', async () => {
      const order = await paid(500, 500);
      expect((await refund(order.id, {})).status).toBe(401);
      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect(ctx.alipay.refundTrade).not.toHaveBeenCalled();
    });

    it('支付宝明确拒绝：503「暂时无法退款，请稍后再试」，点数加回', async () => {
      const order = await paid(500, 500);
      vi.spyOn(ctx.alipay, 'refundTrade').mockResolvedValue({ result: 'rejected', subCode: 'ACQ.SELLER_BALANCE_NOT_ENOUGH' });

      const res = await refund(order.id);

      expect(res.status).toBe(503);
      expect(res.body.message).toBe('暂时无法退款，请稍后再试');
      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect(await balance()).toBe(500_000);
    });

    it('结果不确定：200，状态是退款中，再申请 409 退款中', async () => {
      const order = await paid(500, 500);
      vi.spyOn(ctx.alipay, 'refundTrade').mockResolvedValue({ result: 'unknown', subCode: 'error' });

      const res = await refund(order.id);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('refunding');

      const again = await refund(order.id);
      expect(again.status).toBe(409);
      expect(again.body.reason).toBe('refunding');
    });

    it('快速重复点击：只退一次', async () => {
      const order = await paid(500, 500);
      vi.spyOn(ctx.alipay, 'refundTrade').mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 50));
        return { result: 'success' };
      });

      const responses = await Promise.all(Array.from({ length: 5 }, () => refund(order.id)));

      expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
      expect(responses.filter((r) => r.status === 409)).toHaveLength(4);
      expect(ctx.alipay.refundTrade).toHaveBeenCalledTimes(1);
      expect((await ledger(ds!)).filter((r) => r.reason === 'refund')).toHaveLength(1);
    });
  });

  describe('与支付宝退款通知的配合（POST /billing/alipay/notify）', () => {
    const notify = (params: Record<string, string>) => request(ctx.baseUrl).post('/api/billing/alipay/notify').type('form').send(params);
    const closed = (outTradeNo: string, amount: string) => successNotification({ out_trade_no: outTradeNo, notify_id: 'notify-refund', trade_status: 'TRADE_CLOSED', total_amount: amount });

    it('退款中的订单收到关闭通知：标为已退款，不会再扣一次点数', async () => {
      const order = await paid(500, 500);
      vi.spyOn(ctx.alipay, 'refundTrade').mockResolvedValue({ result: 'unknown', subCode: 'error' });
      await refund(order.id);
      expect(await balance()).toBe(0);

      const res = await notify(closed(order.channelOrderId!, '5.00'));

      expect(res.text).toBe('success');
      expect((await orderRow(ds!, order.id)).status).toBe(4);
      expect(await balance()).toBe(0);
      expect((await ledger(ds!)).filter((r) => r.reason === 'refund')).toHaveLength(1);
    });

    it('已退款的订单收到关闭通知（包括重复到达）：什么都不改', async () => {
      const order = await paid(500, 500);
      await refund(order.id);
      const before = (await ledger(ds!)).length;

      const first = await notify(closed(order.channelOrderId!, '5.00'));
      const second = await notify(closed(order.channelOrderId!, '5.00'));

      expect([first.text, second.text]).toEqual(['success', 'success']);
      expect((await orderRow(ds!, order.id)).status).toBe(4);
      expect(await balance()).toBe(0);
      expect((await ledger(ds!)).length).toBe(before);
    });

    it('你在支付宝后台手动全额退款（订单是已付款）：沿用以前的行为，自动扣点数', async () => {
      const order = await paid(500, 500);

      const res = await notify(closed(order.channelOrderId!, '5.00'));

      expect(res.text).toBe('success');
      expect((await orderRow(ds!, order.id)).status).toBe(4);
      expect(await balance()).toBe(0);
    });
  });
});
