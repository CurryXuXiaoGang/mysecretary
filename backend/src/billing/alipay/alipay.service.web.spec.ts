import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createVerify } from 'crypto';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AlipayService, ALIPAY_SANDBOX_GATEWAY, WEB_ALIPAY_SETTINGS } from './alipay.service';
import { fakeConfig, successNotification, testKeys, validSettings, webNotification, webSettings, TEST_APP_ID, TEST_NOTIFY_URL, TEST_SELLER_ID, TEST_WEB_APP_ID } from './testing/alipay-test-kit';

// 这些用例故意走出错的路，日志别刷到测试输出里；要看日志的用例在后面另设
beforeEach(() => {
  for (const level of ['warn', 'error'] as const) vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const both = (overrides: Record<string, string | undefined> = {}) => new AlipayService(fakeConfig('production', { ...webSettings(), ...overrides }));
const phoneOnly = () => new AlipayService(fakeConfig('production', validSettings()));
const failure = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    return (e as Error).message;
  }
  return '';
};
type Sdk = { exec: (...args: unknown[]) => Promise<unknown> };
const sdks = (service: AlipayService) => service as unknown as { sdk: Sdk; web: Sdk };
const refund = { outTradeNo: 'ap1web', amountCents: 500, outRequestNo: 'rf-1', reason: '用户申请退款' };

describe('网页支付宝应用的配置', () => {
  it('三项都填了，网页订单有应用可用', () => {
    expect(both().canServe('web')).toBe(true);
    expect(both().canServe('android')).toBe(true);
  });

  it('一项都没填照常启动，手机的照常可用', () => {
    expect(phoneOnly().canServe('web')).toBe(false);
    expect(phoneOnly().canServe('android')).toBe(true);
    expect(phoneOnly().enabled).toBe(true);
  });

  it('读得到 config.yaml 里嵌套的写法', () => {
    const { 'web.app_id': app_id, 'web.app_private_key': app_private_key, 'web.alipay_public_key': alipay_public_key, ...phone } = webSettings();
    const config = new ConfigService({ app: { mode: 'production' }, alipay: { ...phone, web: { app_id, app_private_key, alipay_public_key } } });
    expect(new AlipayService(config).canServe('web')).toBe(true);
  });

  it.each(WEB_ALIPAY_SETTINGS)('少了 alipay.%s 就拒绝启动，只点名缺的，不带值', (missing) => {
    const message = failure(() => both({ [missing]: '' }));
    expect(message).toContain(`alipay.${missing}`);
    for (const other of WEB_ALIPAY_SETTINGS.filter((k) => k !== missing)) expect(message).not.toContain(`alipay.${other}`);
    expect(message).not.toContain(TEST_WEB_APP_ID);
    for (const key of [testKeys.webPrivate, testKeys.appPrivatePkcs1]) expect(message).not.toContain(key.slice(0, 40));
  });

  it('还是占位符的算没填：全是占位符照常启动，只换了一项的点名另外两项', () => {
    const placeholders = { 'web.app_id': 'YOUR_ALIPAY_WEB_APP_ID', 'web.app_private_key': 'YOUR_KEY', 'web.alipay_public_key': 'YOUR_KEY' };
    expect(both(placeholders).canServe('web')).toBe(false);
    const message = failure(() => both({ ...placeholders, 'web.app_id': TEST_WEB_APP_ID }));
    expect(message).toContain('alipay.web.app_private_key');
    expect(message).toContain('alipay.web.alipay_public_key');
  });

  it('开发模式里手机那五项留着模板的占位符，也能启动', () => {
    const template = { app_id: 'YOUR_ALIPAY_APP_ID', app_private_key: 'YOUR_ALIPAY_APP_PRIVATE_KEY', alipay_public_key: 'YOUR_ALIPAY_PUBLIC_KEY', seller_id: 'YOUR_ALIPAY_SELLER_ID', notify_url: 'https://your-domain.com/x' };
    expect(new AlipayService(fakeConfig('dev_test', template)).enabled).toBe(false);
  });

  it.each(['app_private_key', 'web.app_private_key'] as const)('alipay.%s 只贴了 PEM 的头尾：报错点名这一项，不带内容', (key) => {
    const message = failure(() => both({ [key]: '-----BEGIN PRIVATE KEY-----\n-----END PRIVATE KEY-----' }));
    expect(message).toContain(`alipay.${key} `);
    expect(message).not.toContain('-----');
  });

  it('两个应用 ID 一样就拒绝启动', () => {
    expect(failure(() => both({ 'web.app_id': TEST_APP_ID }))).toContain('alipay.web.app_id');
  });

  it('网页的密钥不能用，点名的是网页那一项', () => {
    expect(failure(() => both({ 'web.app_private_key': 'bm90IGEga2V5' }))).toContain('alipay.web.app_private_key');
    expect(failure(() => both({ 'web.alipay_public_key': 'bm90IGEga2V5' }))).toContain('alipay.web.alipay_public_key');
  });
});

