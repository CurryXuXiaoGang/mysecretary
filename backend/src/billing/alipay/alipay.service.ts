import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createPublicKey } from 'crypto';
import { AlipaySdk } from 'alipay-sdk';
import { publicUrl } from '../../session/auth-urls';
import { centsToYuanString, formatBeijingTime, normalizeKey, yuanStringToCents } from './alipay.util';

export const ALIPAY_PRODUCTION_GATEWAY = 'https://openapi.alipay.com/gateway.do';
export const ALIPAY_SANDBOX_GATEWAY = 'https://openapi-sandbox.dl.alipaydev.com/gateway.do';

// 生产计费模式下必填的配置项（名字就是 config.yaml 里 alipay: 下的键）
export const REQUIRED_ALIPAY_SETTINGS = ['app_id', 'app_private_key', 'alipay_public_key', 'seller_id', 'notify_url'] as const;

// 网页应用的三项，商家号、网关、通知地址和手机应用共用。一项没填是网页充值还没开通，只填一部分算配错
export const WEB_ALIPAY_SETTINGS = ['web.app_id', 'web.app_private_key', 'web.alipay_public_key'] as const;

export type TradeState = 'paid' | 'pending' | 'closed' | 'not_exist' | 'unknown';

export interface TradeSnapshot {
  state: TradeState;
  outTradeNo: string;
  tradeNo?: string;
  totalAmountCents?: number | null;
  // 支付宝原始的交易状态 / 错误码，只用来写日志
  detail?: string;
}

export type CloseResult = 'closed' | 'not_exist' | 'failed';

// success：资金已退；rejected：支付宝明确拒绝（业务失败，没有退）；unknown：超时、连不上、系统错误，或受理了但资金没变化，结果要再确认
export interface RefundOutcome {
  result: 'success' | 'rejected' | 'unknown';
  subCode?: string;
}

export type RefundQueryResult = 'success' | 'not_found' | 'unknown';

export interface RefundRequest {
  outTradeNo: string;
  amountCents: number;
  // 退款请求号：支付宝靠它做幂等，同一笔退款任何重试都必须用同一个
  outRequestNo: string;
  reason: string;
}

export interface PayOrder {
  outTradeNo: string;
  amountCents: number;
  subject: string;
  expiresAt: Date;
}

@Injectable()
export class AlipayService {
  private readonly logger = new Logger(AlipayService.name);

  // 出网健康：本服务向支付宝发请求时"连不上"（连接超时、拒绝、DNS 失败等）连续出现多次，就打一条醒目的 ERROR，
  // 邮件告警靠它。这种情况曾经在某个服务任务上持续了 5 个多小时而没人发现（换一个任务就好了）。
  static readonly OUTBOUND_DOWN_THRESHOLD = 5; // 连续这么多次连不上才算"断了"
  static readonly OUTBOUND_DOWN_REPEAT_MS = 10 * 60_000; // 一直断着的话每隔这么久再提醒一次
  private outboundFailures = 0;
  private outboundFailingSince = 0;
  private outboundLastAlert = 0;
  private readonly sdk: AlipaySdk | null; // 手机 App 的应用
  private readonly web: AlipaySdk | null; // 网页的应用，没开通时是 null
  private readonly sellerId: string;
  private readonly notifyUrl: string;

  constructor(private readonly config: ConfigService) {
    // 还是 YOUR_ 开头的占位符算没填，和容器入口（deploy/docker/entrypoint.js）一样
    const get = (key: string) => {
      const value = String(config.get<string>(`alipay.${key}`) ?? '').trim();
      return value.startsWith('YOUR_') ? '' : value;
    };
    const missingOf = (keys: readonly string[]) => keys.filter((key) => !get(key)).map((key) => `alipay.${key}`);
    const missing = missingOf(REQUIRED_ALIPAY_SETTINGS);
    const production = config.get<string>('app.mode', 'production') === 'production';

    this.sellerId = get('seller_id');
    this.notifyUrl = get('notify_url');

    if (missing.length > 0) {
      // 只写缺了哪一项，绝不带任何配置的值
      if (production) throw new Error(`生产计费模式需要支付宝配置，缺少：${missing.join('、')}`);
      this.sdk = null;
      this.web = null;
      return;
    }
    this.sdk = loadSdk(get, '');

    const webMissing = missingOf(WEB_ALIPAY_SETTINGS);
    if (webMissing.length === WEB_ALIPAY_SETTINGS.length) {
      this.web = null;
      return;
    }
    if (webMissing.length > 0) throw new Error(`网页支付宝应用（alipay.web）要么三项都填，要么都不填，缺少：${webMissing.join('、')}`);
    // 订单和通知靠应用 ID 分清是哪一边的
    if (get('web.app_id') === get('app_id')) throw new Error('alipay.web.app_id 和 alipay.app_id 一样：网页要用另建的那个支付宝应用');
    this.web = loadSdk(get, 'web.');
  }

