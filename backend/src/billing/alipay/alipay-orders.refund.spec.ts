import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { buildServices, insertOrder, ledger, ORDER_ENTITIES, orderRow, resetOrdersDb } from './testing/orders-fixture';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(ORDER_ENTITIES);

describe.skipIf(!ds)('AlipayOrdersService.refundOrder (full refund takes the points back exactly once)', () => {
  let userId: string;

  beforeEach(async () => {
    vi.restoreAllMocks();
    userId = await resetOrdersDb(ds!);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 先让订单真的走一遍付款入账，这样余额和流水都和线上一致
  async function paidOrder(credits = 600, amountCents = 500) {
    const services = buildServices(ds!);
    const order = await insertOrder(ds!, userId, { credits, amountCents });
    expect(await services.orders.settleOrder(order.id, `TRADE-${order.id}`)).toBe(true);
    return { ...services, order };
  }

  it('marks the order refunded, takes its points back and records one refund ledger row', async () => {
    const { orders, credit, order } = await paidOrder(600);

    expect(await orders.refundOrder(order.id)).toBe(true);

    expect(await orderRow(ds!, order.id)).toMatchObject({ status: 4, tradeNo: `TRADE-${order.id}` });
    expect((await credit.getBalance(userId)).balance).toBe(0);
    const rows = await ledger(ds!);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ reason: 'refund', relatedOrderId: order.id, userId });
    expect(Number(rows[1].deltaMilliPoints)).toBe(-600_000);
    expect(Number(rows[1].balanceAfter)).toBe(0);
  });

  it('takes back only this order\'s points and leaves the points of other orders alone', async () => {
    const { orders, credit, order } = await paidOrder(500, 500);
    const other = await insertOrder(ds!, userId, { credits: 1200, amountCents: 1000 });
    await orders.settleOrder(other.id, 'OTHER');

    await orders.refundOrder(order.id);

    expect((await credit.getBalance(userId)).balance).toBe(1200);
    expect((await orderRow(ds!, other.id)).status).toBe(2);
  });

  it('does nothing the second time', async () => {
    const { orders, credit, order } = await paidOrder(600);
    expect(await orders.refundOrder(order.id)).toBe(true);
    expect(await orders.refundOrder(order.id)).toBe(false);
    expect(await orders.refundOrder(order.id)).toBe(false);
    expect((await credit.getBalance(userId)).balance).toBe(0);
    expect(await ledger(ds!)).toHaveLength(2);
  });

  it('takes the points back exactly once when ten refund confirmations run at the same moment', async () => {
    const { orders, credit, order } = await paidOrder(600);
    await credit.topUp(userId, 1000, 'gift_new_user');

    const results = await Promise.all(Array.from({ length: 10 }, () => orders.refundOrder(order.id)));

    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await credit.getBalance(userId)).balance).toBe(1000);
    expect((await ledger(ds!)).filter((r) => r.reason === 'refund')).toHaveLength(1);
  });

  it('takes the points back exactly once when two running instances of the backend confirm the same refund', async () => {
    const a = buildServices(ds!).orders;
    const b = buildServices(ds!).orders;
    const order = await insertOrder(ds!, userId, { credits: 1500, amountCents: 1000 });
    await a.settleOrder(order.id, 'T');

    const results = await Promise.all([a.refundOrder(order.id), b.refundOrder(order.id), a.refundOrder(order.id), b.refundOrder(order.id)]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await buildServices(ds!).credit.getBalance(userId)).balance).toBe(0);
  });

  it('lets the balance go negative when the user has already spent the points, and a later top-up pays that off first', async () => {
    const { orders, credit, order } = await paidOrder(600);
    await ds!.query('UPDATE user_credits SET balance = balance - 400000 WHERE user_id = $1', [userId]); // 已经花掉 400 点

    expect(await orders.refundOrder(order.id)).toBe(true);

    const rows = await ledger(ds!);
    expect(Number(rows[rows.length - 1].balanceAfter)).toBe(-400_000);
    expect(Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [userId]))[0].balance)).toBe(-400_000);

    await credit.topUp(userId, 500, 'gift_new_user');
    expect(Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [userId]))[0].balance)).toBe(100_000);
  });

  it.each([
    ['pending', 1],
    ['closed', 3],
    ['already refunded', 4],
  ])('does not touch a %s order', async (_name, status) => {
    const { orders, credit } = buildServices(ds!);
    await credit.topUp(userId, 700, 'gift_new_user');
    const order = await insertOrder(ds!, userId, { credits: 600, status });

    expect(await orders.refundOrder(order.id)).toBe(false);

    expect((await orderRow(ds!, order.id)).status).toBe(status);
    expect((await credit.getBalance(userId)).balance).toBe(700);
    expect(await ledger(ds!)).toHaveLength(1);
  });

  it('does not touch an order that does not exist or one that was not paid with Alipay', async () => {
    const { orders, credit } = buildServices(ds!);
    await credit.topUp(userId, 700, 'gift_new_user');
    const apple = await insertOrder(ds!, userId, { credits: 600, status: 2, channel: 'apple' });

    expect(await orders.refundOrder('99999')).toBe(false);
    expect(await orders.refundOrder(apple.id)).toBe(false);

    expect((await orderRow(ds!, apple.id)).status).toBe(2);
    expect((await credit.getBalance(userId)).balance).toBe(700);
  });

  it('is all-or-nothing: if taking the points back fails the order stays paid, and a retry then succeeds', async () => {
    const { orders, credit, order } = await paidOrder(600);
    vi.spyOn(credit, 'refund').mockRejectedValueOnce(new Error('ledger write failed'));

    await expect(orders.refundOrder(order.id)).rejects.toThrow('ledger write failed');
    expect((await orderRow(ds!, order.id)).status).toBe(2);
    expect((await credit.getBalance(userId)).balance).toBe(600);
    expect(await ledger(ds!)).toHaveLength(1);

    expect(await orders.refundOrder(order.id)).toBe(true);
    expect((await credit.getBalance(userId)).balance).toBe(0);
  });

  it('keeps each user\'s points separate', async () => {
    const { orders, credit, order } = await paidOrder(600);
    const other = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('b@example.com', 'x') RETURNING id`).then((r) => String(r[0].id));
    const theirs = await insertOrder(ds!, other, { credits: 100, amountCents: 100 });
    await orders.settleOrder(theirs.id, 'T');

    await orders.refundOrder(order.id);

    expect((await credit.getBalance(userId)).balance).toBe(0);
    expect((await credit.getBalance(other)).balance).toBe(100);
  });
});
