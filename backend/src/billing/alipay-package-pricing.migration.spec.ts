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

const PRICING = readFileSync(join(__dirname, '../../migrations/2026-12-02-alipay-package-pricing.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits]);

const NEW = [
  { code: 'starter', name: '入门包', credit_count: 100, price_android_cents: 100, price_ios_cents: 100, sort_order: 1 },
  { code: 'standard', name: '标准包', credit_count: 1200, price_android_cents: 1000, price_ios_cents: 1000, sort_order: 2 },
  { code: 'premium', name: '高级包', credit_count: 3000, price_android_cents: 2500, price_ios_cents: 2500, sort_order: 3 },
  { code: 'professional', name: '专业包', credit_count: 5000, price_android_cents: 4000, price_ios_cents: 4000, sort_order: 4 },
];

describe.skipIf(!ds)('2026-12-02-alipay-package-pricing.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 生产库现在的样子：2026-12-01 迁移灌入的旧价格
  beforeEach(async () => {
    await ds!.query('TRUNCATE credit_transactions, purchase_orders, credit_packages, users RESTART IDENTITY CASCADE');
    await ds!.query(`
      INSERT INTO credit_packages (code, name, credit_count, billing_type, validity_days, price_ios_cents, price_android_cents, ios_product_id, is_active, sort_order)
      VALUES ('starter', '入门包', 100, 2, NULL, 100, 100, NULL, true, 1),
             ('standard', '标准包', 600, 2, NULL, 500, 500, NULL, true, 2),
             ('premium', '高级包', 1500, 2, NULL, 1000, 1000, NULL, true, 3),
             ('professional', '专业包', 4000, 2, NULL, 2000, 2000, NULL, true, 4)`);
  });

  const packages = () =>
    ds!.query('SELECT code, name, credit_count, price_android_cents, price_ios_cents, sort_order FROM credit_packages ORDER BY sort_order');

  it('moves the four existing packages to the new points and prices', async () => {
    await ds!.query(PRICING);
    expect(await packages()).toEqual(NEW);
  });

  it('moves only the starter package from 5 yuan / 500 points to 1 yuan / 100 points', async () => {
    await ds!.query('TRUNCATE credit_packages RESTART IDENTITY CASCADE');
    await ds!.query(`
      INSERT INTO credit_packages (code, name, credit_count, billing_type, validity_days, price_ios_cents, price_android_cents, ios_product_id, is_active, sort_order)
      VALUES ('starter', '入门包', 500, 2, NULL, 500, 500, NULL, true, 1),
             ('standard', '标准包', 1200, 2, NULL, 1000, 1000, NULL, true, 2),
             ('premium', '高级包', 3000, 2, NULL, 2500, 2500, NULL, true, 3),
             ('professional', '专业包', 5000, 2, NULL, 4000, 4000, NULL, true, 4)`);

    await ds!.query(PRICING);

    expect(await packages()).toEqual(NEW);
  });

  it('creates the packages when they are missing (a fresh database)', async () => {
    await ds!.query('TRUNCATE credit_packages RESTART IDENTITY CASCADE');
    await ds!.query(PRICING);
    expect(await packages()).toEqual(NEW);
    expect(await ds!.query('SELECT DISTINCT billing_type, is_active FROM credit_packages')).toEqual([{ billing_type: 2, is_active: true }]);
  });

  it('can be run twice with the same result', async () => {
    await ds!.query(PRICING);
    await ds!.query(PRICING);
    expect(await packages()).toEqual(NEW);
    expect(await ds!.query('SELECT count(*)::int AS n FROM credit_packages')).toEqual([{ n: 4 }]);
  });

  it('does not put a package you switched off back on sale', async () => {
    await ds!.query(`UPDATE credit_packages SET is_active = false WHERE code = 'starter'`);
    await ds!.query(PRICING);
    expect(await ds!.query(`SELECT code, is_active FROM credit_packages WHERE code = 'starter'`)).toEqual([{ code: 'starter', is_active: false }]);
  });

  it('leaves existing orders with the amount and points they were bought at', async () => {
    const [{ id: userId }] = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('a@example.com', 'x') RETURNING id`);
    const [{ id: packageId }] = await ds!.query(`SELECT id FROM credit_packages WHERE code = 'standard'`);
    await ds!.query(
      `INSERT INTO purchase_orders (user_id, package_id, platform, channel_order_id, idempotency_key, status, amount_cents, credit_count)
       VALUES ($1, $2, 'android', 'old-1', 'old-1', 2, 500, 600)`,
      [userId, packageId],
    );

    await ds!.query(PRICING);

    expect(await ds!.query(`SELECT amount_cents, credit_count FROM purchase_orders WHERE channel_order_id = 'old-1'`)).toEqual([
      { amount_cents: 500, credit_count: 600 },
    ]);
  });
});