  get enabled(): boolean {
    return this.sdk !== null;
  }

  // 订单在哪下的就归哪个应用管：查单、关单、退款都得用它。不写平台就是手机 App
  private sdkFor(platform?: string): AlipaySdk | null {
    return platform === 'web' ? this.web : this.sdk;
  }

  private requireSdk(platform?: string): AlipaySdk {
    const sdk = this.sdkFor(platform);
    if (!sdk) throw new Error(`支付宝没有配置（alipay.${platform === 'web' ? 'web.' : ''}*）`);
    return sdk;
  }

  // 这个平台的订单，现在有没有应用可用
  canServe(platform: string): boolean {
    return this.sdkFor(platform) !== null;
  }

  // 向支付宝发一次请求，顺便记下连没连上（回了话就算连上，不管业务结果）。应用没配置时不发，也不记
  private async call(platform: string | undefined, method: string, bizContent: Record<string, string>): Promise<Record<string, string>> {
    const sdk = this.requireSdk(platform);
    try {
      const r = (await sdk.exec(method, { bizContent }, { validateSign: true })) as Record<string, string>;
      this.noteOutbound(true);
      return r;
    } catch (err) {
      this.noteOutbound(!isConnectivityError(err));
      throw err;
    }
  }

  // 生成给手机支付宝 SDK 用的、带签名的 orderStr
  createAppPayString(order: PayOrder): string {
    return this.requireSdk().sdkExecute('alipay.trade.app.pay', {
      notifyUrl: this.notifyUrl,
      bizContent: {
        outTradeNo: order.outTradeNo,
        totalAmount: centsToYuanString(order.amountCents),
        subject: order.subject,
        productCode: 'QUICK_MSECURITY_PAY',
        timeExpire: formatBeijingTime(order.expiresAt),
      },
    });
  }

  // 生成网页的付款地址：浏览器打开它就是支付宝的付款页。
  // 付完回到充值页，返回地址不带自己的参数（支付宝不保证原样带回），订单号由支付宝跳回时加上
  createWebPayUrl(order: PayOrder): string {
    return this.requireSdk('web').pageExecute('alipay.trade.page.pay', 'GET', {
      notifyUrl: this.notifyUrl,
      returnUrl: `${publicUrl(this.config)}/billing`,
      bizContent: {
        outTradeNo: order.outTradeNo,
        totalAmount: centsToYuanString(order.amountCents),
        subject: order.subject,
        productCode: 'FAST_INSTANT_TRADE_PAY',
        timeExpire: formatBeijingTime(order.expiresAt),
      },
    });
  }

  // 查单。任何网络、响应验签、格式错误都返回 unknown（调用方让订单保持待付，稍后再查），不向外抛。
  async queryTrade(outTradeNo: string, platform?: string): Promise<TradeSnapshot> {
    try {
      const r = await this.call(platform, 'alipay.trade.query', { outTradeNo });
      if (r.code === '10000') {
        return {
          state: mapTradeStatus(r.tradeStatus),
          outTradeNo,
          tradeNo: r.tradeNo,
          totalAmountCents: yuanStringToCents(r.totalAmount),
          detail: r.tradeStatus,
        };
      }
      if (r.subCode === 'ACQ.TRADE_NOT_EXIST') return { state: 'not_exist', outTradeNo, detail: r.subCode };
      this.logger.warn(`查单失败 out_trade_no=${outTradeNo} code=${r.code} sub_code=${r.subCode}`);
      return { state: 'unknown', outTradeNo, detail: r.subCode ?? r.code };
    } catch (err) {
      this.logger.warn(`查单出错 out_trade_no=${outTradeNo}：${describeError(err)}`);
      return { state: 'unknown', outTradeNo, detail: 'error' };
    }
  }

