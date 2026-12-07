import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { AlipayService } from './alipay.service';
import { fakeConfig, validSettings } from './testing/alipay-test-kit';

afterEach(() => vi.restoreAllMocks());

describe('AlipayService.refundTrade（全额退款）', () => {
  let service: AlipayService;
  const stubExec = (impl: (...args: unknown[]) => unknown) =>
    vi.spyOn((service as unknown as { sdk: { exec: unknown } }).sdk, 'exec' as never).mockImplementation(impl as never);
  const input = { outTradeNo: 'ap1abc', amountCents: 500, outRequestNo: 'rf-7', reason: '用户申请退款' };

  beforeEach(() => {
    service = new AlipayService(fakeConfig('production', validSettings()));
  });

  it('按订单金额（元，两位小数）、订单号和固定的退款请求号向支付宝发起 alipay.trade.refund', async () => {
    const exec = stubExec(async () => ({ code: '10000', fundChange: 'Y' }));

    await service.refundTrade(input);

    expect(exec).toHaveBeenCalledWith(
      'alipay.trade.refund',
      { bizContent: { outTradeNo: 'ap1abc', refundAmount: '5.00', outRequestNo: 'rf-7', refundReason: '用户申请退款' } },
      { validateSign: true },
    );
  });

  it('接口受理成功且资金发生变化（fund_change=Y）：成功', async () => {
    stubExec(async () => ({ code: '10000', fundChange: 'Y' }));
    expect(await service.refundTrade(input)).toEqual({ result: 'success' });
  });

  it('接口受理成功但资金没变化（fund_change 是 N 或缺失）：结果不确定，要用同一个请求号再确认', async () => {
    stubExec(async () => ({ code: '10000', fundChange: 'N' }));
    expect((await service.refundTrade(input)).result).toBe('unknown');
    stubExec(async () => ({ code: '10000' }));
    expect((await service.refundTrade(input)).result).toBe('unknown');
  });

  it.each([
    ['商家余额不足', 'ACQ.SELLER_BALANCE_NOT_ENOUGH'],
    ['交易状态不允许退款', 'ACQ.TRADE_STATUS_ERROR'],
    ['退款金额超过订单金额', 'ACQ.REFUND_AMT_NOT_EQUAL_TOTAL'],
  ])('支付宝明确拒绝（%s）：rejected，并带回错误码', async (_name, subCode) => {
    stubExec(async () => ({ code: '40004', msg: 'Business Failed', subCode, subMsg: 'x' }));
    expect(await service.refundTrade(input)).toEqual({ result: 'rejected', subCode });
  });

  it('支付宝系统错误（code 20000）不算明确拒绝：unknown', async () => {
    stubExec(async () => ({ code: '20000', msg: 'Service Currently Unavailable', subCode: 'aop.ACQ.SYSTEM_ERROR' }));
    expect((await service.refundTrade(input)).result).toBe('unknown');
  });

  it('请求超时或连不上：unknown，不向外抛', async () => {
    stubExec(async () => {
      throw new Error('HttpClient Request error: ETIMEDOUT');
    });
    expect((await service.refundTrade(input)).result).toBe('unknown');
  });

  it('响应验签失败等异常：unknown，不向外抛', async () => {
    stubExec(async () => {
      throw new Error('验签失败');
    });
    expect((await service.refundTrade(input)).result).toBe('unknown');
  });
});

describe('AlipayService.queryRefund（用同一个请求号确认退款结果）', () => {
  let service: AlipayService;
  const stubExec = (impl: (...args: unknown[]) => unknown) =>
    vi.spyOn((service as unknown as { sdk: { exec: unknown } }).sdk, 'exec' as never).mockImplementation(impl as never);

  beforeEach(() => {
    service = new AlipayService(fakeConfig('production', validSettings()));
  });

  it('向支付宝发起 alipay.trade.fastpay.refund.query', async () => {
    const exec = stubExec(async () => ({ code: '10000', refundStatus: 'REFUND_SUCCESS' }));
    await service.queryRefund('ap1abc', 'rf-7');
    expect(exec).toHaveBeenCalledWith('alipay.trade.fastpay.refund.query', { bizContent: { outTradeNo: 'ap1abc', outRequestNo: 'rf-7' } }, { validateSign: true });
  });

  it('只有 refund_status=REFUND_SUCCESS 才算退款成功', async () => {
    stubExec(async () => ({ code: '10000', refundStatus: 'REFUND_SUCCESS' }));
    expect(await service.queryRefund('ap1abc', 'rf-7')).toBe('success');
  });

  it('查不到这个退款请求（没有 refund_status 或交易不存在）：not_found，说明之前的请求没有生效', async () => {
    stubExec(async () => ({ code: '10000' }));
    expect(await service.queryRefund('ap1abc', 'rf-7')).toBe('not_found');
    stubExec(async () => ({ code: '40004', subCode: 'ACQ.TRADE_NOT_EXIST' }));
    expect(await service.queryRefund('ap1abc', 'rf-7')).toBe('not_found');
  });

  it('其他错误、超时：unknown，不向外抛', async () => {
    stubExec(async () => ({ code: '20000', subCode: 'aop.ACQ.SYSTEM_ERROR' }));
    expect(await service.queryRefund('ap1abc', 'rf-7')).toBe('unknown');
    stubExec(async () => {
      throw new Error('ETIMEDOUT');
    });
    expect(await service.queryRefund('ap1abc', 'rf-7')).toBe('unknown');
  });
});
