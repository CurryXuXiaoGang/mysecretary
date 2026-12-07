import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { CreditPackage } from './entities/credit-package.entity';
import { PurchaseOrder } from './entities/purchase-order.entity';
import { CreditTransaction } from './entities/credit-transaction.entity';
import { UserCredits } from './entities/user-credits.entity';
import { CreditService } from './credit.service';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits]);

describe.skipIf(!ds)('CreditService.topUp', () => {
  const USER = '42';
  let service: CreditService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE credit_transactions, user_credits RESTART IDENTITY CASCADE');
    service = new CreditService(ds!.getRepository(UserCredits), ds!.getRepository(CreditTransaction), ds!);
  });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const balance = async () => (await service.getBalance(USER)).balance;
  const ledger = () => ds!.getRepository(CreditTransaction).find({ order: { createdAt: 'ASC' } });

  it('credits the balance and records one ledger row, on its own when no transaction is given', async () => {
    await service.topUp(USER, 100, 'purchase', '7');
    await service.topUp(USER, 50, 'gift_new_user');

    expect(await balance()).toBe(150);
    const rows = await ledger();
    expect(rows.map((r) => [r.reason, Number(r.deltaMilliPoints), r.relatedOrderId, Number(r.balanceAfter)])).toEqual([
      ['purchase', 100_000, '7', 100_000],
      ['gift_new_user', 50_000, null, 150_000],
    ]);
  });

  it('joins a caller transaction: committed together with the caller', async () => {
    await ds!.transaction(async (em) => {
      await service.topUp(USER, 600, 'purchase', '8', em);
    });
    expect(await balance()).toBe(600);
    expect(await ledger()).toHaveLength(1);
  });

  it('joins a caller transaction: rolled back together with the caller', async () => {
    await expect(
      ds!.transaction(async (em) => {
        await service.topUp(USER, 600, 'purchase', '9', em);
        throw new Error('caller fails after crediting');
      }),
    ).rejects.toThrow('caller fails after crediting');

    expect(await balance()).toBe(0);
    expect(await ledger()).toHaveLength(0);
  });
});