  // 关闭未付款的交易。交易不存在也算关闭成功（买家根本没发起过支付）。
  async closeTrade(outTradeNo: string, platform?: string): Promise<CloseResult> {
    try {
      const r = await this.call(platform, 'alipay.trade.close', { outTradeNo });
      if (r.code === '10000') return 'closed';
      if (r.subCode === 'ACQ.TRADE_NOT_EXIST') return 'not_exist';
      this.logger.warn(`关单失败 out_trade_no=${outTradeNo} code=${r.code} sub_code=${r.subCode}`);
      return 'failed';
    } catch (err) {
      this.logger.warn(`关单出错 out_trade_no=${outTradeNo}：${describeError(err)}`);
      return 'failed';
    }
  }

  // 全额退款。任何网络、验签、格式错误都返回 unknown（调用方保持「退款中」稍后用同一个请求号再确认），不向外抛。
  async refundTrade(req: RefundRequest, platform?: string): Promise<RefundOutcome> {
    try {
      const r = await this.call(platform, 'alipay.trade.refund', {
        outTradeNo: req.outTradeNo,
        refundAmount: centsToYuanString(req.amountCents),
        outRequestNo: req.outRequestNo,
        refundReason: req.reason,
      });
      if (r.code === '10000') return r.fundChange === 'Y' ? { result: 'success' } : { result: 'unknown', subCode: `fund_change_${r.fundChange ?? 'missing'}` };
      // 20000 是支付宝自己的系统错误，请求可能已经生效，不能当成被拒绝
      if (r.code === '20000') return { result: 'unknown', subCode: r.subCode };
      return { result: 'rejected', subCode: r.subCode ?? r.code };
    } catch (err) {
      this.logger.warn(`退款出错 out_trade_no=${req.outTradeNo} out_request_no=${req.outRequestNo}：${describeError(err)}`);
      return { result: 'unknown', subCode: 'error' };
    }
  }

  // 用同一个退款请求号查退款结果。只有 REFUND_SUCCESS 算成功；查不到说明之前的请求没有生效。
  async queryRefund(outTradeNo: string, outRequestNo: string, platform?: string): Promise<RefundQueryResult> {
    try {
      const r = await this.call(platform, 'alipay.trade.fastpay.refund.query', { outTradeNo, outRequestNo });
      if (r.code === '10000') return r.refundStatus === 'REFUND_SUCCESS' ? 'success' : 'not_found';
      if (r.subCode === 'ACQ.TRADE_NOT_EXIST') return 'not_found';
      this.logger.warn(`退款查询失败 out_trade_no=${outTradeNo} out_request_no=${outRequestNo} code=${r.code} sub_code=${r.subCode}`);
      return 'unknown';
    } catch (err) {
      this.logger.warn(`退款查询出错 out_trade_no=${outTradeNo} out_request_no=${outRequestNo}：${describeError(err)}`);
      return 'unknown';
    }
  }

  // reachable=true：支付宝回了话（不管业务结果如何）；false：连不上。
  private noteOutbound(reachable: boolean): void {
    if (reachable) {
      if (this.outboundFailures >= AlipayService.OUTBOUND_DOWN_THRESHOLD) {
        const minutes = Math.max(1, Math.round((Date.now() - this.outboundFailingSince) / 60_000));
        this.logger.log(`ALIPAY_OUTBOUND_RECOVERED 又能连上支付宝网关了（断了约 ${minutes} 分钟）`);
      }
      this.outboundFailures = 0;
      this.outboundFailingSince = 0;
      this.outboundLastAlert = 0;
      return;
    }
    const now = Date.now();
    if (this.outboundFailures === 0) this.outboundFailingSince = now;
    this.outboundFailures++;
    if (this.outboundFailures < AlipayService.OUTBOUND_DOWN_THRESHOLD) return;
    if (this.outboundLastAlert === 0 || now - this.outboundLastAlert >= AlipayService.OUTBOUND_DOWN_REPEAT_MS) {
      this.outboundLastAlert = now;
      const minutes = Math.max(1, Math.round((now - this.outboundFailingSince) / 60_000));
      this.logger.error(
        `ALIPAY_OUTBOUND_DOWN 连续 ${this.outboundFailures} 次连不上支付宝网关（已持续约 ${minutes} 分钟）：主动查单和关单都会失败，付款只能靠支付宝的异步通知入账。` +
          `这个服务任务到支付宝的网络不通，换一个任务（deploy/restart.sh）通常就能恢复。`,
      );
    }
  }

