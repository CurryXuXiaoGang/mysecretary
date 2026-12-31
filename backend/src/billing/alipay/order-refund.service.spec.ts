import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { ConflictException, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { buildServices, insertOrder, ledger, ORDER_ENTITIES, orderRow, resetOrdersDb } from './testing/orders-fixture';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(ORDER_ENTITIES);

describe.skipIf(!ds)('OrderRefundService（整笔一点没用才能退，先扣点数再退钱）', () => {
  let userId: string;
  let svc: ReturnType<typeof buildServices>;

  beforeEach(async () => {
    vi.restoreAllMocks();
    userId = await resetOrdersDb(ds!);
    svc = buildServices(ds!);
    vi.spyOn(svc.alipay, 'refundTrade').mockResolvedValue({ result: 'success' });
    vi.spyOn(svc.alipay, 'queryRefund').mockResolvedValue('not_found');
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const giveGift = () => svc.credit.topUp(userId, 50, 'gift_new_user');
  const spend = (points: number) => svc.credit.consume(userId, points * 4500, 'chat');
  const balance = async (id = userId) => Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [id]))[0]?.balance ?? 0);
  const refundCalls = () => (svc.alipay.refundTrade as unknown as { mock: { calls: unknown[][] } }).mock.calls;

  // 一笔已经入账的支付宝订单，付款时间用 SQL 往前挪
  async function paid(credits: number, amountCents: number, when = 'now()', over: { user?: string; channel?: string; packageCode?: string } = {}) {
    const user = over.user ?? userId;
    const order = await insertOrder(ds!, user, { credits, amountCents, channel: over.channel });
    await svc.orders.settleOrder(order.id, `TRADE-${order.id}`);
    await ds!.query(`UPDATE purchase_orders SET paid_at = ${when} WHERE id = $1`, [order.id]);
    return order;
  }
  const ago = (interval: string) => `now() - interval '${interval}'`;

  describe('联网搜索消耗点数', () => {
    it('只做搜索也算已使用：赠送 50 点之后 4 次快档搜索（60 点）让入门包不能退', async () => {
      await giveGift();
      const order = await paid(100, 100);
      for (let i = 0; i < 4; i++) expect(await svc.credit.chargeSearch(userId, 15)).toBe(true);

      const [record] = await svc.refunds.listRecords(userId);

      expect(record.orderId).toBe(String(order.id));
      expect(record.refundable).toBe(false);
      expect(record.reason).toBe('used');
    });

    it('搜索失败退回的点数不算消耗：扣了又退，订单仍然一点没用', async () => {
      await giveGift();
      await paid(100, 100);
      for (let i = 0; i < 4; i++) {
        expect(await svc.credit.chargeSearch(userId, 15)).toBe(true);
      }
      for (let i = 0; i < 4; i++) {
        await svc.credit.refundSearch(userId, 15);
      }

      const [record] = await svc.refunds.listRecords(userId);

      expect(record.refundable).toBe(true);
      expect(record.reason).toBeNull();
    });
  });

  describe('listRecords（最近 10 条充值记录）', () => {
    it('只列已付款、退款中、已退款的支付宝订单，最近付款的在前，最多 10 条', async () => {
      for (let i = 0; i < 12; i++) await paid(100, 100, ago(`${12 - i} days`));
      await insertOrder(ds!, userId, { status: 1 });
      await insertOrder(ds!, userId, { status: 3 });
      await insertOrder(ds!, userId, { status: 2, channel: 'apple_iap' });

      const records = await svc.refunds.listRecords(userId);

      expect(records).toHaveLength(10);
      const times = records.map((r) => new Date(r.paidAt!).getTime());
      expect(times).toEqual([...times].sort((a, b) => b - a));
    });

    it('已退款和退款中的记录也出现，并带着状态', async () => {
      const a = await paid(100, 100, ago('3 days'));
      const b = await paid(100, 100, ago('2 days'));
      await ds!.query('UPDATE purchase_orders SET status = 4 WHERE id = $1', [a.id]);
      await ds!.query('UPDATE purchase_orders SET status = 5 WHERE id = $1', [b.id]);

      const byId = new Map((await svc.refunds.listRecords(userId)).map((r) => [r.orderId, r]));

      expect(byId.get(a.id)).toMatchObject({ status: 'refunded', refundable: false, reason: 'refunded' });
      expect(byId.get(b.id)).toMatchObject({ status: 'refunding', refundable: false, reason: 'refunding' });
    });

    it('每条记录带金额、点数、付款时间、套餐名（没有套餐显示「充值」）和退款判定', async () => {
      await giveGift();
      const order = await paid(500, 500, ago('1 day'));

      const [rec] = await svc.refunds.listRecords(userId);

      expect(rec).toMatchObject({ orderId: order.id, packageName: '充值', amountCents: 500, points: 500, status: 'paid', refundable: true, reason: null });
      expect(new Date(rec.paidAt!).getTime()).toBeLessThan(Date.now());
      expect(new Date(rec.refundDeadline).getTime()).toBeGreaterThan(Date.now());
    });

    it('有套餐的订单显示套餐名', async () => {
      const pkg = (await ds!.query(`SELECT id FROM credit_packages WHERE code = 'standard'`))[0].id;
      const order = await paid(1200, 1000);
      await ds!.query('UPDATE purchase_orders SET package_id = $1 WHERE id = $2', [pkg, order.id]);
      expect((await svc.refunds.listRecords(userId))[0].packageName).toBe('标准包');
    });

    it('服务端判定能不能退：用掉赠送之外的点数后，最早的一笔不能退，更晚的一笔仍然可以', async () => {
      await giveGift();
      const first = await paid(500, 500, ago('5 days'));
      const second = await paid(1200, 1000, ago('1 day'));
      await spend(60);

      const byId = new Map((await svc.refunds.listRecords(userId)).map((r) => [r.orderId, r]));

      expect(byId.get(first.id)).toMatchObject({ refundable: false, reason: 'used' });
      expect(byId.get(second.id)).toMatchObject({ refundable: true, reason: null });
    });

    it('超过两个月的订单不能退，原因是已超过期限', async () => {
      await paid(500, 500, ago('3 months'));
      expect((await svc.refunds.listRecords(userId))[0]).toMatchObject({ refundable: false, reason: 'expired' });
    });

    it('两个月的期限按日历月算：付款 45 天的还能退，两个月零一天的不能退', async () => {
      const recent = await paid(500, 500, ago('45 days'));
      const old = await paid(500, 500, ago('2 months 1 day'));

      const byId = new Map((await svc.refunds.listRecords(userId)).map((r) => [r.orderId, r]));

      expect(byId.get(recent.id)).toMatchObject({ refundable: true, reason: null });
      expect(byId.get(old.id)).toMatchObject({ refundable: false, reason: 'expired' });
    });

    it('只列自己的订单', async () => {
      const other = String((await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id);
      await paid(500, 500, 'now()', { user: other });
      expect(await svc.refunds.listRecords(userId)).toEqual([]);
    });

    it('没有任何已付款订单时返回空列表', async () => {
      expect(await svc.refunds.listRecords(userId)).toEqual([]);
    });
  });

  describe('requestRefund（申请退款）', () => {
    it('成功：订单变已退款，该订单的点数从余额扣掉，记一条退款流水，向支付宝发一次全额退款（请求号固定）', async () => {
      await giveGift();
      const order = await paid(500, 500, ago('1 day'));

      const result = await svc.refunds.requestRefund(userId, order.id);

      expect(result).toEqual({ status: 'refunded', amountCents: 500, points: 500 });
      expect((await orderRow(ds!, order.id)).status).toBe(4);
      expect(await balance()).toBe(50_000); // 只剩赠送的 50 点
      const refunds = (await ledger(ds!)).filter((r) => r.reason === 'refund');
      expect(refunds).toHaveLength(1);
      expect(Number(refunds[0].deltaMilliPoints)).toBe(-500_000);
      expect(refunds[0].relatedOrderId).toBe(order.id);
      expect(refundCalls()).toEqual([[{ outTradeNo: order.channelOrderId, amountCents: 500, outRequestNo: `rf-${order.id}`, reason: '用户申请退款' }, 'android']]);
    });

    it.each([
      ['已使用', 'used'],
      ['已超过期限', 'expired'],
      ['已退款', 'refunded'],
      ['退款中', 'refunding'],
    ])('不符合资格（%s）：拒绝并说明原因，不动订单、余额和流水，也不调支付宝', async (_name, reason) => {
      await giveGift();
      let order;
      if (reason === 'used') {
        order = await paid(500, 500, ago('1 day'));
        await spend(60);
      } else if (reason === 'expired') {
        order = await paid(500, 500, ago('3 months'));
      } else {
        order = await paid(500, 500, ago('1 day'));
        await ds!.query('UPDATE purchase_orders SET status = $2 WHERE id = $1', [order.id, reason === 'refunded' ? 4 : 5]);
      }
      const before = { status: (await orderRow(ds!, order.id)).status, balance: await balance(), rows: (await ledger(ds!)).length };

      const err = await svc.refunds.requestRefund(userId, order.id).catch((e) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect((err.getResponse() as { reason: string }).reason).toBe(reason);
      expect({ status: (await orderRow(ds!, order.id)).status, balance: await balance(), rows: (await ledger(ds!)).length }).toEqual(before);
      expect(refundCalls()).toHaveLength(0);
    });

    it('未付款、已关闭、苹果内购的订单不能自助退款', async () => {
      for (const over of [{ status: 1 }, { status: 3 }, { status: 2, channel: 'apple_iap' }]) {
        const order = await insertOrder(ds!, userId, over);
        await expect(svc.refunds.requestRefund(userId, order.id)).rejects.toBeInstanceOf(ConflictException);
      }
      expect(refundCalls()).toHaveLength(0);
    });

    it('别人的订单、不存在的订单、不是数字的订单号：都当作不存在', async () => {
      const other = String((await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id);
      const theirs = await paid(500, 500, 'now()', { user: other });
      const before = await balance(other);

      await expect(svc.refunds.requestRefund(userId, theirs.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(svc.refunds.requestRefund(userId, '99999')).rejects.toBeInstanceOf(NotFoundException);
      await expect(svc.refunds.requestRefund(userId, 'abc')).rejects.toBeInstanceOf(NotFoundException);

      expect((await orderRow(ds!, theirs.id)).status).toBe(2);
      expect(await balance(other)).toBe(before);
      expect(refundCalls()).toHaveLength(0);
    });

    it('支付宝明确拒绝（比如商家余额不足）：点数加回、订单恢复已付款、有冲回流水，写 ALIPAY_REFUND_FAILED，用户可以稍后重试', async () => {
      const order = await paid(500, 500, ago('1 day'));
      vi.spyOn(svc.alipay, 'refundTrade').mockResolvedValueOnce({ result: 'rejected', subCode: 'ACQ.SELLER_BALANCE_NOT_ENOUGH' });
      const lines: string[] = [];
      vi.spyOn(Logger.prototype, 'error').mockImplementation((msg: unknown) => void lines.push(String(msg)));

      await expect(svc.refunds.requestRefund(userId, order.id)).rejects.toBeInstanceOf(ServiceUnavailableException);

      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect(await balance()).toBe(500_000);
      expect((await ledger(ds!)).map((r) => r.reason)).toEqual(['purchase', 'refund', 'refund_reversal']);
      expect(lines.some((l) => l.includes('ALIPAY_REFUND_FAILED') && l.includes(`order=${order.id}`) && l.includes('ACQ.SELLER_BALANCE_NOT_ENOUGH'))).toBe(true);

      // 之后重新申请可以成功
      vi.spyOn(svc.alipay, 'refundTrade').mockResolvedValue({ result: 'success' });
      expect((await svc.refunds.requestRefund(userId, order.id)).status).toBe('refunded');
      expect(await balance()).toBe(0);
    });

    it('结果不确定（超时等）：订单保持退款中，点数保持已扣，告诉用户正在处理，再次申请被拒绝', async () => {
      const order = await paid(500, 500, ago('1 day'));
      vi.spyOn(svc.alipay, 'refundTrade').mockResolvedValueOnce({ result: 'unknown', subCode: 'error' });

      const result = await svc.refunds.requestRefund(userId, order.id);

      expect(result.status).toBe('refunding');
      expect((await orderRow(ds!, order.id)).status).toBe(5);
      expect(await balance()).toBe(0);
      const again = await svc.refunds.requestRefund(userId, order.id).catch((e) => e);
      expect((again.getResponse() as { reason: string }).reason).toBe('refunding');
      expect(refundCalls()).toHaveLength(1);
    });

    it('同一笔订单 10 个申请同时到达：只扣一次点数、只向支付宝退一次', async () => {
      await giveGift();
      const order = await paid(500, 500, ago('1 day'));
      vi.spyOn(svc.alipay, 'refundTrade').mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 50));
        return { result: 'success' };
      });

      const results = await Promise.allSettled(Array.from({ length: 10 }, () => svc.refunds.requestRefund(userId, order.id)));

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected').every((r) => (r as PromiseRejectedResult).reason instanceof ConflictException)).toBe(true);
      expect(await balance()).toBe(50_000);
      expect((await ledger(ds!)).filter((r) => r.reason === 'refund')).toHaveLength(1);
      expect((svc.alipay.refundTrade as unknown as { mock: { calls: unknown[] } }).mock.calls).toHaveLength(1);
    });

    it('两个运行实例同时处理同一笔订单：同样只退一次', async () => {
      const order = await paid(500, 500, ago('1 day'));
      const other = buildServices(ds!);
      const spyB = vi.spyOn(other.alipay, 'refundTrade').mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 30));
        return { result: 'success' };
      });
      vi.spyOn(svc.alipay, 'refundTrade').mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 30));
        return { result: 'success' };
      });

      const results = await Promise.allSettled([svc.refunds.requestRefund(userId, order.id), other.refunds.requestRefund(userId, order.id), svc.refunds.requestRefund(userId, order.id), other.refunds.requestRefund(userId, order.id)]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(spyB.mock.calls.length + (svc.alipay.refundTrade as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(1);
      expect((await ledger(ds!)).filter((r) => r.reason === 'refund')).toHaveLength(1);
    });

    it('申请前点数被用掉：在锁住账户后重新判定，拒绝，什么都不改', async () => {
      await giveGift();
      const order = await paid(500, 500, ago('1 day'));
      await spend(51); // 越过赠送，用到了这笔订单

      await expect(svc.refunds.requestRefund(userId, order.id)).rejects.toBeInstanceOf(ConflictException);
      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect(refundCalls()).toHaveLength(0);
    });

    it('申请和聊天扣点同时发生：余额永远不会变成负数，退款成功时点数一定还没被用', async () => {
      await giveGift();
      const order = await paid(500, 500, ago('1 day'));

      const [refund, consume] = await Promise.allSettled([svc.refunds.requestRefund(userId, order.id), spend(51)]);

      expect(await balance()).toBeGreaterThanOrEqual(0);
      if (refund.status === 'fulfilled') {
        // 先退款：500 点已扣掉，剩下 50 点赠送，再扣 51 点会因为余额不足失败
        expect(consume.status).toBe('rejected');
        expect(await balance()).toBe(50_000);
      } else {
        // 先用点数：订单已被用掉，退款被拒绝
        expect(consume.status).toBe('fulfilled');
        expect((await orderRow(ds!, order.id)).status).toBe(2);
      }
    });

    it('判定之后、扣点之前有人花点数：账户锁让花点数的请求排到退款提交之后，余额不会变成负数', async () => {
      await giveGift();
      const order = await paid(500, 500, ago('1 day'));
      const original = svc.credit.refund.bind(svc.credit);
      let late: Promise<string> | undefined;
      vi.spyOn(svc.credit, 'refund').mockImplementation(async (...args) => {
        // 退款事务已经判定过「一点没用」，正在扣点：这时另一个请求想花 51 点（不等它）
        late = spend(51).then(() => 'spent', () => 'failed');
        await new Promise((r) => setTimeout(r, 150));
        return original(...args);
      });

      await svc.refunds.requestRefund(userId, order.id);

      expect(await late).toBe('failed'); // 要等退款提交以后才轮到它，那时只剩 50 点，扣不了
      expect(await balance()).toBe(50_000);
    });

    it('扣点数这一步失败时整体回滚：订单仍是已付款，没有调支付宝', async () => {
      const order = await paid(500, 500, ago('1 day'));
      vi.spyOn(svc.credit, 'refund').mockRejectedValueOnce(new Error('ledger write failed'));

      await expect(svc.refunds.requestRefund(userId, order.id)).rejects.toThrow('ledger write failed');

      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect(await balance()).toBe(500_000);
      expect(refundCalls()).toHaveLength(0);
    });

    it('退掉较早的一笔没用的订单之后，较晚的订单判定不变，仍然可以退', async () => {
      await giveGift();
      const first = await paid(500, 500, ago('5 days'));
      const second = await paid(1200, 1000, ago('1 day'));
      await spend(10);

      await svc.refunds.requestRefund(userId, first.id);

      const byId = new Map((await svc.refunds.listRecords(userId)).map((r) => [r.orderId, r]));
      expect(byId.get(second.id)).toMatchObject({ refundable: true, reason: null });
      expect(byId.get(first.id)).toMatchObject({ status: 'refunded' });
    });

    it('开发模式（没有连支付宝）：直接标为已退款，不调支付宝', async () => {
      const dev = buildServices(ds!, 'dev_test');
      const spy = vi.spyOn(dev.alipay, 'refundTrade');
      const order = await paid(500, 500, ago('1 day'));

      expect((await dev.refunds.requestRefund(userId, order.id)).status).toBe('refunded');

      expect((await orderRow(ds!, order.id)).status).toBe(4);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('reconcileRefunding（每分钟对账退款中的订单）', () => {
    // 一笔退款中的订单：点数已扣，状态 5，更新时间往前挪
    async function refundingOrder(updatedAgo = '2 minutes') {
      const order = await paid(500, 500, ago('1 day'));
      await ds!.query(`UPDATE purchase_orders SET status = 5, updated_at = now() - interval '${updatedAgo}' WHERE id = $1`, [order.id]);
      await svc.credit.refund(userId, 500, order.id);
      return order;
    }

    it('支付宝查到退款已成功：订单标为已退款，不再扣点数，也不重发退款', async () => {
      const order = await refundingOrder();
      vi.spyOn(svc.alipay, 'queryRefund').mockResolvedValue('success');

      await svc.refunds.reconcileRefunding();

      expect((await orderRow(ds!, order.id)).status).toBe(4);
      expect(await balance()).toBe(0);
      expect((await ledger(ds!)).filter((r) => r.reason === 'refund')).toHaveLength(1);
      expect(refundCalls()).toHaveLength(0);
    });

    it('查不到：用同一个请求号重发，成功就标为已退款', async () => {
      const order = await refundingOrder();
      const query = vi.spyOn(svc.alipay, 'queryRefund').mockResolvedValue('not_found');

      await svc.refunds.reconcileRefunding();

      expect(query).toHaveBeenCalledWith(order.channelOrderId, `rf-${order.id}`, 'android');
      expect(refundCalls()).toEqual([[{ outTradeNo: order.channelOrderId, amountCents: 500, outRequestNo: `rf-${order.id}`, reason: '用户申请退款' }, 'android']]);
      expect((await orderRow(ds!, order.id)).status).toBe(4);
      expect((await ledger(ds!)).filter((r) => r.reason === 'refund')).toHaveLength(1);
    });

    it('重发时被明确拒绝：点数加回，订单恢复已付款，写 ALIPAY_REFUND_FAILED', async () => {
      const order = await refundingOrder();
      vi.spyOn(svc.alipay, 'refundTrade').mockResolvedValue({ result: 'rejected', subCode: 'ACQ.SELLER_BALANCE_NOT_ENOUGH' });
      const lines: string[] = [];
      vi.spyOn(Logger.prototype, 'error').mockImplementation((msg: unknown) => void lines.push(String(msg)));

      await svc.refunds.reconcileRefunding();

      expect((await orderRow(ds!, order.id)).status).toBe(2);
      expect(await balance()).toBe(500_000);
      expect((await ledger(ds!)).some((r) => r.reason === 'refund_reversal')).toBe(true);
      expect(lines.some((l) => l.includes('ALIPAY_REFUND_FAILED') && l.includes(`order=${order.id}`))).toBe(true);
    });

    it('重发后仍然不确定：保持退款中，下一分钟再试', async () => {
      const order = await refundingOrder();
      vi.spyOn(svc.alipay, 'refundTrade').mockResolvedValue({ result: 'unknown', subCode: 'error' });

      await svc.refunds.reconcileRefunding();

      expect((await orderRow(ds!, order.id)).status).toBe(5);
      expect(await balance()).toBe(0);
    });

    it('连查询都得不到结果时，不重发也不改变订单', async () => {
      const order = await refundingOrder();
      vi.spyOn(svc.alipay, 'queryRefund').mockResolvedValue('unknown');

      await svc.refunds.reconcileRefunding();

      expect((await orderRow(ds!, order.id)).status).toBe(5);
      expect(refundCalls()).toHaveLength(0);
    });

    it('刚进入退款中不到一分钟的订单先不碰（给正在进行的请求留时间）', async () => {
      const order = await refundingOrder('10 seconds');

      await svc.refunds.reconcileRefunding();

      expect((await orderRow(ds!, order.id)).status).toBe(5);
      expect(refundCalls()).toHaveLength(0);
    });

    it('退款中超过一小时仍未了结：写 ALIPAY_REFUND_STUCK', async () => {
      const order = await refundingOrder('2 hours');
      vi.spyOn(svc.alipay, 'refundTrade').mockResolvedValue({ result: 'unknown', subCode: 'error' });
      const lines: string[] = [];
      vi.spyOn(Logger.prototype, 'error').mockImplementation((msg: unknown) => void lines.push(String(msg)));

      await svc.refunds.reconcileRefunding();

      expect(lines.some((l) => l.includes('ALIPAY_REFUND_STUCK') && l.includes(`order=${order.id}`))).toBe(true);
    });

    it('一轮装不下时按标识的数字大小排：留到下一轮的是最新的那一笔', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 21; i++) ids.push((await insertOrder(ds!, userId, { status: 5 })).id);
      await ds!.query(`UPDATE purchase_orders SET updated_at = now() - interval '2 minutes'`);
      vi.spyOn(svc.alipay, 'queryRefund').mockResolvedValue('success');

      await svc.refunds.reconcileRefunding();

      const left = await ds!.query('SELECT id::text AS id FROM purchase_orders WHERE status = 5');
      expect(left).toEqual([{ id: ids[20] }]);
    });

    it('只处理退款中的订单，已付款、已退款的订单不动', async () => {
      const a = await paid(500, 500, ago('1 day'));
      const b = await paid(500, 500, ago('2 days'));
      await ds!.query('UPDATE purchase_orders SET status = 4, updated_at = now() - interval \'1 hour\' WHERE id = $1', [b.id]);

      await svc.refunds.reconcileRefunding();

      expect((await orderRow(ds!, a.id)).status).toBe(2);
      expect((await orderRow(ds!, b.id)).status).toBe(4);
      expect(refundCalls()).toHaveLength(0);
    });

    it('不是生产计费模式时不运行', async () => {
      const dev = buildServices(ds!, 'dev_test');
      const order = await refundingOrder();
      const spy = vi.spyOn(dev.alipay, 'queryRefund');

      expect(await dev.refunds.reconcileRefunding()).toBe(0);
      expect(spy).not.toHaveBeenCalled();
      expect((await orderRow(ds!, order.id)).status).toBe(5);
    });
  });
});
