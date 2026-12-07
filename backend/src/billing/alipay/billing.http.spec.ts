import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { PurchaseOrder } from '../entities/purchase-order.entity';
import { insertOrder, ledger, ORDER_ENTITIES, orderRow, resetOrdersDb } from './testing/orders-fixture';
import { createBillingApp } from './testing/billing-http-fixture';
import { successNotification, signAsAlipay, signWithKey, strangerPrivateKey, testKeys } from './testing/alipay-test-kit';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(ORDER_ENTITIES);

describe.skipIf(!ds)('billing HTTP interface (real login guard, production setup)', () => {
  let ctx: Awaited<ReturnType<typeof createBillingApp>>;
  let userId: string;
  let auth: { Authorization: string };

  beforeAll(async () => {
    ctx = await createBillingApp(ds!);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    userId = await resetOrdersDb(ds!);
    auth = { Authorization: `Bearer ${ctx.tokenFor(userId)}` };
  });

  const orders = () => ds!.getRepository(PurchaseOrder);
  const balance = async () => (await ctx.credit.getBalance(userId)).balance;

  // ------------------------------------------------------------ 下单
  describe('POST /billing/alipay/orders', () => {
    const create = (body: object, headers: object = auth) => request(ctx.baseUrl).post('/api/billing/alipay/orders').set(headers).send(body);

    it('creates a package order and returns the signed payment string', async () => {
      const res = await create({ packageCode: 'standard' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ status: 'pending' });
      expect(res.body.orderStr).toContain('alipay.trade.app.pay');
      expect((await orders().findOneByOrFail({ id: res.body.orderId })).amountCents).toBe(1000);
    });

    it('ignores any amount or point count the client sends and prices from the server', async () => {
      const res = await create({ packageCode: 'standard', amountCents: 1, amountYuan: 1, creditCount: 999999, points: 999999, priceCents: 1, userId: '1' });
      expect(res.status).toBe(201);
      const order = await orders().findOneByOrFail({ id: res.body.orderId });
      expect(order).toMatchObject({ amountCents: 1000, creditCount: 1200, userId });
    });

    it.each([[{ amountYuan: 10 }], [{ amountYuan: 0 }], [{ packageCode: 'nope' }], [{ packageCode: '' }], [{}], [{ packageCode: 5 }]])(
      'rejects %j with 400 and creates no order (custom amounts no longer exist)',
      async (body) => {
        const res = await create(body);
        expect(res.status).toBe(400);
        expect(await orders().count()).toBe(0);
      },
    );

    it('rejects a request with no sign-in token and creates no order', async () => {
      const res = await create({ packageCode: 'standard' }, {});
      expect(res.status).toBe(401);
      expect(await orders().count()).toBe(0);
    });

    it('rejects a request with an invalid token', async () => {
      const res = await create({ packageCode: 'standard' }, { Authorization: 'Bearer not-a-token' });
      expect(res.status).toBe(401);
    });

    it('does not change the balance', async () => {
      await create({ packageCode: 'standard' });
      expect(await balance()).toBe(0);
    });
  });

  // ------------------------------------------------------------ 异步通知
  describe('POST /billing/alipay/notify', () => {
    const notify = (params: Record<string, string>) => request(ctx.baseUrl).post('/api/billing/alipay/notify').type('form').send(params);
    let outTradeNo: string;
    let orderId: string;

    beforeEach(async () => {
      const order = await insertOrder(ds!, userId, { outTradeNo: 'ap1abc', amountCents: 500, credits: 600 });
      outTradeNo = order.channelOrderId!;
      orderId = order.id;
    });

    it('credits a pending order for a correctly signed success notification, with no sign-in token, and answers the plain text success', async () => {
      const res = await notify(successNotification({ out_trade_no: outTradeNo }));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/plain/);
      expect(res.text).toBe('success');

      const order = await orderRow(ds!, orderId);
      expect(order).toMatchObject({ status: 2, tradeNo: '2026120122001400001' });
      expect(order.paidAt).not.toBeNull();
      expect(await balance()).toBe(600);
      const rows = await ledger(ds!);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ reason: 'purchase', relatedOrderId: orderId });
    });

    it('answers fail and changes nothing when the signature does not verify', async () => {
      const bad = { ...successNotification({ out_trade_no: outTradeNo }), total_amount: '0.01' };
      const res = await notify(bad);
      expect(res.text).toBe('fail');
      expect((await orderRow(ds!, orderId)).status).toBe(1);
      expect(await balance()).toBe(0);
    });

    // 这三条里订单号、金额、商户、状态全都是对的，只有签名是假的——攻击者会发的正是这种通知
    describe('a forged notification that is correct in every field except the signature', () => {
      const fields = () => {
        const { sign: _sign, sign_type: _type, ...rest } = successNotification({ out_trade_no: outTradeNo });
        return rest;
      };

      it('signed with some other private key', async () => {
        const res = await notify(signWithKey(fields(), strangerPrivateKey));
        expect(res.text).toBe('fail');
        expect((await orderRow(ds!, orderId)).status).toBe(1);
        expect(await balance()).toBe(0);
      });

      it('with a made-up signature', async () => {
        const res = await notify({ ...fields(), sign_type: 'RSA2', sign: 'AAAA' });
        expect(res.text).toBe('fail');
        expect(await balance()).toBe(0);
      });

      it('with no signature at all', async () => {
        const res = await notify(fields());
        expect(res.text).toBe('fail');
        expect(await balance()).toBe(0);
        expect(await ledger(ds!)).toHaveLength(0);
      });
    });

    it('answers fail and does not credit when the amount differs from the order (even though the signature is valid)', async () => {
      const res = await notify(successNotification({ out_trade_no: outTradeNo, total_amount: '0.01' }));
      expect(res.text).toBe('fail');
      expect((await orderRow(ds!, orderId)).status).toBe(1);
      expect(await balance()).toBe(0);
    });

    it.each([
      ['another application id', { app_id: '2021999999999999' }],
      ['another seller', { seller_id: '2088111111111111' }],
    ])('answers fail and does not credit a correctly signed notification for %s', async (_name, override) => {
      const res = await notify(successNotification({ out_trade_no: outTradeNo, ...override }));
      expect(res.text).toBe('fail');
      expect(await balance()).toBe(0);
    });

    it.each([
      ['a refund', { gmt_refund: '2026-12-01 21:00:00', refund_fee: '5.00', out_biz_no: 'refund-1' }],
      ['a closed trade', { trade_status: 'TRADE_CLOSED' }],
      ['a trade still waiting for payment', { trade_status: 'WAIT_BUYER_PAY' }],
    ])('answers success but does not credit for %s', async (_name, override) => {
      const res = await notify(successNotification({ out_trade_no: outTradeNo, ...override }));
      expect(res.text).toBe('success');
      expect((await orderRow(ds!, orderId)).status).toBe(1);
      expect(await balance()).toBe(0);
    });

    // 商家在支付宝后台把一笔已付款的订单全额退款后，支付宝发来 TRADE_CLOSED：点数自动扣回
    describe('a refund of an order that was already paid', () => {
      const closed = (extra: Record<string, string> = {}) =>
        successNotification({ out_trade_no: outTradeNo, notify_id: 'notify-refund', trade_status: 'TRADE_CLOSED', ...extra });
      const reasons = async () => (await ledger(ds!)).map((r) => r.reason);
      const capture = () => {
        const lines: string[] = [];
        for (const level of ['log', 'warn', 'error'] as const) {
          vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
        }
        return lines;
      };

      beforeEach(async () => {
        expect((await notify(successNotification({ out_trade_no: outTradeNo }))).text).toBe('success');
        expect(await balance()).toBe(600);
      });

      it('takes the points back, marks the order refunded and answers success', async () => {
        const res = await notify(closed());
        expect(res.text).toBe('success');
        expect((await orderRow(ds!, orderId)).status).toBe(4);
        expect(await balance()).toBe(0);
        expect(await reasons()).toEqual(['purchase', 'refund']);
      });

      it('does the same when the notification also carries the refund fields of a full refund', async () => {
        const res = await notify(closed({ gmt_refund: '2026-12-02 21:00:00', refund_fee: '5.00', out_biz_no: 'refund-1' }));
        expect(res.text).toBe('success');
        expect((await orderRow(ds!, orderId)).status).toBe(4);
        expect(await balance()).toBe(0);
      });

      it('takes the points back once however many times Alipay repeats the notification', async () => {
        const params = closed();
        const results = [await notify(params), await notify(params), await notify(params)];
        expect(results.map((r) => r.text)).toEqual(['success', 'success', 'success']);
        expect(await balance()).toBe(0);
        expect(await reasons()).toEqual(['purchase', 'refund']);
      });

      it('leaves an order that an operator already refunded by hand alone', async () => {
        await ds!.query('UPDATE purchase_orders SET status = 4 WHERE id = $1', [orderId]);
        expect((await notify(closed())).text).toBe('success');
        expect(await balance()).toBe(600);
        expect(await reasons()).toEqual(['purchase']);
      });

      it('does not take points back for a partial refund and says loudly that it needs a human', async () => {
        const lines = capture();
        const res = await notify(successNotification({ out_trade_no: outTradeNo, notify_id: 'notify-partial', gmt_refund: '2026-12-02 21:00:00', refund_fee: '2.00', out_biz_no: 'refund-1' }));
        expect(res.text).toBe('success');
        expect((await orderRow(ds!, orderId)).status).toBe(2);
        expect(await balance()).toBe(600);
        expect(lines.some((l) => l.includes('ALIPAY_PARTIAL_REFUND') && l.includes(`order=${orderId}`))).toBe(true);
      });

      it('does not take points back when a close notification names a refund smaller than the order, and says it needs a human', async () => {
        const lines = capture();
        const res = await notify(closed({ gmt_refund: '2026-12-02 21:00:00', refund_fee: '2.00' }));
        expect(res.text).toBe('success');
        expect((await orderRow(ds!, orderId)).status).toBe(2);
        expect(await balance()).toBe(600);
        expect(lines.some((l) => l.includes('ALIPAY_PARTIAL_REFUND'))).toBe(true);
      });

      it('answers fail and takes nothing back when the signature is forged', async () => {
        const { sign: _sign, sign_type: _type, ...fields } = closed();
        expect((await notify(signWithKey(fields, strangerPrivateKey))).text).toBe('fail');
        expect((await notify({ ...closed(), sign: 'AAAA' })).text).toBe('fail');
        expect((await orderRow(ds!, orderId)).status).toBe(2);
        expect(await balance()).toBe(600);
      });

      it.each([
        ['another application id', { app_id: '2021999999999999' }],
        ['another seller', { seller_id: '2088111111111111' }],
        ['a different amount', { total_amount: '0.01' }],
      ])('answers fail and takes nothing back for a correctly signed close notification with %s', async (_name, override) => {
        expect((await notify(closed(override))).text).toBe('fail');
        expect((await orderRow(ds!, orderId)).status).toBe(2);
        expect(await balance()).toBe(600);
      });

      it('answers fail (so that Alipay retries) when taking the points back itself fails, and a retry then succeeds', async () => {
        vi.spyOn(ctx.orders, 'refundOrder').mockRejectedValueOnce(new Error('database is down'));
        expect((await notify(closed())).text).toBe('fail');
        expect((await orderRow(ds!, orderId)).status).toBe(2);
        expect(await balance()).toBe(600);

        expect((await notify(closed())).text).toBe('success');
        expect(await balance()).toBe(0);
      });

      it('logs the refund with the order and the points, without anything secret', async () => {
        const lines = capture();
        await notify(closed());
        const line = lines.find((l) => l.includes('通知确认全额退款'));
        expect(line).toBeDefined();
        expect(line).toContain(`order=${orderId}`);
        expect(line).toContain('本次扣回=true');
        expect(lines.join('\n')).not.toContain(testKeys.appPrivatePkcs1.slice(0, 40));
      });
    });

    it('answers success and credits nothing for a correctly signed notification about an unknown order', async () => {
      const res = await notify(successNotification({ out_trade_no: 'never-heard-of-it' }));
      expect(res.text).toBe('success');
      expect(await balance()).toBe(0);
      expect(await ledger(ds!)).toHaveLength(0);
    });

    it('credits a repeated notification once and still answers success every time', async () => {
      const params = successNotification({ out_trade_no: outTradeNo });
      const results = [await notify(params), await notify(params), await notify(params)];
      expect(results.map((r) => r.text)).toEqual(['success', 'success', 'success']);
      expect(await balance()).toBe(600);
      expect(await ledger(ds!)).toHaveLength(1);
    });

    it('answers fail (so that Alipay retries) when crediting itself fails', async () => {
      vi.spyOn(ctx.orders, 'settleOrder').mockRejectedValueOnce(new Error('database is down'));
      const res = await notify(successNotification({ out_trade_no: outTradeNo }));
      expect(res.text).toBe('fail');
      expect(await balance()).toBe(0);
      // 支付宝重发后就能入账
      expect((await notify(successNotification({ out_trade_no: outTradeNo }))).text).toBe('success');
      expect(await balance()).toBe(600);
    });

    it('answers fail for an empty body or one without a signature, without throwing', async () => {
      expect((await request(ctx.baseUrl).post('/api/billing/alipay/notify').type('form').send({})).text).toBe('fail');
      expect((await request(ctx.baseUrl).post('/api/billing/alipay/notify').send({ out_trade_no: outTradeNo })).text).toBe('fail');
    });

    it('handles Chinese and special characters exactly as they arrive in a url-encoded form', async () => {
      const res = await notify(signAsAlipay({ ...successNotification({ out_trade_no: outTradeNo, subject: '我的秘书 点数充值 100%&=+' }), sign_type: 'RSA2' }));
      // 上面重新签名后 sign 已更新；这里只关心表单编码/解码往返后验签仍然通过
      expect(res.text).toBe('success');
      expect(await balance()).toBe(600);
    });
  });

  // ------------------------------------------------------------ 订单状态
  describe('GET /billing/alipay/orders/:id', () => {
    it('returns the status of the user\'s own order', async () => {
      const order = await insertOrder(ds!, userId, { amountCents: 500, credits: 600 });
      vi.spyOn(ctx.alipay, 'queryTrade').mockResolvedValue({ state: 'pending', outTradeNo: order.channelOrderId! });
      const res = await request(ctx.baseUrl).get(`/api/billing/alipay/orders/${order.id}`).set(auth);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ orderId: order.id, status: 'pending', points: 600, amountCents: 500 });
    });

    it('answers 404 for another user\'s order', async () => {
      const otherId = await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('b@example.com', 'x') RETURNING id`).then((r) => String(r[0].id));
      const order = await insertOrder(ds!, otherId);
      const res = await request(ctx.baseUrl).get(`/api/billing/alipay/orders/${order.id}`).set(auth);
      expect(res.status).toBe(404);
    });

    it('answers 404 for an order that does not exist or an id that is not a number', async () => {
      expect((await request(ctx.baseUrl).get('/api/billing/alipay/orders/99999').set(auth)).status).toBe(404);
      expect((await request(ctx.baseUrl).get('/api/billing/alipay/orders/abc').set(auth)).status).toBe(404);
    });

    it('requires sign-in', async () => {
      const order = await insertOrder(ds!, userId);
      expect((await request(ctx.baseUrl).get(`/api/billing/alipay/orders/${order.id}`)).status).toBe(401);
    });
  });

  // ------------------------------------------------------------ 从下单到到账（端到端）
  describe('the whole purchase, from creating the order to the points arriving', () => {
    const notifyFor = (outTradeNo: string, totalAmount: string, tradeNo = '2026120122001400009') =>
      request(ctx.baseUrl).post('/api/billing/alipay/notify').type('form').send(successNotification({ out_trade_no: outTradeNo, total_amount: totalAmount, trade_no: tradeNo }));

    it('a Standard package (¥10) pays out exactly 1200 points and one purchase transaction', async () => {
      const created = await request(ctx.baseUrl).post('/api/billing/alipay/orders').set(auth).send({ packageCode: 'standard' });
      expect(await balance()).toBe(0);

      expect((await notifyFor(created.body.outTradeNo, '10.00')).text).toBe('success');

      expect(await balance()).toBe(1200);
      const rows = await ledger(ds!);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ reason: 'purchase', relatedOrderId: created.body.orderId });
      const status = await request(ctx.baseUrl).get(`/api/billing/alipay/orders/${created.body.orderId}`).set(auth);
      expect(status.body).toMatchObject({ status: 'paid', points: 1200 });
    });

    it.each([
      ['starter', '1.00', 100],
      ['premium', '25.00', 3000],
      ['professional', '40.00', 5000],
    ])('the %s package pays out exactly its points when the notification carries its price (%s)', async (code, total, points) => {
      const created = await request(ctx.baseUrl).post('/api/billing/alipay/orders').set(auth).send({ packageCode: code });
      expect((await notifyFor(created.body.outTradeNo, total)).text).toBe('success');
      expect(await balance()).toBe(points);
    });

    it('the balance is already up to date when Alipay gets its success answer', async () => {
      const created = await request(ctx.baseUrl).post('/api/billing/alipay/orders').set(auth).send({ packageCode: 'premium' });
      const res = await notifyFor(created.body.outTradeNo, '25.00');
      expect(res.text).toBe('success');
      const quota = await request(ctx.baseUrl).get('/api/billing/quota').set(auth);
      expect(quota.body.balance).toBe(3000);
    });

    it('anything the app might claim does not move the balance: while Alipay says the buyer has not paid the order stays pending', async () => {
      const created = await request(ctx.baseUrl).post('/api/billing/alipay/orders').set(auth).send({ packageCode: 'standard' });
      vi.spyOn(ctx.alipay, 'queryTrade').mockResolvedValue({ state: 'pending', outTradeNo: created.body.outTradeNo });

      const status = await request(ctx.baseUrl).get(`/api/billing/alipay/orders/${created.body.orderId}`).set(auth);

      expect(status.body.status).toBe('pending');
      expect(await balance()).toBe(0);
      expect(await ledger(ds!)).toHaveLength(0);
    });
  });

  // ------------------------------------------------------------ 日志里不能有密钥
  describe('logging', () => {
    it('never writes the application private key or a payment signature while creating orders, handling notifications and failing queries', async () => {
      const lines: string[] = [];
      for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
      }
      vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
      vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));

      const created = await request(ctx.baseUrl).post('/api/billing/alipay/orders').set(auth).send({ packageCode: 'standard' });
      const good = successNotification({ out_trade_no: created.body.outTradeNo, total_amount: '10.00' });
      await request(ctx.baseUrl).post('/api/billing/alipay/notify').type('form').send(good);
      await request(ctx.baseUrl).post('/api/billing/alipay/notify').type('form').send({ ...good, sign: 'FORGED-SIGNATURE-VALUE' });
      await request(ctx.baseUrl).post('/api/billing/alipay/notify').type('form').send({ ...good, total_amount: '0.01' });
      const failing = await insertOrder(ds!, userId, { amountCents: 500 });
      vi.spyOn((ctx.alipay as unknown as { sdk: { exec: unknown } }).sdk, 'exec' as never).mockRejectedValue(new Error('network down') as never);
      await ctx.alipay.queryTrade(failing.channelOrderId!);

      expect(lines.length).toBeGreaterThan(0);
      const everything = lines.join('\n');
      expect(everything).not.toContain(testKeys.appPrivatePkcs1.slice(0, 40));
      expect(everything).not.toContain(testKeys.appPrivatePkcs1.slice(-40));
      expect(everything).not.toContain('FORGED-SIGNATURE-VALUE');
      expect(everything).not.toContain(good.sign.slice(0, 40));
      expect(everything).not.toContain(String(created.body.orderStr).slice(-60));
    });
  });

  // ------------------------------------------------------------ 通知到达要有记录
  describe('notification arrival log', () => {
    const capture = () => {
      const lines: string[] = [];
      for (const level of ['log', 'warn', 'error'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
      }
      return lines;
    };
    const notify = (params: Record<string, string>) => request(ctx.baseUrl).post('/api/billing/alipay/notify').type('form').send(params);

    it('leaves one line for every notification that arrives, before it is checked, so "never arrived" and "arrived but refused" can be told apart', async () => {
      const order = await insertOrder(ds!, userId, { outTradeNo: 'ap1log', amountCents: 500, credits: 600 });
      const lines = capture();

      await notify({ ...successNotification({ out_trade_no: order.channelOrderId! }), notify_id: 'nid-1' });
      await notify({ out_trade_no: order.channelOrderId!, notify_id: 'nid-forged', trade_status: 'TRADE_SUCCESS', sign: 'garbage' });

      const arrivals = lines.filter((l) => l.includes('收到支付宝通知'));
      expect(arrivals).toHaveLength(2);
      expect(arrivals[0]).toContain('notify_id=nid-1');
      expect(arrivals[0]).toContain('out_trade_no=ap1log');
      expect(arrivals[0]).toContain('trade_status=TRADE_SUCCESS');
      expect(arrivals[1]).toContain('notify_id=nid-forged');
      expect(lines.some((l) => l.includes('通知验签失败') && l.includes('nid-forged'))).toBe(true);
    });

    it('does not let an attacker forge log lines through the fields it logs', async () => {
      const lines = capture();
      await notify({ out_trade_no: 'x\nFAKE LINE ALIPAY_OUTBOUND_DOWN', notify_id: 'a b\n[ERROR] fake', trade_status: 'T\nX', sign: 'garbage' });
      const arrival = lines.find((l) => l.includes('收到支付宝通知'))!;
      expect(arrival).toBeDefined();
      expect(arrival).not.toContain('\n');
      expect(arrival).not.toContain(' fake');
      expect(arrival).not.toContain('FAKE LINE ALIPAY_OUTBOUND_DOWN');
      expect(lines.every((l) => !l.includes('\n'))).toBe(true);
    });
  });

  // ------------------------------------------------------------ 套餐
  describe('GET /billing/packages', () => {
    it('returns the four active packages with code, name, points and price, from the server', async () => {
      const res = await request(ctx.baseUrl).get('/api/billing/packages').set(auth);
      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        { code: 'starter', name: '入门包', points: 100, priceCents: 100 },
        { code: 'standard', name: '标准包', points: 1200, priceCents: 1000 },
        { code: 'premium', name: '高级包', points: 3000, priceCents: 2500 },
        { code: 'professional', name: '专业包', points: 5000, priceCents: 4000 },
      ]);
    });

    it('leaves out packages that are switched off', async () => {
      await ds!.query(`UPDATE credit_packages SET is_active = false WHERE code = 'starter'`);
      const res = await request(ctx.baseUrl).get('/api/billing/packages').set(auth);
      expect(res.body.map((p: { code: string }) => p.code)).toEqual(['standard', 'premium', 'professional']);
    });
  });

  // ------------------------------------------------------------ 已退役的接口
  describe('retired endpoints', () => {
    it.each([
      ['POST', '/api/billing/topup'],
      ['POST', '/api/billing/wechatpay/create-order'],
      ['POST', '/api/billing/wechatpay/notify'],
    ])('%s %s no longer exists', async (method, path) => {
      const res = await request(ctx.baseUrl)[method.toLowerCase() as 'post'](path).set(auth).send({ amountCents: 1000, platform: 'android' });
      expect(res.status).toBe(404);
      expect(await orders().count()).toBe(0);
    });

    it('keeps the balance endpoint and the Apple IAP endpoint', async () => {
      expect((await request(ctx.baseUrl).get('/api/billing/quota').set(auth)).body).toEqual({ balance: 0, estimatedReplies: 0 });
      // IAP 没有真实的 Apple 沙箱可连，这里只确认路由还在（没有收据时按参数校验返回 400，而不是 404）
      expect((await request(ctx.baseUrl).post('/api/billing/iap/verify').set(auth).send({})).status).toBe(400);
    });
  });
});