  // 异步通知验签，用通知写明的那个应用的支付宝公钥。传入 Express 已解码的表单参数。任何异常都按验签失败处理。
  verifyNotify(params: Record<string, unknown>): boolean {
    try {
      return this.sdkOf(params.app_id)?.checkNotifySignV2(params) === true;
    } catch {
      return false;
    }
  }

  private sdkOf(appId: unknown): AlipaySdk | null {
    return [this.sdk, this.web].find((sdk) => sdk !== null && sdk.config.appId === appId) ?? null;
  }

  // 通知里的 app_id 和 seller_id 必须是我们自己的（以配置为准，不信订单里自带的值）
  matchesMerchant(params: Record<string, unknown>): boolean {
    return this.sdkOf(params.app_id) !== null && params.seller_id === this.sellerId;
  }

  // 通知是不是这笔订单自己的应用发来的
  isAppOf(platform: string, appId: unknown): boolean {
    const sdk = this.sdkFor(platform);
    return sdk !== null && sdk.config.appId === appId;
  }
}

// 按一组配置建一个应用。启动时离线检查两把密钥真的能用，格式不对在这里就失败，而不是等到第一个用户付款
function loadSdk(get: (key: string) => string, prefix: '' | 'web.'): AlipaySdk {
  const alipayPublicKey = normalizeKey(get(`${prefix}alipay_public_key`));
  let sdk: AlipaySdk;
  try {
    // 私钥只贴了 PEM 头尾的，SDK 建的时候就抛错，它不说是哪一项配置
    sdk = new AlipaySdk({
      appId: get(`${prefix}app_id`),
      privateKey: normalizeKey(get(`${prefix}app_private_key`)),
      alipayPublicKey,
      gateway: get('gateway') || ALIPAY_PRODUCTION_GATEWAY,
      signType: 'RSA2',
      timeout: 8000,
    });
    sdk.sdkExecute('alipay.trade.app.pay', { bizContent: { outTradeNo: 'startup-check', totalAmount: '0.01', subject: 'startup-check' } });
  } catch {
    throw new Error(`alipay.${prefix}app_private_key 无法用于签名，请检查它是不是完整的 RSA2（2048 位）应用私钥，PKCS#1 和 PKCS#8 两种格式都可以`);
  }
  try {
    createPublicKey({ key: Buffer.from(alipayPublicKey, 'base64'), format: 'der', type: 'spki' });
  } catch {
    throw new Error(`alipay.${prefix}alipay_public_key 不是有效的公钥`);
  }
  return sdk;
}

// 查单结果的状态映射：只有这一张表决定"算不算已付款"
export function mapTradeStatus(tradeStatus: string | undefined): TradeState {
  switch (tradeStatus) {
    case 'TRADE_SUCCESS':
    case 'TRADE_FINISHED':
      return 'paid';
    case 'WAIT_BUYER_PAY':
      return 'pending';
    case 'TRADE_CLOSED':
      return 'closed';
    default:
      return 'unknown';
  }
}

// 只取错误类型和消息，不带任何请求参数，避免把签名串写进日志
// 只把"连不上"算作出网故障：连接超时/拒绝/重置、DNS 失败、SDK 包装的 HttpClient 请求错误。
// 响应验签失败、格式错误这类说明对方回了话，不算。
export function isConnectivityError(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /HttpClient Request error|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|Connect Timeout|socket hang up/i.test(text);
}

function describeError(err: unknown): string {
  // 验签失败时 SDK 把签名和支付宝的整段回答（里面可能有付款人打了码的账号）写进错误信息：只记一句固定的话
  if (err instanceof Error && err.message.startsWith('验签失败')) return `${err.name}: 验签失败，支付宝的回答没有通过验签`;
  if (err instanceof Error) return `${err.name}: ${err.message.slice(0, 200)}`;
  return String(err).slice(0, 200);
}