describe('网页的付款地址', () => {
  const order = { outTradeNo: 'ap1web', amountCents: 1000, subject: '我的秘书-点数充值', expiresAt: new Date('2026-12-30T13:00:00Z') };

  it('用网页应用签名；付完回充值页，返回地址不带参数', () => {
    const url = new URL(both().createWebPayUrl(order));
    expect(url.origin + url.pathname).toBe(ALIPAY_SANDBOX_GATEWAY);
    const q = url.searchParams;
    expect(q.get('method')).toBe('alipay.trade.page.pay');
    expect(q.get('app_id')).toBe(TEST_WEB_APP_ID);
    expect(q.get('notify_url')).toBe(TEST_NOTIFY_URL);
    expect(q.get('return_url')).toBe('https://mysecretary.curryxu.com/billing');
    expect(JSON.parse(q.get('biz_content')!)).toEqual({
      out_trade_no: 'ap1web', total_amount: '10.00', subject: '我的秘书-点数充值', product_code: 'FAST_INSTANT_TRADE_PAY', time_expire: '2026-12-30 21:00:00',
    });
    const content = [...q.keys()].filter((k) => k !== 'sign').sort().map((k) => `${k}=${q.get(k)}`).join('&');
    expect(createVerify('RSA-SHA256').update(content, 'utf8').verify(testKeys.webPublicPem, q.get('sign')!, 'base64')).toBe(true);
  });

  it('没开通时生成不了', () => {
    expect(() => phoneOnly().createWebPayUrl(order)).toThrow(/alipay\.web/);
  });
});

