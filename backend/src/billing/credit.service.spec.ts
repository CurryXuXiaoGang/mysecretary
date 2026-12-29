import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { CreditPackage } from './entities/credit-package.entity';
import { PurchaseOrder } from './entities/purchase-order.entity';
import { CreditTransaction } from './entities/credit-transaction.entity';
import { UserCredits } from './entities/user-credits.entity';
import { CreditService } from './credit.service';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits]);

describe.skipIf(!ds)('CreditService.topUp', () => {
  const USER = '42';
  let service: CreditService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE credit_transactions, user_credits RESTART IDENTITY CASCADE');
    service = new CreditService(ds!.getRepository(UserCredits), ds!.getRepository(CreditTransaction), ds!, testAnalytics());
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

describe.skipIf(!ds)('CreditService 联网搜索扣点', () => {
  const USER = '43';
  let service: CreditService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE credit_transactions, user_credits RESTART IDENTITY CASCADE');
    service = new CreditService(ds!.getRepository(UserCredits), ds!.getRepository(CreditTransaction), ds!, testAnalytics());
  });

  const balance = async () => (await service.getBalance(USER)).balance;
  const ledger = () => ds!.getRepository(CreditTransaction).find({ order: { createdAt: 'ASC' } });

  it('余额充足：扣 15 点，记一条 search 流水（负数、没有 output_tokens）', async () => {
    await service.topUp(USER, 100, 'purchase', '7');

    expect(await service.chargeSearch(USER, 15)).toBe(true);

    expect(await balance()).toBe(85);
    const rows = await ledger();
    expect(rows.map((r) => [r.reason, Number(r.deltaMilliPoints), r.outputTokens, Number(r.balanceAfter)])).toEqual([
      ['purchase', 100_000, null, 100_000],
      ['search', -15_000, null, 85_000],
    ]);
  });

  it('余额刚好等于搜索费：拒绝（要给回复留 1 点），余额和流水都不变', async () => {
    await service.topUp(USER, 15, 'purchase', '7');

    expect(await service.chargeSearch(USER, 15)).toBe(false);

    expect(await balance()).toBe(15);
    expect(await ledger()).toHaveLength(1);
  });

  it('余额比搜索费多 1 点：成功，剩 1 点', async () => {
    await service.topUp(USER, 16, 'purchase', '7');

    expect(await service.chargeSearch(USER, 15)).toBe(true);

    expect(await balance()).toBe(1);
  });

  it('没有账户的用户：拒绝', async () => {
    expect(await service.chargeSearch('999', 15)).toBe(false);
  });

  it('余额 20 点、同一时刻两次快档搜索：只成功一次，余额 5 点', async () => {
    await service.topUp(USER, 20, 'purchase', '7');

    const results = await Promise.all([service.chargeSearch(USER, 15), service.chargeSearch(USER, 15)]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await balance()).toBe(5);
    expect((await ledger()).filter((r) => r.reason === 'search')).toHaveLength(1);
  });

  it('搜索失败退回：余额恢复，新增一条 search_refund，原来的 search 流水不动', async () => {
    await service.topUp(USER, 100, 'purchase', '7');
    await service.chargeSearch(USER, 15);

    await service.refundSearch(USER, 15);

    expect(await balance()).toBe(100);
    const rows = await ledger();
    expect(rows.map((r) => [r.reason, Number(r.deltaMilliPoints)])).toEqual([
      ['purchase', 100_000],
      ['search', -15_000],
      ['search_refund', 15_000],
    ]);
  });
});

afterAll(async () => {
  await destroyTestDataSource(ds);
});
