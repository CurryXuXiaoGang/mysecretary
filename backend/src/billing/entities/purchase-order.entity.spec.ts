import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { User } from '../../users/entities/user.entity';
import { CreditPackage } from './credit-package.entity';
import { PurchaseOrder } from './purchase-order.entity';
import { CreditTransaction } from './credit-transaction.entity';
import { UserCredits } from './user-credits.entity';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits]);

describe.skipIf(!ds)('purchase order and ledger schema', () => {
  let userId: string;

  beforeEach(async () => {
    await ds!.query('TRUNCATE credit_transactions, purchase_orders, credit_packages, users RESTART IDENTITY CASCADE');
    const rows = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('a@example.com', 'x') RETURNING id`);
    userId = String(rows[0].id);
  });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const orders = () => ds!.getRepository(PurchaseOrder);
  const txs = () => ds!.getRepository(CreditTransaction);

  it('stores a custom-amount order that has no package', async () => {
    const saved = await orders().save(
      orders().create({
        userId,
        platform: 'android',
        channel: 'alipay',
        channelOrderId: 'ap1',
        idempotencyKey: 'ap1',
        amountCents: 1000,
        creditCount: 1000,
      }),
    );
    const found = await orders().findOneByOrFail({ id: saved.id });
    expect(found.packageId).toBeNull();
    expect(found.status).toBe(1);
    expect(found.tradeNo).toBeNull();
    expect(found.paidAt).toBeNull();
    expect(found.expiresAt).toBeNull();
  });

  it('defaults the channel to apple_iap so existing Apple orders keep their meaning', async () => {
    const saved = await orders().save(
      orders().create({ userId, platform: 'ios', idempotencyKey: 'iap:1', amountCents: 600, creditCount: 600 }),
    );
    expect((await orders().findOneByOrFail({ id: saved.id })).channel).toBe('apple_iap');
  });

  it('refuses two orders with the same Alipay trade number but allows many without one', async () => {
    const make = (key: string, tradeNo: string | null) =>
      orders().save(orders().create({ userId, platform: 'android', channel: 'alipay', idempotencyKey: key, tradeNo, amountCents: 100, creditCount: 100 }));

    await make('k1', null);
    await make('k2', null);
    await make('k3', '2026120122001400001');
    await expect(make('k4', '2026120122001400001')).rejects.toThrow(/unique|duplicate/i);
  });

  it('allows at most one purchase ledger row per order, but any number of other rows', async () => {
    const order = await orders().save(
      orders().create({ userId, platform: 'android', channel: 'alipay', idempotencyKey: 'ap2', amountCents: 500, creditCount: 500 }),
    );
    const row = (reason: string, relatedOrderId: string | null) =>
      txs().save(txs().create({ userId, deltaMilliPoints: 1000, reason, relatedOrderId: relatedOrderId as string, balanceAfter: 1000 }));

    await row('purchase', order.id);
    await expect(row('purchase', order.id)).rejects.toThrow(/unique|duplicate/i);

    await row('gift_new_user', null);
    await row('gift_new_user', null);
    await row('consume', order.id);
    expect(await txs().count()).toBe(4);
  });
});