describe('查单、关单、退款用订单自己的应用', () => {
  const calls: [string, (s: AlipayService, platform?: string) => Promise<unknown>][] = [
    ['查单', (s, p) => s.queryTrade('ap1web', p)],
    ['关单', (s, p) => s.closeTrade('ap1web', p)],
    ['退款', (s, p) => s.refundTrade(refund, p)],
    ['查退款', (s, p) => s.queryRefund('ap1web', 'rf-1', p)],
  ];

  it.each(calls)('%s：网页订单只找网页应用，手机订单只找手机应用', async (_name, run) => {
    const service = both();
    const phone = vi.spyOn(sdks(service).sdk, 'exec').mockResolvedValue({ code: '10000' });
    const web = vi.spyOn(sdks(service).web, 'exec').mockResolvedValue({ code: '10000' });
    await run(service, 'web');
    expect([phone.mock.calls.length, web.mock.calls.length]).toEqual([0, 1]);
    await run(service, 'android');
    await run(service);
    expect([phone.mock.calls.length, web.mock.calls.length]).toEqual([2, 1]);
  });

  it('网页应用没配置：都回「还不知道」，订单不会被动', async () => {
    const service = phoneOnly();
    expect((await service.queryTrade('ap1web', 'web')).state).toBe('unknown');
    expect(await service.closeTrade('ap1web', 'web')).toBe('failed');
    expect((await service.refundTrade(refund, 'web')).result).toBe('unknown');
    expect(await service.queryRefund('ap1web', 'rf-1', 'web')).toBe('unknown');
  });

  it('支付宝的回答没通过验签：日志只说验签失败，不带签名和回答里的内容', async () => {
    const service = both();
    // 和 SDK 抛出来的一字不差（alipay-sdk 的 checkResponseSign）：它把签名和整段回答都写进了错误信息
    const error = Object.assign(new Error(`验签失败，服务端返回的 sign: 'c2lnbg==' 无效, validateStr: '{"code":"10000","buyer_logon_id":"138****0000"}'`), { name: 'AlipayRequestError' });
    vi.spyOn(sdks(service).web, 'exec').mockRejectedValue(error);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect((await service.queryTrade('ap1web', 'web')).state).toBe('unknown');
    expect(await service.closeTrade('ap1web', 'web')).toBe('failed');
    expect((await service.refundTrade(refund, 'web')).result).toBe('unknown');
    expect(await service.queryRefund('ap1web', 'rf-1', 'web')).toBe('unknown');
    expect(warn.mock.calls).toHaveLength(4);
    for (const line of warn.mock.calls.map(String)) {
      expect(line).toContain('验签失败');
      for (const leaked of ['c2lnbg==', 'buyer_logon_id', '138****0000']) expect(line).not.toContain(leaked);
    }
  });

  const down = () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    return () => error.mock.calls.filter((c) => String(c[0]).includes('ALIPAY_OUTBOUND_DOWN')).length;
  };
  const offline = new Error('HttpClient Request error: ETIMEDOUT');

  it('连不上支付宝时两个应用一起计数', async () => {
    const service = both();
    vi.spyOn(sdks(service).sdk, 'exec').mockRejectedValue(offline);
    vi.spyOn(sdks(service).web, 'exec').mockRejectedValue(offline);
    const alerts = down();
    for (let i = 0; i < 3; i++) await service.queryTrade('o1');
    await service.queryTrade('ap1web', 'web');
    expect(alerts()).toBe(0);
    await service.queryTrade('ap1web', 'web');
    expect(alerts()).toBe(1);
  });

  it('网页应用没配置时查网页订单，不会把连不上的次数清零', async () => {
    const service = phoneOnly();
    vi.spyOn(sdks(service).sdk, 'exec').mockRejectedValue(offline);
    const alerts = down();
    for (let i = 0; i < 4; i++) await service.queryTrade('o1');
    await service.queryTrade('ap1web', 'web');
    await service.queryTrade('o1');
    expect(alerts()).toBe(1);
  });
});

describe('两个应用的通知分开认', () => {
  it('各用各的支付宝公钥验签', () => {
    for (const params of [successNotification(), webNotification()]) {
      expect(both().verifyNotify(params)).toBe(true);
      expect(both().matchesMerchant(params)).toBe(true);
    }
  });

  it('写着手机应用、签名却是网页那边的，验不过；反过来也一样', () => {
    expect(both().verifyNotify(webNotification({ app_id: TEST_APP_ID }))).toBe(false);
    expect(both().verifyNotify(successNotification({ app_id: TEST_WEB_APP_ID }))).toBe(false);
  });

  it('不认识的应用、没开通的网页应用都验不过', () => {
    expect(both().verifyNotify(webNotification({ app_id: '2021999999999999' }))).toBe(false);
    expect(both().matchesMerchant({ app_id: '2021999999999999', seller_id: TEST_SELLER_ID })).toBe(false);
    expect(phoneOnly().verifyNotify(webNotification())).toBe(false);
    expect(phoneOnly().matchesMerchant(webNotification())).toBe(false);
  });

  it('订单在哪下的，就只认哪个应用的通知', () => {
    expect(both().isAppOf('web', TEST_WEB_APP_ID)).toBe(true);
    expect(both().isAppOf('android', TEST_APP_ID)).toBe(true);
    expect(both().isAppOf('web', TEST_APP_ID)).toBe(false);
    expect(both().isAppOf('android', TEST_WEB_APP_ID)).toBe(false);
    expect(phoneOnly().isAppOf('web', TEST_APP_ID)).toBe(false);
    expect(phoneOnly().isAppOf('web', undefined)).toBe(false);
  });
});
