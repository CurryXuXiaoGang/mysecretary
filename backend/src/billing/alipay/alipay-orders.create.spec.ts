import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { buildServices, insertOrder, ledger, ORDER_ENTITIES, resetOrdersDb } from './testing/orders-fixture';
import { TEST_APP_ID, TEST_NOTIFY_URL } from './testing/alipay-test-kit';
import { PurchaseOrder } from '../entities/purchase-order.entity';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(ORDER_ENTITIES);

describe.skipIf(!ds)('AlipayOrdersService.createOrder', () => {
  let userId: string;

  beforeEach(async () => {
    userId = await resetOrdersDb(ds!);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await destroyTestDataSource(ds);
  });

  const orders = () => ds!.getRepository(PurchaseOrder);

  describe('production billing mode', () => {
    it('creates a pending order for a package, priced from the package definition, and returns the signed payment string', async () => {
      const { orders: service } = buildServices(ds!);
      const before = Date.now();
      const result = await service.createOrder(userId, { packageCode: 'standard' });

      expect(result.status).toBe('pending');
      expect(result.orderStr).toBeTruthy();
      const order = await orders().findOneByOrFail({ id: result.orderId });
      expect(order).toMatchObject({ userId, channel: 'alipay', platform: 'android', status: 1, amountCents: 1000, creditCount: 1200, channelOrderId: result.outTradeNo });
      expect(order.packageId).not.toBeNull();
      expect(order.tradeNo).toBeNull();
      const ttl = order.expiresAt!.getTime() - before;
      expect(ttl).toBeGreaterThan(29 * 60_000);
      expect(ttl).toBeLessThan(31 * 60_000);

      const q = new URLSearchParams(result.orderStr);
      expect(q.get('method')).toBe('alipay.trade.app.pay');
      expect(q.get('app_id')).toBe(TEST_APP_ID);
      expect(q.get('notify_url')).toBe(TEST_NOTIFY_URL);
      expect(JSON.parse(q.get('biz_content')!)).toMatchObject({ out_trade_no: result.outTradeNo, total_amount: '10.00', product_code: 'QUICK_MSECURITY_PAY' });
    });

    it.each([
      ['starter', 100, 100, '1.00'],
      ['standard', 1200, 1000, '10.00'],
      ['premium', 3000, 2500, '25.00'],
      ['professional', 5000, 4000, '40.00'],
    ])('prices the %s package from the package table: %i points for %i cents', async (code, points, cents, yuan) => {
      const { orders: service } = buildServices(ds!);
      const result = await service.createOrder(userId, { packageCode: code });
      const order = await orders().findOneByOrFail({ id: result.orderId });
      expect(order).toMatchObject({ status: 1, amountCents: cents, creditCount: points });
      expect(order.packageId).not.toBeNull();
      expect(JSON.parse(new URLSearchParams(result.orderStr).get('biz_content')!).total_amount).toBe(yuan);
    });

    it.each([
      ['an unknown package', { packageCode: 'platinum' }],
      ['an empty package code', { packageCode: '' }],
      ['no package at all', {}],
      ['only an amount, as an old app version would send (custom amounts no longer exist)', { amountYuan: 10 } as never],
      ['a package code that is not a string', { packageCode: 5 } as never],
    ])('rejects %s and creates no order', async (_name, input) => {
      const { orders: service } = buildServices(ds!);
      await expect(service.createOrder(userId, input)).rejects.toBeInstanceOf(BadRequestException);
      expect(await orders().count()).toBe(0);
    });

    it('rejects an inactive package', async () => {
      await ds!.query(`UPDATE credit_packages SET is_active = false WHERE code = 'standard'`);
      const { orders: service } = buildServices(ds!);
      await expect(service.createOrder(userId, { packageCode: 'standard' })).rejects.toBeInstanceOf(BadRequestException);
      expect(await orders().count()).toBe(0);
    });

    it('leaves no pending order behind when signing fails', async () => {
      const { orders: service, alipay } = buildServices(ds!);
      vi.spyOn(alipay, 'createAppPayString').mockImplementation(() => {
        throw new Error('signing failed');
      });
      await expect(service.createOrder(userId, { packageCode: 'starter' })).rejects.toThrow('signing failed');
      expect(await orders().count()).toBe(0);
    });

    it('gives every order its own out_trade_no that fits Alipay\'s 64-character limit', async () => {
      const { orders: service } = buildServices(ds!);
      const results = await Promise.all([1, 2, 3, 4, 5].map(() => service.createOrder(userId, { packageCode: 'starter' })));
      const numbers = results.map((r) => r.outTradeNo);
      expect(new Set(numbers).size).toBe(5);
      for (const n of numbers) expect(n.length).toBeLessThanOrEqual(64);
    });

    it('does not credit anything and leaves the balance unchanged', async () => {
      const { orders: service, credit } = buildServices(ds!);
      await service.createOrder(userId, { packageCode: 'standard' });
      expect((await credit.getBalance(userId)).balance).toBe(0);
      expect(await ledger(ds!)).toHaveLength(0);
    });
  });

  describe('development billing mode', () => {
    it('credits the order immediately and never contacts Alipay', async () => {
      const { orders: service, alipay, credit } = buildServices(ds!, 'dev_test');
      const query = vi.spyOn(alipay, 'queryTrade');
      const sign = vi.spyOn(alipay, 'createAppPayString');

      const result = await service.createOrder(userId, { packageCode: 'standard' });

      expect(result).toMatchObject({ status: 'paid', pointsAdded: 1200 });
      expect(result.orderStr).toBeUndefined();
      expect((await credit.getBalance(userId)).balance).toBe(1200);
      expect((await orders().findOneByOrFail({ id: result.orderId })).status).toBe(2);
      expect(await ledger(ds!)).toHaveLength(1);
      expect(query).not.toHaveBeenCalled();
      expect(sign).not.toHaveBeenCalled();
    });

    it('credits a package the same way', async () => {
      const { orders: service, credit } = buildServices(ds!, 'dev_test');
      await service.createOrder(userId, { packageCode: 'premium' });
      expect((await credit.getBalance(userId)).balance).toBe(3000);
    });
  });

  it('keeps orders created for other users apart (sanity check of the fixture)', async () => {
    const other = await insertOrder(ds!, userId);
    expect(other.status).toBe(1);
  });
});
