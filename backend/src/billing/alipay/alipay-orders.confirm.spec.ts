import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { buildServices, insertOrder, ledger, ORDER_ENTITIES, orderRow, resetOrdersDb } from './testing/orders-fixture';
import { TradeSnapshot } from './alipay.service';
import { successNotification } from './testing/alipay-test-kit';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(ORDER_ENTITIES);

const MINUTES = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms);
const snap = (outTradeNo: string, state: TradeSnapshot['state'], extra: Partial<TradeSnapshot> = {}): TradeSnapshot => ({ state, outTradeNo, ...extra });
const paidSnap = (outTradeNo: string, cents: number, tradeNo = 'T-1') => snap(outTradeNo, 'paid', { tradeNo, totalAmountCents: cents });

describe.skipIf(!ds)('active confirmation of pending orders', () => {
  let userId: string;

  beforeEach(async () => {
    vi.restoreAllMocks();
    userId = await resetOrdersDb(ds!);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await destroyTestDataSource(ds);
  });

  // 一个创建了 2 分钟、还没到期的待支付订单（定时对账会去查它）
  const oldOrder = (o: Parameters<typeof insertOrder>[2] = {}) => insertOrder(ds!, userId, { createdAt: ago(2 * MINUTES), ...o });

  describe('reconcilePending (the scheduled job)', () => {
    it('credits an order whose notification never arrived, as soon as Alipay says it was paid', async () => {
      const { orders, alipay, credit } = buildServices(ds!);
      const order = await oldOrder({ amountCents: 500, credits: 600 });
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(paidSnap(order.channelOrderId!, 500));

      expect(await orders.reconcilePending()).toBe(1);

      expect(await orderRow(ds!, order.id)).toMatchObject({ status: 2, tradeNo: 'T-1' });
      expect((await credit.getBalance(userId)).balance).toBe(600);
      expect(await ledger(ds!)).toHaveLength(1);
    });

    it('leaves an order pending while the buyer has not paid', async () => {
      const { orders, alipay, credit } = buildServices(ds!);
      const order = await oldOrder();
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(snap(order.channelOrderId!, 'pending'));
      const close = vi.spyOn(alipay, 'closeTrade');

      await orders.reconcilePending();

      expect((await orderRow(ds!, order.id)).status).toBe(1);
      expect((await credit.getBalance(userId)).balance).toBe(0);
      expect(close).not.toHaveBeenCalled();
    });

    it('does not treat "the trade does not exist yet" as non-payment before the order expires', async () => {
      const { orders, alipay } = buildServices(ds!);
      const order = await oldOrder();
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(snap(order.channelOrderId!, 'not_exist'));
      const close = vi.spyOn(alipay, 'closeTrade');

      await orders.reconcilePending();

      expect((await orderRow(ds!, order.id)).status).toBe(1);
      expect(close).not.toHaveBeenCalled();
    });

    it('keeps the order pending and retries later when Alipay cannot be reached, then credits it on the next run', async () => {
      const { orders, alipay, credit } = buildServices(ds!);
      const order = await oldOrder({ credits: 600 });
      const query = vi.spyOn(alipay, 'queryTrade').mockResolvedValueOnce(snap(order.channelOrderId!, 'unknown', { detail: 'error' }));

      await orders.reconcilePending();
      expect((await orderRow(ds!, order.id)).status).toBe(1);

      query.mockResolvedValueOnce(paidSnap(order.channelOrderId!, 500));
      await orders.reconcilePending();
      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect((await credit.getBalance(userId)).balance).toBe(600);
    });

    it('closes an order Alipay reports as closed', async () => {
      const { orders, alipay } = buildServices(ds!);
      const order = await oldOrder();
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(snap(order.channelOrderId!, 'closed'));
      await orders.reconcilePending();
      expect((await orderRow(ds!, order.id)).status).toBe(3);
    });

    it.each([
      ['not_exist' as const, 'Alipay says the trade does not exist'],
      ['pending' as const, 'Alipay says the buyer never paid'],
    ])('after the 30 minutes are over, asks Alipay to close the trade and then closes the order (%s: %s)', async (state) => {
      const { orders, alipay, credit } = buildServices(ds!);
      const order = await oldOrder({ createdAt: ago(31 * MINUTES), expiresAt: ago(1 * MINUTES) });
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(snap(order.channelOrderId!, state));
      const close = vi.spyOn(alipay, 'closeTrade').mockResolvedValue('closed');

      await orders.reconcilePending();

      expect(close).toHaveBeenCalledWith(order.channelOrderId);
      expect((await orderRow(ds!, order.id)).status).toBe(3);
      expect((await credit.getBalance(userId)).balance).toBe(0);
    });

    it('credits instead of closing an expired order that was paid at the last moment', async () => {
      const { orders, alipay, credit } = buildServices(ds!);
      const order = await oldOrder({ createdAt: ago(31 * MINUTES), expiresAt: ago(1 * MINUTES), credits: 600 });
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(paidSnap(order.channelOrderId!, 500));
      const close = vi.spyOn(alipay, 'closeTrade');

      await orders.reconcilePending();

      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect((await credit.getBalance(userId)).balance).toBe(600);
      expect(close).not.toHaveBeenCalled();
    });

    it('keeps an expired order pending when Alipay refuses to close it (the buyer may be paying right now), and credits it next time', async () => {
      const { orders, alipay, credit } = buildServices(ds!);
      const order = await oldOrder({ createdAt: ago(31 * MINUTES), expiresAt: ago(1 * MINUTES), credits: 600 });
      const query = vi.spyOn(alipay, 'queryTrade').mockResolvedValue(snap(order.channelOrderId!, 'pending'));
      vi.spyOn(alipay, 'closeTrade').mockResolvedValue('failed');

      await orders.reconcilePending();
      expect((await orderRow(ds!, order.id)).status).toBe(1);

      query.mockResolvedValue(paidSnap(order.channelOrderId!, 500));
      await orders.reconcilePending();
      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect((await credit.getBalance(userId)).balance).toBe(600);
    });

    it('does not credit when the amount Alipay reports differs from the order', async () => {
      const { orders, alipay, credit } = buildServices(ds!);
      const order = await oldOrder({ amountCents: 500 });
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(paidSnap(order.channelOrderId!, 1));
      await orders.reconcilePending();
      expect((await orderRow(ds!, order.id)).status).toBe(1);
      expect((await credit.getBalance(userId)).balance).toBe(0);
    });

    it('leaves orders younger than a minute to the notification, ignores finished orders and other channels', async () => {
      const { orders, alipay } = buildServices(ds!);
      await insertOrder(ds!, userId, { createdAt: ago(10_000) });
      await oldOrder({ status: 2 });
      await oldOrder({ status: 3 });
      await oldOrder({ channel: 'apple_iap' });
      const query = vi.spyOn(alipay, 'queryTrade');

      expect(await orders.reconcilePending()).toBe(0);
      expect(query).not.toHaveBeenCalled();
    });

    it('processes at most 50 orders per run, oldest first', async () => {
      const { orders, alipay } = buildServices(ds!);
      for (let i = 0; i < 55; i++) await oldOrder({ outTradeNo: `ap-batch-${String(i).padStart(2, '0')}` });
      const query = vi.spyOn(alipay, 'queryTrade').mockImplementation(async (n) => snap(n, 'pending'));

      expect(await orders.reconcilePending()).toBe(50);
      expect(query).toHaveBeenCalledTimes(50);
      expect(query.mock.calls[0][0]).toBe('ap-batch-00');
      expect(query.mock.calls[49][0]).toBe('ap-batch-49');
    });

    it('keeps going when one order cannot be processed', async () => {
      const { orders, alipay, credit } = buildServices(ds!);
      const first = await oldOrder({ outTradeNo: 'ap-first' });
      const second = await oldOrder({ outTradeNo: 'ap-second', credits: 600 });
      vi.spyOn(alipay, 'queryTrade').mockImplementation(async (n) => {
        if (n === first.channelOrderId) throw new Error('unexpected failure');
        return paidSnap(n, 500);
      });

      await orders.reconcilePending();

      expect((await orderRow(ds!, first.id)).status).toBe(1);
      expect((await orderRow(ds!, second.id)).status).toBe(2);
      expect((await credit.getBalance(userId)).balance).toBe(600);
    });

    it('does nothing in development billing mode, and when two runs overlap the second one skips', async () => {
      const dev = buildServices(ds!, 'dev_test');
      await oldOrder();
      const devQuery = vi.spyOn(dev.alipay, 'queryTrade');
      expect(await dev.orders.reconcilePending()).toBe(0);
      expect(devQuery).not.toHaveBeenCalled();

      const { orders, alipay } = buildServices(ds!);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      vi.spyOn(alipay, 'queryTrade').mockImplementation(async (n) => {
        await gate;
        return snap(n, 'pending');
      });
      const first = orders.reconcilePending();
      await new Promise((r) => setTimeout(r, 50));
      expect(await orders.reconcilePending()).toBe(0);
      release();
      expect(await first).toBe(1);
    });

    it('credits once even when a notification and the scheduled job confirm the same order at the same time', async () => {
      const { orders, alipay, credit } = buildServices(ds!);
      const order = await oldOrder({ outTradeNo: 'ap1abc', amountCents: 500, credits: 600 });
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(paidSnap('ap1abc', 500, '2026120122001400001'));

      const [notify] = await Promise.all([orders.handleNotify(successNotification({ out_trade_no: 'ap1abc' })), orders.reconcilePending()]);

      expect(notify).toBe('success');
      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect((await credit.getBalance(userId)).balance).toBe(600);
      expect(await ledger(ds!)).toHaveLength(1);
    });
  });

  describe('getOrderStatus', () => {
    it('returns the current status of an order that is not pending without asking Alipay', async () => {
      const { orders, alipay } = buildServices(ds!);
      const paid = await insertOrder(ds!, userId, { status: 2, credits: 600 });
      const query = vi.spyOn(alipay, 'queryTrade');
      expect(await orders.getOrderStatus(userId, paid.id)).toMatchObject({ orderId: paid.id, status: 'paid', points: 600 });
      expect(query).not.toHaveBeenCalled();
    });

    it('confirms a pending order with Alipay first, so a payment that just completed shows as paid and is credited once', async () => {
      const { orders, alipay, credit } = buildServices(ds!);
      const order = await insertOrder(ds!, userId, { amountCents: 500, credits: 600 });
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(paidSnap(order.channelOrderId!, 500));

      const status = await orders.getOrderStatus(userId, order.id);

      expect(status).toMatchObject({ status: 'paid', points: 600, amountCents: 500 });
      expect(status.paidAt).toBeInstanceOf(Date);
      expect((await credit.getBalance(userId)).balance).toBe(600);
      expect((await orders.getOrderStatus(userId, order.id)).status).toBe('paid');
      expect(await ledger(ds!)).toHaveLength(1);
    });

    it('stays pending when Alipay says the buyer has not paid, or cannot be reached', async () => {
      const { orders, alipay } = buildServices(ds!);
      const order = await insertOrder(ds!, userId);
      const query = vi.spyOn(alipay, 'queryTrade').mockResolvedValue(snap(order.channelOrderId!, 'pending'));
      expect((await orders.getOrderStatus(userId, order.id)).status).toBe('pending');

      const other = await insertOrder(ds!, userId);
      query.mockResolvedValue(snap(other.channelOrderId!, 'unknown'));
      expect((await orders.getOrderStatus(userId, other.id)).status).toBe('pending');
    });

    it('asks Alipay about the same order at most once every 3 seconds', async () => {
      const { orders, alipay } = buildServices(ds!);
      const order = await insertOrder(ds!, userId);
      const query = vi.spyOn(alipay, 'queryTrade').mockResolvedValue(snap(order.channelOrderId!, 'pending'));
      const realNow = Date.now();
      const now = vi.spyOn(Date, 'now').mockReturnValue(realNow);

      await orders.getOrderStatus(userId, order.id);
      now.mockReturnValue(realNow + 1000);
      await orders.getOrderStatus(userId, order.id);
      await orders.getOrderStatus(userId, order.id);
      expect(query).toHaveBeenCalledTimes(1);

      now.mockReturnValue(realNow + 3100);
      await orders.getOrderStatus(userId, order.id);
      expect(query).toHaveBeenCalledTimes(2);
    });

    it('closes an expired unpaid order when asked about it', async () => {
      const { orders, alipay } = buildServices(ds!);
      const order = await insertOrder(ds!, userId, { expiresAt: ago(1 * MINUTES) });
      vi.spyOn(alipay, 'queryTrade').mockResolvedValue(snap(order.channelOrderId!, 'not_exist'));
      vi.spyOn(alipay, 'closeTrade').mockResolvedValue('not_exist');
      expect((await orders.getOrderStatus(userId, order.id)).status).toBe('closed');
    });

    it('answers "not found" for another user\'s order, for an unknown order, for a non-numeric id and for an Apple IAP order', async () => {
      const { orders } = buildServices(ds!);
      const other = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('b@example.com', 'x') RETURNING id`).then((r) => String(r[0].id));
      const theirs = await insertOrder(ds!, other);
      const iap = await insertOrder(ds!, userId, { channel: 'apple_iap' });
      for (const id of [theirs.id, '99999', 'abc', "1; DROP TABLE users", iap.id]) {
        await expect(orders.getOrderStatus(userId, id)).rejects.toBeInstanceOf(NotFoundException);
      }
    });

    it('does not contact Alipay in development billing mode', async () => {
      const { orders, alipay } = buildServices(ds!, 'dev_test');
      const order = await insertOrder(ds!, userId);
      const query = vi.spyOn(alipay, 'queryTrade');
      expect((await orders.getOrderStatus(userId, order.id)).status).toBe('pending');
      expect(query).not.toHaveBeenCalled();
    });
  });
});
