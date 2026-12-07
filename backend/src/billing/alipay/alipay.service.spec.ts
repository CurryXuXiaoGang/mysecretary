import { describe, it, expect, vi, afterEach } from 'vitest';
import { createVerify } from 'crypto';
import { Logger } from '@nestjs/common';
import { AlipayService, isConnectivityError, mapTradeStatus } from './alipay.service';
import { centsToYuanString, formatBeijingTime, yuanStringToCents } from './alipay.util';
import { fakeConfig, signWithKey, strangerPrivateKey, successNotification, testKeys, validSettings, TEST_APP_ID, TEST_NOTIFY_URL } from './testing/alipay-test-kit';

afterEach(() => vi.restoreAllMocks());

const production = (overrides: Record<string, string | undefined> = {}) => new AlipayService(fakeConfig('production', { ...validSettings(), ...overrides }));

describe('AlipayService configuration', () => {
  it('is enabled when all five required settings are present', () => {
    expect(production().enabled).toBe(true);
  });

  it('refuses to start in production billing mode when settings are missing, naming only the missing ones', () => {
    const settings = { ...validSettings(), app_id: '', notify_url: undefined };
    let message = '';
    try {
      new AlipayService(fakeConfig('production', settings));
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('alipay.app_id');
    expect(message).toContain('alipay.notify_url');
    expect(message).not.toContain('alipay.seller_id');
    expect(message).not.toContain(testKeys.appPrivatePkcs1.slice(0, 30));
  });

  it('does not start without any payment settings in production mode, and lists all five', () => {
    expect(() => new AlipayService(fakeConfig('production', {}))).toThrow(
      /alipay\.app_id.*alipay\.app_private_key.*alipay\.alipay_public_key.*alipay\.seller_id.*alipay\.notify_url/,
    );
  });

  it('starts disabled in development billing mode without settings, and refuses to create payments', () => {
    const service = new AlipayService(fakeConfig('dev_test', {}));
    expect(service.enabled).toBe(false);
    expect(() => service.createAppPayString({ outTradeNo: 'x', amountCents: 100, subject: 's', expiresAt: new Date() })).toThrow(/没有配置/);
    expect(service.verifyNotify(successNotification())).toBe(false);
    expect(service.matchesMerchant({ app_id: TEST_APP_ID })).toBe(false);
  });

  it('works in development mode too when settings are given (for trying the sandbox locally)', () => {
    expect(new AlipayService(fakeConfig('dev_test', validSettings())).enabled).toBe(true);
  });

  it('accepts the application private key as a PEM with headers and line breaks', () => {
    expect(production({ app_private_key: testKeys.appPrivatePkcs1Pem }).enabled).toBe(true);
  });

  it('fails at startup, naming the setting, when the private key cannot sign', () => {
    expect(() => production({ app_private_key: 'bm90IGEga2V5' })).toThrow(/alipay\.app_private_key/);
  });

  it('accepts the application private key in either PKCS#1 or PKCS#8 form', () => {
    expect(production({ app_private_key: testKeys.appPrivatePkcs1 }).enabled).toBe(true);
    expect(production({ app_private_key: testKeys.appPrivatePkcs8 }).enabled).toBe(true);
  });

  it("fails at startup, naming the setting, when Alipay's public key is not a key", () => {
    expect(() => production({ alipay_public_key: 'bm90IGEga2V5' })).toThrow(/alipay\.alipay_public_key/);
  });

  it('uses the production gateway unless one is configured', () => {
    const gatewayOf = (s: AlipayService) => (s as unknown as { sdk: { config: { gateway: string } } }).sdk.config.gateway;
    expect(gatewayOf(production({ gateway: undefined }))).toBe('https://openapi.alipay.com/gateway.do');
    expect(gatewayOf(production())).toBe('https://openapi-sandbox.dl.alipaydev.com/gateway.do');
  });
});

describe('AlipayService.createAppPayString', () => {
  const order = { outTradeNo: 'ap7abc', amountCents: 500, subject: '我的秘书-点数充值', expiresAt: new Date('2026-12-01T13:30:00.000Z') };

  it('returns a signed payment string with the order, the notification URL and a Beijing-time expiry', () => {
    const q = new URLSearchParams(production().createAppPayString(order));
    expect(q.get('method')).toBe('alipay.trade.app.pay');
    expect(q.get('app_id')).toBe(TEST_APP_ID);
    expect(q.get('sign_type')).toBe('RSA2');
    expect(q.get('notify_url')).toBe(TEST_NOTIFY_URL);
    expect(JSON.parse(q.get('biz_content')!)).toEqual({
      out_trade_no: 'ap7abc',
      total_amount: '5.00',
      subject: '我的秘书-点数充值',
      product_code: 'QUICK_MSECURITY_PAY',
      time_expire: '2026-12-01 21:30:00',
    });
  });

  it('is signed with the application private key (verifiable with the matching public key) and never contains it', () => {
    const str = production().createAppPayString(order);
    const q = new URLSearchParams(str);
    const content = [...q.entries()]
      .filter(([k]) => k !== 'sign')
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${k}=${v}`)
      .join('&');
    expect(createVerify('RSA-SHA256').update(content, 'utf8').verify(testKeys.appPublicPem, q.get('sign')!, 'base64')).toBe(true);
    expect(str).not.toContain(testKeys.appPrivatePkcs1.slice(0, 40));
  });

  it('does not depend on the process time zone', () => {
    const before = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const q = new URLSearchParams(production().createAppPayString(order));
      expect(JSON.parse(q.get('biz_content')!).time_expire).toBe('2026-12-01 21:30:00');
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});

describe('AlipayService.verifyNotify and matchesMerchant', () => {
  const service = production();

  it('accepts a correctly signed notification', () => {
    expect(service.verifyNotify(successNotification())).toBe(true);
  });

  it('rejects a changed amount, a changed order number and a missing signature', () => {
    const good = successNotification();
    expect(service.verifyNotify({ ...good, total_amount: '0.01' })).toBe(false);
    expect(service.verifyNotify({ ...good, out_trade_no: 'someone-else' })).toBe(false);
    const { sign: _sign, ...unsigned } = good;
    expect(service.verifyNotify(unsigned)).toBe(false);
  });

  it('rejects a notification signed with some other private key, and one with a garbage signature', () => {
    const { sign: _sign, sign_type: _type, ...fields } = successNotification();
    expect(service.verifyNotify(signWithKey(fields, strangerPrivateKey))).toBe(false);
    expect(service.verifyNotify({ ...fields, sign_type: 'RSA2', sign: 'AAAA' })).toBe(false);
  });

  it('verifies fields containing Chinese text and special characters as Express delivers them (already decoded)', () => {
    expect(service.verifyNotify(successNotification({ subject: '我的秘书 点数充值 100%&=+' }))).toBe(true);
  });

  it('answers false instead of throwing for an empty or nonsensical body', () => {
    expect(service.verifyNotify({})).toBe(false);
    expect(service.verifyNotify({ sign: 123, sign_type: {} } as Record<string, unknown>)).toBe(false);
  });

  it("matches only our own application id and seller id (taken from configuration, not from the notification's claims)", () => {
    expect(service.matchesMerchant({ app_id: TEST_APP_ID, seller_id: '2088000000000000' })).toBe(true);
    expect(service.matchesMerchant({ app_id: '2021999999999999', seller_id: '2088000000000000' })).toBe(false);
    expect(service.matchesMerchant({ app_id: TEST_APP_ID, seller_id: '2088111111111111' })).toBe(false);
    expect(service.matchesMerchant({ app_id: TEST_APP_ID })).toBe(false);
  });
});

describe('AlipayService.queryTrade', () => {
  const service = production();
  const stubExec = (impl: (...args: unknown[]) => unknown) => vi.spyOn((service as unknown as { sdk: { exec: unknown } }).sdk, 'exec' as never).mockImplementation(impl as never);

  it.each([
    ['TRADE_SUCCESS', 'paid'],
    ['TRADE_FINISHED', 'paid'],
    ['WAIT_BUYER_PAY', 'pending'],
    ['TRADE_CLOSED', 'closed'],
    ['SOMETHING_NEW', 'unknown'],
    [undefined, 'unknown'],
  ])('maps trade status %s to %s', async (status, expected) => {
    stubExec(async () => ({ code: '10000', tradeStatus: status, tradeNo: 'T1', outTradeNo: 'o1', totalAmount: '5.00' }));
    expect((await service.queryTrade('o1')).state).toBe(expected);
  });

  it('returns the trade number and the amount in cents, and asks the SDK to validate the response signature', async () => {
    const exec = stubExec(async () => ({ code: '10000', tradeStatus: 'TRADE_SUCCESS', tradeNo: 'T1', totalAmount: '10.50' }));
    const snap = await service.queryTrade('o1');
    expect(snap).toMatchObject({ state: 'paid', tradeNo: 'T1', totalAmountCents: 1050, outTradeNo: 'o1' });
    expect(exec).toHaveBeenCalledWith('alipay.trade.query', { bizContent: { outTradeNo: 'o1' } }, { validateSign: true });
  });

  it('maps "trade does not exist" to not_exist and other business errors to unknown', async () => {
    stubExec(async () => ({ code: '40004', subCode: 'ACQ.TRADE_NOT_EXIST' }));
    expect((await service.queryTrade('o1')).state).toBe('not_exist');
    stubExec(async () => ({ code: '40004', subCode: 'isv.invalid-signature' }));
    expect((await service.queryTrade('o1')).state).toBe('unknown');
  });

  it('never throws: a network error or a bad response signature becomes unknown, so the order stays pending', async () => {
    stubExec(async () => {
      throw new Error('HttpClient Request error: ETIMEDOUT');
    });
    expect(await service.queryTrade('o1')).toMatchObject({ state: 'unknown', detail: 'error' });
  });

  it('does not put secrets in the log when a query fails', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    stubExec(async () => {
      throw new Error('boom');
    });
    await service.queryTrade('ap-log-1');
    const logged = warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(logged).toContain('ap-log-1');
    expect(logged).not.toContain(testKeys.appPrivatePkcs1.slice(0, 40));
  });
});

describe('AlipayService.closeTrade', () => {
  const service = production();
  const stubExec = (impl: (...args: unknown[]) => unknown) => vi.spyOn((service as unknown as { sdk: { exec: unknown } }).sdk, 'exec' as never).mockImplementation(impl as never);

  it('reports closed, not_exist (nothing to close) and failed, and never throws', async () => {
    const exec = stubExec(async () => ({ code: '10000' }));
    expect(await service.closeTrade('o1')).toBe('closed');
    expect(exec).toHaveBeenCalledWith('alipay.trade.close', { bizContent: { outTradeNo: 'o1' } }, { validateSign: true });
    stubExec(async () => ({ code: '40004', subCode: 'ACQ.TRADE_NOT_EXIST' }));
    expect(await service.closeTrade('o1')).toBe('not_exist');
    stubExec(async () => ({ code: '40004', subCode: 'ACQ.TRADE_STATUS_ERROR' }));
    expect(await service.closeTrade('o1')).toBe('failed');
    stubExec(async () => {
      throw new Error('network');
    });
    expect(await service.closeTrade('o1')).toBe('failed');
  });
});

describe('alipay helpers', () => {
  it('formats cents as a two-decimal yuan string and rejects bad input', () => {
    expect(centsToYuanString(500)).toBe('5.00');
    expect(centsToYuanString(1)).toBe('0.01');
    expect(centsToYuanString(100000)).toBe('1000.00');
    expect(() => centsToYuanString(1.5)).toThrow();
    expect(() => centsToYuanString(-1)).toThrow();
  });

  it('parses yuan strings into cents without floating point, and refuses anything else', () => {
    expect(yuanStringToCents('5.00')).toBe(500);
    expect(yuanStringToCents('5')).toBe(500);
    expect(yuanStringToCents('0.1')).toBe(10);
    expect(yuanStringToCents('19.99')).toBe(1999);
    for (const bad of ['5.001', '-1', '', 'abc', '1e3', undefined, 5]) expect(yuanStringToCents(bad)).toBeNull();
  });

  it('formats Beijing time from a UTC instant', () => {
    expect(formatBeijingTime(new Date('2026-12-31T16:30:05.000Z'))).toBe('2027-01-01 00:30:05');
  });

  it('maps trade statuses with a single explicit table', () => {
    expect(mapTradeStatus('TRADE_SUCCESS')).toBe('paid');
    expect(mapTradeStatus('nope')).toBe('unknown');
  });
});

describe('AlipayService outbound health (an alert when the gateway cannot be reached for a while)', () => {
  const timeout = () => new Error('HttpClient Request error: Connect Timeout Error (attempted addresses: 110.75.236.202:443)');
  const setup = () => {
    const service = production();
    const exec = vi.spyOn((service as unknown as { sdk: { exec: unknown } }).sdk, 'exec' as never);
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    return { service, exec, error, log };
  };
  const alerts = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter((c) => String(c[0]).includes('ALIPAY_OUTBOUND_DOWN'));

  it('stays quiet for the first four connection failures and raises one ERROR on the fifth in a row', async () => {
    const { service, exec, error } = setup();
    exec.mockRejectedValue(timeout() as never);
    for (let i = 0; i < 4; i++) await service.queryTrade('o1');
    expect(alerts(error)).toHaveLength(0);
    await service.queryTrade('o1');
    expect(alerts(error)).toHaveLength(1);
    expect(String(alerts(error)[0][0])).toContain('连续 5 次');
  });

  it('does not repeat the alert on every further failure, but reminds again after ten minutes', async () => {
    const { service, exec, error } = setup();
    exec.mockRejectedValue(timeout() as never);
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    for (let i = 0; i < 5; i++) await service.queryTrade('o1');
    for (let i = 0; i < 20; i++) await service.queryTrade('o1');
    expect(alerts(error)).toHaveLength(1);

    now.mockReturnValue(1_000_000 + 10 * 60_000 + 1);
    await service.queryTrade('o1');
    expect(alerts(error)).toHaveLength(2);
    expect(String(alerts(error)[1][0])).toContain('已持续约 10 分钟');
  });

  it('counts only consecutive failures: any answer from Alipay, even a business error, starts the count over', async () => {
    const { service, exec, error } = setup();
    for (let round = 0; round < 3; round++) {
      exec.mockRejectedValue(timeout() as never);
      for (let i = 0; i < 4; i++) await service.queryTrade('o1');
      exec.mockResolvedValue({ code: '40004', subCode: 'ACQ.SYSTEM_ERROR' } as never);
      await service.queryTrade('o1');
    }
    expect(alerts(error)).toHaveLength(0);
  });

  it('does not count a bad response signature or a malformed answer as being unreachable', async () => {
    const { service, exec, error } = setup();
    exec.mockRejectedValue(new Error('验签失败') as never);
    for (let i = 0; i < 10; i++) await service.queryTrade('o1');
    expect(alerts(error)).toHaveLength(0);
  });

  it('closing a trade counts too, and queries and closes share the same count', async () => {
    const { service, exec, error } = setup();
    exec.mockRejectedValue(timeout() as never);
    for (let i = 0; i < 3; i++) await service.queryTrade('o1');
    for (let i = 0; i < 2; i++) await service.closeTrade('o1');
    expect(alerts(error)).toHaveLength(1);
  });

  it('says once that the connection is back, after an alert, and not after an ordinary hiccup', async () => {
    const { service, exec, log } = setup();
    exec.mockRejectedValue(timeout() as never);
    for (let i = 0; i < 2; i++) await service.queryTrade('o1');
    exec.mockResolvedValue({ code: '10000', tradeStatus: 'TRADE_SUCCESS' } as never);
    await service.queryTrade('o1');
    expect(log.mock.calls.filter((c) => String(c[0]).includes('ALIPAY_OUTBOUND_RECOVERED'))).toHaveLength(0);

    exec.mockRejectedValue(timeout() as never);
    for (let i = 0; i < 6; i++) await service.queryTrade('o1');
    exec.mockResolvedValue({ code: '10000', tradeStatus: 'TRADE_SUCCESS' } as never);
    await service.queryTrade('o1');
    await service.queryTrade('o1');
    expect(log.mock.calls.filter((c) => String(c[0]).includes('ALIPAY_OUTBOUND_RECOVERED'))).toHaveLength(1);
  });

  it('keeps counting from zero after a recovery: a new outage needs five failures again', async () => {
    const { service, exec, error } = setup();
    exec.mockRejectedValue(timeout() as never);
    for (let i = 0; i < 5; i++) await service.queryTrade('o1');
    exec.mockResolvedValue({ code: '10000', tradeStatus: 'TRADE_SUCCESS' } as never);
    await service.queryTrade('o1');
    exec.mockRejectedValue(timeout() as never);
    for (let i = 0; i < 4; i++) await service.queryTrade('o1');
    expect(alerts(error)).toHaveLength(1);
    await service.queryTrade('o1');
    expect(alerts(error)).toHaveLength(2);
  });
});

describe('isConnectivityError', () => {
  it.each([
    ['AlipayRequestError: HttpClient Request error: Connect Timeout Error (attempted addresses: 1.2.3.4:443)', true],
    ['Error: getaddrinfo ENOTFOUND openapi.alipay.com', true],
    ['Error: connect ECONNREFUSED 1.2.3.4:443', true],
    ['Error: read ECONNRESET', true],
    ['Error: socket hang up', true],
    ['Error: 验签失败', false],
    ['Error: invalid sign', false],
  ])('classifies %s as %s', (message, expected) => {
    expect(isConnectivityError(new Error(message))).toBe(expected);
  });
});
