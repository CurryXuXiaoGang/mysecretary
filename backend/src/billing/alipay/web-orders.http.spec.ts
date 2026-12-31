import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { PurchaseOrder } from '../entities/purchase-order.entity';
import { ORDER_STATUS } from '../order-status';
import { insertOrder, ledger, ORDER_ENTITIES, orderRow, PendingOrderOptions, resetOrdersDb } from './testing/orders-fixture';
import { createBillingApp } from './testing/billing-http-fixture';
import { successNotification, testKeys, validSettings, webNotification, webSettings, TEST_WEB_APP_ID } from './testing/alipay-test-kit';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(ORDER_ENTITIES);
type Ctx = Awaited<ReturnType<typeof createBillingApp>>;

describe.skipIf(!ds)('网页充值接口（真的登录守卫，三种配置各起一个）', () => {
  let open: Ctx; // 手机和网页两个应用都配好了
  let closed: Ctx; // 只有手机的，网页还没开通
  let dev: Ctx; // 本地开发
  let userId: string;

  beforeAll(async () => {
    [open, closed, dev] = await Promise.all([createBillingApp(ds!, 'production', webSettings()), createBillingApp(ds!, 'production', validSettings()), createBillingApp(ds!, 'dev_test', {})]);
  });
  afterAll(async () => {
    await Promise.all([open, closed, dev].map((c) => c?.app.close()));
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    // 这些用例故意走出错的路，日志别刷到测试输出里；要看日志的用例在后面另设
    for (const level of ['warn', 'error'] as const) vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    userId = await resetOrdersDb(ds!);
  });

  const auth = (c: Ctx, id = userId) => ({ Authorization: `Bearer ${c.tokenFor(id)}` });
  const create = (c: Ctx, body: object, headers: object = auth(c)) => request(c.baseUrl).post('/api/billing/alipay/web-orders').set(headers).send(body);
  const createInApp = (c: Ctx) => request(c.baseUrl).post('/api/billing/alipay/orders').set(auth(c)).send({ packageCode: 'standard' });
  const status = (c: Ctx, key: string, id = userId) => request(c.baseUrl).get(`/api/billing/alipay/orders/${key}`).set(auth(c, id));
  const notify = (c: Ctx, params: Record<string, string>) => request(c.baseUrl).post('/api/billing/alipay/notify').type('form').send(params);
  const refund = (c: Ctx, id: string) => request(c.baseUrl).post(`/api/billing/orders/${id}/refund`).set(auth(c));
  const count = () => ds!.getRepository(PurchaseOrder).count();
  const balance = async () => (await open.credit.getBalance(userId)).balance;
  const statusOf = async (id: string) => (await orderRow(ds!, id)).status;
  const webOrder = (o: PendingOrderOptions = {}) => insertOrder(ds!, userId, { outTradeNo: 'ap1web', amountCents: 500, credits: 600, platform: 'web', ...o });
  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);
  const overdue = { createdAt: minutesAgo(40), expiresAt: minutesAgo(10) };
  const alipaySays = (c: Ctx, state: 'paid' | 'not_exist') => vi.spyOn(c.alipay, 'queryTrade').mockResolvedValue({ state, outTradeNo: 'ap1web', tradeNo: 't1', totalAmountCents: 500 });

  describe('下单', () => {
    it('按套餐建一笔网页订单，回付款地址；请求里带的金额和点数不算数', async () => {
      const res = await create(open, { packageCode: 'standard', amountCents: 1, points: 999999, platform: 'ios' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ status: 'pending', amountCents: 1000, points: 1200 });
      expect(Object.keys(res.body).sort()).toEqual(['amountCents', 'expiresAt', 'orderId', 'outTradeNo', 'payUrl', 'points', 'status']);
      const q = new URL(res.body.payUrl).searchParams;
      expect([q.get('app_id'), q.get('return_url')]).toEqual([TEST_WEB_APP_ID, 'https://mysecretary.curryxu.com/billing']);
      expect(JSON.parse(q.get('biz_content')!)).toMatchObject({ out_trade_no: res.body.outTradeNo, total_amount: '10.00' });
      expect(await orderRow(ds!, res.body.orderId)).toMatchObject({ userId, platform: 'web', channel: 'alipay', amountCents: 1000, creditCount: 1200, status: 1 });
      expect(await balance()).toBe(0);
    });

    it.each([[{}], [{ packageCode: 'nope' }], [{ packageCode: '' }]])('套餐是 %j：400，不建订单', async (body) => {
      expect((await create(open, body)).status).toBe(400);
      expect(await count()).toBe(0);
    });

    it('没有登录：401，不建订单', async () => {
      expect((await create(open, { packageCode: 'standard' }, {})).status).toBe(401);
      expect(await count()).toBe(0);
    });

    it('还没开通：回固定的代码和说明，不建订单，不找支付宝', async () => {
      const res = await create(closed, { packageCode: 'standard' });
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ message: '网页充值还没开通，请先用安卓手机上的 App 充值', code: 'web_topup_unavailable' });
      const en = await create(closed, { packageCode: 'standard' }, { ...auth(closed), 'Accept-Language': 'en' });
      expect(en.body.message).toMatch(/^Top-up on the web isn't available yet/);
      expect(await count()).toBe(0);
    });

    it('手机下单的回复和以前一样，记成安卓；网页开没开通都不影响', async () => {
      for (const c of [open, closed]) {
        const res = await createInApp(c);
        expect(res.status).toBe(201);
        expect(Object.keys(res.body).sort()).toEqual(['expiresAt', 'orderId', 'orderStr', 'outTradeNo', 'status']);
        expect((await orderRow(ds!, res.body.orderId)).platform).toBe('android');
      }
      expect(Object.keys((await createInApp(dev)).body).sort()).toEqual(['expiresAt', 'message', 'orderId', 'outTradeNo', 'pointsAdded', 'status']);
    });

    it('本地开发：立即到账，没有付款地址', async () => {
      const res = await create(dev, { packageCode: 'standard' });
      expect(res.body).toMatchObject({ status: 'paid', amountCents: 1000, points: 1200 });
      expect(res.body.payUrl).toBeUndefined();
      expect(await balance()).toBe(1200);
    });
  });

  describe('支付宝的通知', () => {
    it('网页应用发的，充入一次；再发一遍不重复', async () => {
      const order = await webOrder();
      const params = webNotification({ out_trade_no: 'ap1web' });
      expect((await notify(open, params)).text).toBe('success');
      expect((await notify(open, params)).text).toBe('success');
      expect(await statusOf(order.id)).toBe(2);
      expect(await balance()).toBe(600);
      expect(await ledger(ds!)).toHaveLength(1);
    });

    it.each([
      ['手机应用的通知，写着网页订单', 'web', () => successNotification({ out_trade_no: 'ap1web' })],
      ['网页应用的通知，写着手机订单', 'android', () => webNotification({ out_trade_no: 'ap1web' })],
      ['不认识的应用', 'web', () => webNotification({ out_trade_no: 'ap1web', app_id: '2021999999999999' })],
      ['金额对不上', 'web', () => webNotification({ out_trade_no: 'ap1web', total_amount: '0.01' })],
      ['别的商家', 'web', () => webNotification({ out_trade_no: 'ap1web', seller_id: '2088999999999999' })],
    ])('%s：回 fail，不入账', async (_name, platform, params) => {
      const order = await webOrder({ platform });
      expect((await notify(open, params())).text).toBe('fail');
      expect(await statusOf(order.id)).toBe(1);
      expect(await balance()).toBe(0);
    });

    it('应用 ID 写错了：日志里带着它，和密钥不对分得开', async () => {
      await webOrder();
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      await notify(open, webNotification({ out_trade_no: 'ap1web', app_id: '2021999999999999' }));
      expect(warn.mock.calls.map(String).join('\n')).toContain('app_id=2021999999999999');
    });

    it.each([
      ['手机应用签的，写着网页订单', 'web', successNotification],
      ['网页应用签的，写着手机订单', 'android', webNotification],
    ])('%s 的退款通知：回 fail，订单还是已付款，点数不扣', async (_name, platform, signed) => {
      const order = await webOrder({ platform });
      await open.orders.settleOrder(order.id, 't1');
      const params = signed({ out_trade_no: 'ap1web', trade_status: 'TRADE_CLOSED', refund_fee: '5.00', gmt_refund: '2026-12-30 21:00:00' });
      expect((await notify(open, params)).text).toBe('fail');
      expect(await statusOf(order.id)).toBe(2);
      expect(await balance()).toBe(600);
    });

    it('在支付宝后台给网页订单全额退款，自动扣回点数', async () => {
      const order = await webOrder();
      await open.orders.settleOrder(order.id, 't1');
      expect((await notify(open, webNotification({ out_trade_no: 'ap1web', trade_status: 'TRADE_CLOSED', refund_fee: '5.00', gmt_refund: '2026-12-30 21:00:00' }))).text).toBe('success');
      expect(await statusOf(order.id)).toBe(4);
      expect(await balance()).toBe(0);
    });
  });

  describe('查订单状态', () => {
    it('按订单号查，和按标识查一样；待付的先用网页应用问支付宝', async () => {
      const order = await webOrder();
      const query = alipaySays(open, 'paid');
      const byNo = await status(open, 'ap1web');
      expect(byNo.body).toMatchObject({ orderId: order.id, status: 'paid', points: 600, amountCents: 500 });
      expect(query).toHaveBeenCalledWith('ap1web', 'web');
      expect((await status(open, order.id)).body).toEqual(byNo.body);
      expect(await balance()).toBe(600);
    });

    it('别人的订单号和不存在的一样，都是 404', async () => {
      await webOrder();
      const [other] = await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`);
      const mine = await status(open, 'apnope');
      const theirs = await status(open, 'ap1web', String(other.id));
      expect([mine.status, theirs.status]).toEqual([404, 404]);
      expect(theirs.body).toEqual(mine.body);
    });
  });

  describe('不可能是我们的订单号', () => {
    it.each(['%00', 'ap1web%00', '12345678901234567890123', "ap'--", '%F0%9F%98%80'])('%s：和不存在的订单一样 404，不查库，不打错误日志', async (key) => {
      const missing = await status(open, 'apnope');
      const find = vi.spyOn(ds!.getRepository(PurchaseOrder), 'findOne');
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const res = await status(open, key);
      expect([res.status, res.body]).toEqual([404, missing.body]);
      expect(find).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });

    it('退款接口收到超长的订单标识：一样 404', async () => {
      const missing = await refund(open, '999');
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const res = await refund(open, '12345678901234567890123');
      expect([res.status, res.body]).toEqual([404, missing.body]);
      expect(error).not.toHaveBeenCalled();
    });
  });

  describe('每分钟对账', () => {
    it('通知丢了：用网页应用查到已付款，充入一次', async () => {
      const order = await webOrder({ createdAt: minutesAgo(5) });
      const query = alipaySays(open, 'paid');
      await open.orders.reconcilePending();
      await open.orders.reconcilePending();
      expect(query).toHaveBeenCalledWith('ap1web', 'web');
      expect(await statusOf(order.id)).toBe(2);
      expect(await balance()).toBe(600);
    });

    it('过了 30 分钟没付：用网页应用关掉', async () => {
      const order = await webOrder(overdue);
      alipaySays(open, 'not_exist');
      const close = vi.spyOn(open.alipay, 'closeTrade').mockResolvedValue('not_exist');
      await open.orders.reconcilePending();
      expect(close).toHaveBeenCalledWith('ap1web', 'web');
      expect(await statusOf(order.id)).toBe(3);
      expect(await balance()).toBe(0);
    });

    it('配置后来被去掉：网页订单一直待付，手机订单照常对账；填回来就查到了', async () => {
      const web = await webOrder(overdue);
      const phone = await insertOrder(ds!, userId, { outTradeNo: 'ap1app', ...overdue });
      const query = alipaySays(closed, 'not_exist');
      vi.spyOn(closed.alipay, 'closeTrade').mockResolvedValue('not_exist');
      await closed.orders.reconcilePending();
      expect(query.mock.calls).toEqual([['ap1app', 'android']]);
      expect((await status(closed, 'ap1web')).body.status).toBe('pending');
      expect([await statusOf(web.id), await statusOf(phone.id)]).toEqual([1, 3]);

      alipaySays(open, 'paid');
      await open.orders.reconcilePending();
      expect(await statusOf(web.id)).toBe(2);
      expect(await balance()).toBe(600);
    });
  });

  describe('退款', () => {
    const paidOrder = async () => {
      const order = await webOrder();
      await open.orders.settleOrder(order.id, 't1');
      return order;
    };

    it('用网页应用整笔退回，两边的记录都是已退款', async () => {
      const order = await paidOrder();
      const call = vi.spyOn(open.alipay, 'refundTrade').mockResolvedValue({ result: 'success' });
      expect((await refund(open, order.id)).body).toEqual({ status: 'refunded', amountCents: 500, points: 600 });
      expect(call.mock.calls).toEqual([[{ outTradeNo: 'ap1web', amountCents: 500, outRequestNo: `rf-${order.id}`, reason: '用户申请退款' }, 'web']]);
      expect(await balance()).toBe(0);
      const list = await request(open.baseUrl).get('/api/billing/orders').set(auth(open));
      expect(list.body.orders).toMatchObject([{ orderId: order.id, status: 'refunded' }]);
    });

    it('网页应用没配置：说暂时退不了，订单和点数都不变', async () => {
      const order = await paidOrder();
      const res = await refund(closed, order.id);
      expect([res.status, res.body.message]).toEqual([503, '暂时无法退款，请稍后再试']);
      expect(await statusOf(order.id)).toBe(2);
      expect(await balance()).toBe(600);
      expect(await ledger(ds!)).toHaveLength(1);
    });

    it('网页应用没配置时，卡住的网页退款排在后面，不挡手机的', async () => {
      const stuck = (o: PendingOrderOptions) => webOrder({ status: ORDER_STATUS.REFUNDING, ...o });
      const web: string[] = [];
      for (let i = 0; i < 20; i++) web.push((await stuck({ outTradeNo: `ap1web${i}` })).id);
      // 按文字排和按数字排，手机这一单都在 20 笔网页的后面
      await ds!.query(`SELECT setval(pg_get_serial_sequence('purchase_orders', 'id'), 9000)`);
      const phone = await stuck({ outTradeNo: 'ap1app', platform: 'android' });
      await ds!.query(`UPDATE purchase_orders SET updated_at = now() - interval '5 minutes'`);
      await open.credit.topUp(userId, 50, 'gift_new_user');
      vi.spyOn((closed.alipay as unknown as { sdk: { exec: () => Promise<unknown> } }).sdk, 'exec').mockResolvedValue({ code: '10000', refundStatus: 'REFUND_SUCCESS' });

      await closed.refunds.reconcileRefunding();

      expect(await statusOf(phone.id)).toBe(ORDER_STATUS.REFUNDED);
      for (const id of web) expect(await statusOf(id)).toBe(ORDER_STATUS.REFUNDING);
      expect(await balance()).toBe(50);
    });

    it('网页应用没配置时，卡了一个多小时的网页退款照样告警', async () => {
      const order = await webOrder({ status: ORDER_STATUS.REFUNDING });
      await ds!.query(`UPDATE purchase_orders SET updated_at = now() - interval '2 hours'`);
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      await closed.refunds.reconcileRefunding();

      expect(error.mock.calls.map(String).join('\n')).toContain(`ALIPAY_REFUND_STUCK order=${order.id} `);
    });

    it('结果不确定的，之后用网页应用接着查、接着退', async () => {
      const order = await paidOrder();
      const call = vi.spyOn(open.alipay, 'refundTrade').mockResolvedValueOnce({ result: 'unknown' }).mockResolvedValueOnce({ result: 'success' });
      expect((await refund(open, order.id)).body.status).toBe('refunding');
      await ds!.query(`UPDATE purchase_orders SET updated_at = now() - interval '5 minutes' WHERE id = $1`, [order.id]);
      const query = vi.spyOn(open.alipay, 'queryRefund').mockResolvedValue('not_found');
      await open.refunds.reconcileRefunding();
      expect(query).toHaveBeenCalledWith('ap1web', `rf-${order.id}`, 'web');
      expect(call.mock.calls.map((c) => c[1])).toEqual(['web', 'web']);
      expect(await statusOf(order.id)).toBe(4);
    });
  });

  it('日志里没有网页应用的私钥，也没有付款地址和通知里的签名', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
    }
    const { body } = await create(open, { packageCode: 'standard' });
    const params = webNotification({ out_trade_no: body.outTradeNo, total_amount: '10.00' });
    await notify(open, { ...params, total_amount: '0.01' });
    await notify(open, params);
    vi.spyOn((open.alipay as unknown as { web: { exec: () => Promise<unknown> } }).web, 'exec').mockRejectedValue(new Error('network down'));
    await open.alipay.queryTrade(body.outTradeNo, 'web');
    const all = lines.join('\n');
    expect(all).toContain(body.outTradeNo);
    const sign = new URL(body.payUrl).searchParams.get('sign')!;
    for (const secret of [testKeys.webPrivate.slice(0, 40), testKeys.webPrivate.slice(-40), sign.slice(0, 40), encodeURIComponent(sign).slice(0, 40), params.sign.slice(0, 40)]) expect(all).not.toContain(secret);
  });
});
