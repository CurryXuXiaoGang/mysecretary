import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { CreditPackage } from './entities/credit-package.entity';
import { PurchaseOrder } from './entities/purchase-order.entity';
import { CreditTransaction } from './entities/credit-transaction.entity';
import { UserCredits } from './entities/user-credits.entity';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-01-alipay-orders.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits]);

describe.skipIf(!ds)('2026-12-01-alipay-orders.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 把 synchronize 建出的新结构退回成生产库现在的样子（迁移之前）
  beforeEach(async () => {
    await ds!.query('TRUNCATE credit_transactions, purchase_orders, credit_packages, users RESTART IDENTITY CASCADE');
    await ds!.query('DROP INDEX IF EXISTS uq_credit_tx_purchase_order');
    await ds!.query('DROP INDEX IF EXISTS uq_purchase_orders_trade_no');
    await ds!.query(`
      ALTER TABLE purchase_orders
        DROP COLUMN IF EXISTS channel, DROP COLUMN IF EXISTS trade_no,
        DROP COLUMN IF EXISTS paid_at, DROP COLUMN IF EXISTS expires_at`);
    await ds!.query('ALTER TABLE purchase_orders ALTER COLUMN package_id SET NOT NULL');
  });

  const columns = async () =>
    (await ds!.query(`SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'purchase_orders'`)) as {
      column_name: string;
      is_nullable: string;
    }[];
  const indexes = async () =>
    ((await ds!.query(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`)) as { indexname: string }[]).map((r) => r.indexname);

  it('starts from the pre-migration shape (sanity check of the test setup)', async () => {
    const cols = await columns();
    expect(cols.map((c) => c.column_name)).not.toContain('channel');
    expect(cols.find((c) => c.column_name === 'package_id')?.is_nullable).toBe('NO');
  });

  it('adds the columns, relaxes package_id, creates the indexes and seeds the four packages', async () => {
    await ds!.query(SQL);

    const cols = await columns();
    for (const name of ['channel', 'trade_no', 'paid_at', 'expires_at']) expect(cols.map((c) => c.column_name)).toContain(name);
    expect(cols.find((c) => c.column_name === 'package_id')?.is_nullable).toBe('YES');
    expect(await indexes()).toEqual(expect.arrayContaining(['uq_purchase_orders_trade_no', 'uq_credit_tx_purchase_order']));

    const packages = await ds!.query(
      'SELECT code, name, credit_count, price_android_cents, billing_type, validity_days, is_active FROM credit_packages ORDER BY sort_order',
    );
    expect(packages).toEqual([
      { code: 'starter', name: '入门包', credit_count: 100, price_android_cents: 100, billing_type: 2, validity_days: null, is_active: true },
      { code: 'standard', name: '标准包', credit_count: 600, price_android_cents: 500, billing_type: 2, validity_days: null, is_active: true },
      { code: 'premium', name: '高级包', credit_count: 1500, price_android_cents: 1000, billing_type: 2, validity_days: null, is_active: true },
      { code: 'professional', name: '专业包', credit_count: 4000, price_android_cents: 2000, billing_type: 2, validity_days: null, is_active: true },
    ]);
  });

  it('can be run twice: the second run changes nothing and keeps manual edits to the packages', async () => {
    await ds!.query(SQL);
    await ds!.query(`UPDATE credit_packages SET name = '标准包（改过）', is_active = false WHERE code = 'standard'`);
    const before = await ds!.query('SELECT * FROM credit_packages ORDER BY id');

    await ds!.query(SQL);

    expect(await ds!.query('SELECT * FROM credit_packages ORDER BY id')).toEqual(before);
    expect((await columns()).filter((c) => c.column_name === 'channel')).toHaveLength(1);
  });

  it('keeps existing orders and marks them as Apple IAP', async () => {
    const [{ id: userId }] = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('a@example.com', 'x') RETURNING id`);
    const [{ id: packageId }] = await ds!.query(
      `INSERT INTO credit_packages (code, name, credit_count, billing_type, price_ios_cents, price_android_cents) VALUES ('old', 'old', 100, 2, 100, 100) RETURNING id`,
    );
    await ds!.query(
      `INSERT INTO purchase_orders (user_id, package_id, platform, idempotency_key, status, amount_cents, credit_count) VALUES ($1, $2, 'ios', 'iap:1', 2, 100, 100)`,
      [userId, packageId],
    );

    await ds!.query(SQL);

    const rows = await ds!.query('SELECT channel, status, trade_no, paid_at FROM purchase_orders');
    expect(rows).toEqual([{ channel: 'apple_iap', status: 2, trade_no: null, paid_at: null }]);
  });

  it('after the migration an order without a package can be stored and a second purchase ledger row for the same order is refused', async () => {
    await ds!.query(SQL);
    const [{ id: userId }] = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('b@example.com', 'x') RETURNING id`);
    const [{ id: orderId }] = await ds!.query(
      `INSERT INTO purchase_orders (user_id, platform, channel, idempotency_key, amount_cents, credit_count) VALUES ($1, 'android', 'alipay', 'ap1', 1000, 1000) RETURNING id`,
      [userId],
    );
    const ledger = () =>
      ds!.query(`INSERT INTO credit_transactions (user_id, delta_milli_points, reason, related_order_id, balance_after) VALUES ($1, 1000, 'purchase', $2, 1000)`, [
        String(userId),
        String(orderId),
      ]);
    await ledger();
    await expect(ledger()).rejects.toThrow(/unique|duplicate/i);
  });
});
