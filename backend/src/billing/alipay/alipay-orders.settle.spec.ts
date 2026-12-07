import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { buildServices, insertOrder, ledger, ORDER_ENTITIES, orderRow, resetOrdersDb } from './testing/orders-fixture';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(ORDER_ENTITIES);

describe.skipIf(!ds)('AlipayOrdersService.settleOrder (exactly-once crediting)', () => {
  let userId: string;

  beforeEach(async () => {
    vi.restoreAllMocks();
    userId = await resetOrdersDb(ds!);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('marks a pending order paid and credits its points once, with the trade number, the time and one purchase ledger row', async () => {
    const { orders, credit } = buildServices(ds!);
    const order = await insertOrder(ds!, userId, { credits: 600 });

    expect(await orders.settleOrder(order.id, 'TRADE-1')).toBe(true);

    const after = await orderRow(ds!, order.id);
    expect(after).toMatchObject({ status: 2, tradeNo: 'TRADE-1' });
    expect(after.paidAt).toBeInstanceOf(Date);
    expect((await credit.getBalance(userId)).balance).toBe(600);
    const rows = await ledger(ds!);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reason: 'purchase', relatedOrderId: order.id, userId });
    expect(Number(rows[0].deltaMilliPoints)).toBe(600_000);
    expect(Number(rows[0].balanceAfter)).toBe(600_000);
  });

  it('does nothing the second time', async () => {
    const { orders, credit } = buildServices(ds!);
    const order = await insertOrder(ds!, userId, { credits: 600 });
    expect(await orders.settleOrder(order.id, 'TRADE-1')).toBe(true);
    expect(await orders.settleOrder(order.id, 'TRADE-1')).toBe(false);
    expect(await orders.settleOrder(order.id, 'OTHER')).toBe(false);
    expect((await credit.getBalance(userId)).balance).toBe(600);
    expect(await ledger(ds!)).toHaveLength(1);
    expect((await orderRow(ds!, order.id)).tradeNo).toBe('TRADE-1');
  });

  it('credits exactly once when ten confirmations of the same order run at the same moment', async () => {
    const { orders, credit } = buildServices(ds!);
    const order = await insertOrder(ds!, userId, { credits: 600 });

    const results = await Promise.all(Array.from({ length: 10 }, () => orders.settleOrder(order.id, 'TRADE-1')));

    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await credit.getBalance(userId)).balance).toBe(600);
    expect(await ledger(ds!)).toHaveLength(1);
  });

  it('credits exactly once when two running instances of the backend (as during a rolling release) confirm the same order', async () => {
    const a = buildServices(ds!).orders;
    const b = buildServices(ds!).orders;
    const order = await insertOrder(ds!, userId, { credits: 1500, amountCents: 1000 });

    const results = await Promise.all([a.settleOrder(order.id, 'T'), b.settleOrder(order.id, 'T'), a.settleOrder(order.id, 'T'), b.settleOrder(order.id, 'T')]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await buildServices(ds!).credit.getBalance(userId)).balance).toBe(1500);
    expect(await ledger(ds!)).toHaveLength(1);
  });

  it('credits an order that was closed locally when Alipay later confirms the payment', async () => {
    const { orders, credit } = buildServices(ds!);
    const order = await insertOrder(ds!, userId, { credits: 100, amountCents: 100, status: 3 });
    expect(await orders.settleOrder(order.id, 'LATE')).toBe(true);
    expect((await orderRow(ds!, order.id)).status).toBe(2);
    expect((await credit.getBalance(userId)).balance).toBe(100);
  });

  it('never credits a refunded order or an order that does not exist', async () => {
    const { orders, credit } = buildServices(ds!);
    const refunded = await insertOrder(ds!, userId, { status: 4 });
    expect(await orders.settleOrder(refunded.id, 'T')).toBe(false);
    expect(await orders.settleOrder('99999', 'T')).toBe(false);
    expect((await orderRow(ds!, refunded.id)).status).toBe(4);
    expect((await credit.getBalance(userId)).balance).toBe(0);
  });

  it('is all-or-nothing: if crediting fails the order stays pending, and a retry then succeeds', async () => {
    const { orders, credit } = buildServices(ds!);
    const order = await insertOrder(ds!, userId, { credits: 600 });
    vi.spyOn(credit, 'topUp').mockRejectedValueOnce(new Error('ledger write failed'));

    await expect(orders.settleOrder(order.id, 'TRADE-1')).rejects.toThrow('ledger write failed');
    expect(await orderRow(ds!, order.id)).toMatchObject({ status: 1, tradeNo: null, paidAt: null });
    expect((await credit.getBalance(userId)).balance).toBe(0);

    expect(await orders.settleOrder(order.id, 'TRADE-1')).toBe(true);
    expect((await credit.getBalance(userId)).balance).toBe(600);
  });

  it('refuses to reuse an Alipay trade number for a second order, leaving that order pending and uncredited', async () => {
    const { orders, credit } = buildServices(ds!);
    const first = await insertOrder(ds!, userId, { credits: 100, amountCents: 100 });
    const second = await insertOrder(ds!, userId, { credits: 100, amountCents: 100 });
    expect(await orders.settleOrder(first.id, 'SAME')).toBe(true);

    await expect(orders.settleOrder(second.id, 'SAME')).rejects.toThrow(/unique|duplicate/i);

    expect((await orderRow(ds!, second.id)).status).toBe(1);
    expect((await credit.getBalance(userId)).balance).toBe(100);
  });

  it('adds up the points of different orders of the same user', async () => {
    const { orders, credit } = buildServices(ds!);
    const a = await insertOrder(ds!, userId, { credits: 600 });
    const b = await insertOrder(ds!, userId, { credits: 1000, amountCents: 1000 });
    await Promise.all([orders.settleOrder(a.id, 'A'), orders.settleOrder(b.id, 'B')]);
    expect((await credit.getBalance(userId)).balance).toBe(1600);
    expect(await ledger(ds!)).toHaveLength(2);
  });

  it('keeps each user\'s points separate', async () => {
    const { orders, credit } = buildServices(ds!);
    const other = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('b@example.com', 'x') RETURNING id`).then((r) => String(r[0].id));
    const mine = await insertOrder(ds!, userId, { credits: 600 });
    const theirs = await insertOrder(ds!, other, { credits: 100, amountCents: 100 });
    await orders.settleOrder(mine.id, 'M');
    await orders.settleOrder(theirs.id, 'T');
    expect((await credit.getBalance(userId)).balance).toBe(600);
    expect((await credit.getBalance(other)).balance).toBe(100);
  });
});
