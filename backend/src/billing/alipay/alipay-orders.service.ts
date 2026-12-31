import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomBytes } from 'crypto';
import { DataSource, LessThan, Not, Repository } from 'typeorm';
import { AnalyticsService } from '../../analytics/analytics.service';
import type { ClientPlatform } from '../../analytics/client-context';
import { t } from '../../i18n/messages';
import { CreditPackage } from '../entities/credit-package.entity';
import { PurchaseOrder } from '../entities/purchase-order.entity';
import { CreditService } from '../credit.service';
import { ORDER_STATUS, OrderStatusName, orderStatusName } from '../order-status';
import { AlipayService, TradeSnapshot } from './alipay.service';
import { yuanStringToCents } from './alipay.util';

// 未付款的订单 30 分钟后不能再支付
export const ORDER_TTL_MS = 30 * 60 * 1000;
// 创建超过这么久还没确认的订单才会被定时对账去查（给通知留出到达的时间）
const RECONCILE_MIN_AGE_MS = 60 * 1000;
const RECONCILE_BATCH = 50;
// 同一个订单两次主动查询的最小间隔，防止客户端轮询打爆支付宝
const STATUS_QUERY_MIN_INTERVAL_MS = 3000;

const PAYMENT_SUCCESS = new Set(['TRADE_SUCCESS', 'TRADE_FINISHED']);
// 退款、关单、分账等通知会带这些字段，不是付款成功
const REFUND_FIELDS = ['gmt_refund', 'refund_fee', 'out_biz_no'];

// 订单标识是库里的 bigint，19 位起可能放不下
export const isOrderId = (value: string) => /^\d{1,18}$/.test(value);
// 和 createOrder 生成的订单号一个样子
const isOrderNo = (value: string) => /^ap[a-z0-9]+$/.test(value);

// 进日志的外来值：只留安全字符并截断，避免换行等字符伪造日志行
export function logSafe(value: unknown, max = 64): string {
  return String(value ?? '').replace(/[^A-Za-z0-9_.\-]/g, '?').slice(0, max);
}

export interface CreateOrderInput {
  packageCode?: string;
  // 在哪下的单，不写就是手机 App
  platform?: 'android' | 'web';
}

export interface CreateOrderResult {
  orderId: string;
  outTradeNo: string;
  status: OrderStatusName;
  expiresAt: Date;
  // 生产模式：手机支付宝 SDK 要用的签名串
  orderStr?: string;
  // 网页下的单：付款地址（开发模式没有），和这一笔的金额、点数
  payUrl?: string;
  amountCents?: number;
  points?: number;
  // 开发模式：订单直接到账
  pointsAdded?: number;
  message?: string;
}

export interface OrderStatusResult {
  orderId: string;
  status: OrderStatusName;
  points: number;
  amountCents: number;
  paidAt: Date | null;
  expiresAt: Date | null;
}

interface OrderRow {
  user_id: string;
  credit_count: number;
  amount_cents: number;
  platform: ClientPlatform;
  /** 没有套餐的旧订单是 null */
  package: string | null;
}

// 订单状态更新后取回的列
const ORDER_ROW = 'user_id, credit_count, amount_cents, platform, (SELECT code FROM credit_packages WHERE id = purchase_orders.package_id) AS package';

// TypeORM 的 UPDATE ... RETURNING 返回 [行, 受影响行数]
function updatedOrder(result: unknown[]): OrderRow | undefined {
  return ((Array.isArray(result[0]) ? result[0] : result) as OrderRow[])[0];
}

@Injectable()
export class AlipayOrdersService {
  private readonly logger = new Logger(AlipayOrdersService.name);
  private readonly lastStatusQuery = new Map<string, number>();
  private reconciling = false;

  constructor(
    @InjectRepository(PurchaseOrder) private readonly orderRepo: Repository<PurchaseOrder>,
    @InjectRepository(CreditPackage) private readonly packageRepo: Repository<CreditPackage>,
    private readonly dataSource: DataSource,
    private readonly credit: CreditService,
    private readonly alipay: AlipayService,
    private readonly config: ConfigService,
    private readonly analytics: AnalyticsService,
  ) {}

  private get production(): boolean {
    return this.config.get<string>('app.mode', 'production') === 'production';
  }

  // ---------------------------------------------------------------- 下单

  async createOrder(userId: string, input: CreateOrderInput): Promise<CreateOrderResult> {
    const packageCode = typeof input.packageCode === 'string' ? input.packageCode : '';
    if (packageCode === '') throw new BadRequestException('请选择要购买的套餐');
    const platform = input.platform ?? 'android';
    const web = platform === 'web';
    if (web && this.production && !this.alipay.canServe(platform)) {
      throw new ServiceUnavailableException({ message: t('billing.webTopupUnavailable'), code: 'web_topup_unavailable' });
    }

    const pkg = await this.packageRepo.findOne({ where: { code: packageCode, isActive: true } });
    if (!pkg) throw new BadRequestException('套餐不存在');
    // 金额和点数只来自服务端的套餐表，客户端只能说买哪个
    const amountCents = pkg.priceAndroidCents;
    const points = pkg.creditCount;
    const packageId = pkg.id;

    const outTradeNo = `ap${Date.now().toString(36)}${randomBytes(5).toString('hex')}`;
    const expiresAt = new Date(Date.now() + ORDER_TTL_MS);

    // 先签名再落库：签名失败（比如配置不对）不会留下没人能付的待支付订单
    const pay = { outTradeNo, amountCents, subject: '我的秘书-点数充值', expiresAt };
    const signed = !this.production ? {} : web ? { payUrl: this.alipay.createWebPayUrl(pay) } : { orderStr: this.alipay.createAppPayString(pay) };

    const order = await this.orderRepo.save(
      this.orderRepo.create({
        userId,
        packageId,
        platform,
        channel: 'alipay',
        channelOrderId: outTradeNo,
        idempotencyKey: outTradeNo,
        status: ORDER_STATUS.PENDING,
        amountCents,
        creditCount: points,
        expiresAt,
      }),
    );

    void this.analytics.record(userId, 'order_created', { package: pkg.code, amount_cents: amountCents }, platform);

    // 金额和点数只给网页：手机的回复和以前一字不差，装着旧版的也照常
    const created = { orderId: order.id, outTradeNo, expiresAt, ...(web ? { amountCents, points } : {}) };
    if (!this.production) {
      // 开发模式：直接到账，不联系支付宝
      await this.settleOrder(order.id, `dev_${outTradeNo}`);
      return { ...created, status: 'paid', pointsAdded: points, message: '（开发模式：已直接到账）' };
    }
    return { ...created, status: 'pending', ...signed };
  }

  // ---------------------------------------------------------------- 恰好一次入账

  // 所有"确认已付款"的来源都走这里。条件更新让并发的多个调用里只有一个拿到行，所以只入账一次。
  // 返回 true 表示这次调用完成了入账，false 表示订单早已被处理过。
  async settleOrder(orderId: string, tradeNo: string | null): Promise<boolean> {
    const paid = await this.dataSource.transaction(async (em) => {
      const result = await em.query(
        `UPDATE purchase_orders
            SET status = $2, trade_no = $3, paid_at = now(), updated_at = now()
          WHERE id = $1 AND status IN ($4, $5)
        RETURNING ${ORDER_ROW}`,
        [orderId, ORDER_STATUS.PAID, tradeNo, ORDER_STATUS.PENDING, ORDER_STATUS.CLOSED],
      );
      const row = updatedOrder(result);
      if (row) await this.credit.topUp(String(row.user_id), Number(row.credit_count), 'purchase', orderId, em);
      return row;
    });
    if (paid) this.recordOrder('order_paid', paid);
    return paid !== undefined;
  }

  // 退款中 -> 已退款（点数在申请退款时已经扣掉，这里只改状态）。返回 true 表示这次调用完成了收尾。
  async completeRefund(orderId: string): Promise<boolean> {
    const result = await this.dataSource.query(`UPDATE purchase_orders SET status = $2, updated_at = now() WHERE id = $1 AND status = $3 RETURNING ${ORDER_ROW}`, [orderId, ORDER_STATUS.REFUNDED, ORDER_STATUS.REFUNDING]);
    const refunded = updatedOrder(result);
    if (refunded) this.recordOrder('order_refunded', refunded);
    return refunded !== undefined;
  }

  // ---------------------------------------------------------------- 全额退款扣回点数

  // 已付款订单被全额退款：标成已退款并扣回该订单的点数，一个事务。条件更新让并发的多个调用里只有一个拿到行，所以只扣一次。
  // 返回 true 表示这次调用完成了扣回，false 表示订单不是已付款（不存在、没付、已退过）。
  async refundOrder(orderId: string): Promise<boolean> {
    const refunded = await this.dataSource.transaction(async (em) => {
      const result = await em.query(
        `UPDATE purchase_orders
            SET status = $2, updated_at = now()
          WHERE id = $1 AND channel = 'alipay' AND status = $3
        RETURNING ${ORDER_ROW}`,
        [orderId, ORDER_STATUS.REFUNDED, ORDER_STATUS.PAID],
      );
      const row = updatedOrder(result);
      if (row) await this.credit.refund(String(row.user_id), Number(row.credit_count), orderId, em);
      return row;
    });
    if (refunded) this.recordOrder('order_refunded', refunded);
    return refunded !== undefined;
  }

  private recordOrder(name: 'order_paid' | 'order_refunded', row: OrderRow): void {
    void this.analytics.record(String(row.user_id), name, { ...(row.package ? { package: row.package } : {}), amount_cents: Number(row.amount_cents) }, row.platform);
  }

  // ---------------------------------------------------------------- 异步通知

  // 返回要回给支付宝的纯文本：success = 已处理（支付宝不再重发）；fail = 让支付宝稍后重试
  async handleNotify(params: Record<string, unknown>): Promise<'success' | 'fail'> {
    const outTradeNo = String(params.out_trade_no ?? '');
    const label = `notify_id=${logSafe(params.notify_id)} app_id=${logSafe(params.app_id)} out_trade_no=${logSafe(outTradeNo)}`; // 带上应用 ID：填错它和用错钥匙，看日志要分得开
    // 每条到达的通知先记一笔（验签之前），这样"支付宝说发了但我们没处理"和"根本没收到"可以分清
    this.logger.log(`收到支付宝通知 ${label} trade_status=${logSafe(params.trade_status, 32)}`);

    if (!this.alipay.verifyNotify(params)) {
      this.logger.warn(`通知验签失败 ${label}`);
      return 'fail';
    }
    if (!this.alipay.matchesMerchant(params)) {
      this.logger.warn(`通知的 app_id 或 seller_id 不是我们的 ${label}`);
      return 'fail';
    }

    const order = outTradeNo ? await this.orderRepo.findOne({ where: { channelOrderId: outTradeNo, channel: 'alipay' } }) : null;
    if (!order) {
      this.logger.warn(`通知对应的订单不存在 ${label}`);
      return 'success';
    }
    if (!this.alipay.isAppOf(order.platform, params.app_id)) {
      this.logger.warn(`通知不是这笔订单自己的应用发的 ${label} order=${order.id}`);
      return 'fail';
    }
    if (yuanStringToCents(params.total_amount) !== order.amountCents) {
      this.logger.warn(`通知的金额与订单不符 ${label} order=${order.id}`);
      return 'fail';
    }

    const tradeStatus = String(params.trade_status ?? '');
    // 支付宝：付款之后的 TRADE_CLOSED 就是全额退款（未付款超时关单时本地订单不是已付款，下面会忽略）
    if (tradeStatus === 'TRADE_CLOSED') return this.handleClosedNotify(order, params, label);

    const isRefundEvent = REFUND_FIELDS.some((f) => params[f] !== undefined && params[f] !== '');
    if (!PAYMENT_SUCCESS.has(tradeStatus) || isRefundEvent) {
      if (isRefundEvent && order.status === ORDER_STATUS.PAID) this.warnPartialRefund(order, params, label);
      else this.logger.log(`通知不是付款成功 ${label} trade_status=${logSafe(tradeStatus, 32)}`);
      return 'success';
    }

    try {
      const credited = await this.settleOrder(order.id, String(params.trade_no ?? '') || null);
      this.logger.log(`通知确认已付款 ${label} order=${order.id} 本次入账=${credited}`);
      return 'success';
    } catch (err) {
      this.logger.error(`通知入账失败 ${label} order=${order.id}：${(err as Error).message}`);
      return 'fail';
    }
  }

  private async handleClosedNotify(order: PurchaseOrder, params: Record<string, unknown>, label: string): Promise<'success' | 'fail'> {
    // 用户在 App 里发起的退款：点数在申请时已经扣了，这条通知只是让订单收尾，不能再扣一次
    if (order.status === ORDER_STATUS.REFUNDING) {
      try {
        const completed = await this.completeRefund(order.id);
        this.logger.log(`通知确认退款完成 ${label} order=${order.id} 本次收尾=${completed}`);
        return 'success';
      } catch (err) {
        this.logger.error(`通知收尾退款失败 ${label} order=${order.id}：${(err as Error).message}`);
        return 'fail';
      }
    }
    if (order.status !== ORDER_STATUS.PAID) {
      this.logger.log(`通知不是付款成功 ${label} trade_status=TRADE_CLOSED`);
      return 'success';
    }
    // 通知里带了退款金额却不等于订单金额：不像全额退款，交给人处理，不自动扣
    const refundFee = params.refund_fee;
    if (refundFee !== undefined && refundFee !== '' && yuanStringToCents(refundFee) !== order.amountCents) {
      this.warnPartialRefund(order, params, label);
      return 'success';
    }
    try {
      const refunded = await this.refundOrder(order.id);
      this.logger.log(`通知确认全额退款 ${label} order=${order.id} refund_fee=${logSafe(refundFee)} 本次扣回=${refunded}`);
      return 'success';
    } catch (err) {
      this.logger.error(`通知扣回点数失败 ${label} order=${order.id}：${(err as Error).message}`);
      return 'fail';
    }
  }

  // ALIPAY_PARTIAL_REFUND 是日志里固定的关键字，方便搜索；部分退款该扣多少由人决定
  private warnPartialRefund(order: PurchaseOrder, params: Record<string, unknown>, label: string): void {
    this.logger.warn(
      `ALIPAY_PARTIAL_REFUND 已付款订单收到部分退款，没有自动扣点数，需要人工处理 ${label} order=${order.id} refund_fee=${logSafe(params.refund_fee)} total_amount=${logSafe(params.total_amount)}`,
    );
  }

  // ---------------------------------------------------------------- 主动确认（兜底）

  // 把查单结果落实到本地订单：已付 -> 入账；已关闭 -> 标记关闭；到期且没付 -> 先关单再标记关闭；未知 -> 什么都不做
  async applyTrade(order: PurchaseOrder, snap: TradeSnapshot, now: Date = new Date()): Promise<void> {
    const outTradeNo = order.channelOrderId as string;
    switch (snap.state) {
      case 'paid':
        if (snap.totalAmountCents !== order.amountCents) {
          this.logger.warn(`查单的金额与订单不符 out_trade_no=${outTradeNo} order=${order.id}`);
          return;
        }
        await this.settleOrder(order.id, snap.tradeNo ?? null);
        return;
      case 'closed':
        await this.markClosed(order.id);
        return;
      case 'pending':
      case 'not_exist':
        if (order.expiresAt && order.expiresAt.getTime() <= now.getTime()) {
          // 关单失败（比如买家正好在这一刻付了款）就保持待付，下一轮查到已付再入账
          const result = await this.alipay.closeTrade(outTradeNo, order.platform);
          if (result !== 'failed') await this.markClosed(order.id);
        }
        return;
      default:
        return;
    }
  }

  private async markClosed(orderId: string): Promise<void> {
    await this.orderRepo.update({ id: orderId, status: ORDER_STATUS.PENDING }, { status: ORDER_STATUS.CLOSED });
  }

  // 每分钟对账一次仍待支付的订单
  @Cron(CronExpression.EVERY_MINUTE)
  async reconcilePending(): Promise<number> {
    if (!this.production || !this.alipay.enabled || this.reconciling) return 0;
    this.reconciling = true;
    try {
      const orders = await this.orderRepo.find({
        where: {
          channel: 'alipay',
          status: ORDER_STATUS.PENDING,
          createdAt: LessThan(new Date(Date.now() - RECONCILE_MIN_AGE_MS)),
          // 网页应用没配置时查不了网页订单：先跳过，不然它们一直排在最前面，占掉手机订单的名额
          ...(this.alipay.canServe('web') ? {} : { platform: Not('web') }),
        },
        order: { id: 'ASC' },
        take: RECONCILE_BATCH,
      });
      for (const order of orders) {
        try {
          await this.applyTrade(order, await this.alipay.queryTrade(order.channelOrderId as string, order.platform));
        } catch (err) {
          this.logger.error(`对账订单 ${order.id} 出错：${(err as Error).message}`);
        }
      }
      return orders.length;
    } finally {
      this.reconciling = false;
    }
  }

  // ---------------------------------------------------------------- 订单状态

  // 纯数字是订单标识，别的当订单号：从支付宝回到网页时，手上只有订单号。两种都只查本人的
  async getOrderStatus(userId: string, idOrOutTradeNo: string): Promise<OrderStatusResult> {
    const key = isOrderId(idOrOutTradeNo) ? { id: idOrOutTradeNo } : isOrderNo(idOrOutTradeNo) ? { channelOrderId: idOrOutTradeNo } : null;
    // 不可能是我们的单，不拿去查库：有些字符库里收不下，会变成 500 和一条错误日志（错误日志会开成公开的 Issue）
    if (!key) throw new NotFoundException('订单不存在');
    const find = () => this.orderRepo.findOne({ where: { ...key, userId, channel: 'alipay' } });
    let order = await find();
    if (!order) throw new NotFoundException('订单不存在');

    if (order.status === ORDER_STATUS.PENDING && this.production && this.alipay.canServe(order.platform) && this.mayQueryNow(order.id)) {
      await this.applyTrade(order, await this.alipay.queryTrade(order.channelOrderId as string, order.platform));
      order = (await find()) ?? order;
    }
    if (order.status !== ORDER_STATUS.PENDING) this.lastStatusQuery.delete(order.id);

    return {
      orderId: order.id,
      status: orderStatusName(order.status),
      points: order.creditCount,
      amountCents: order.amountCents,
      paidAt: order.paidAt,
      expiresAt: order.expiresAt,
    };
  }

  private mayQueryNow(orderId: string): boolean {
    const now = Date.now();
    const last = this.lastStatusQuery.get(orderId) ?? 0;
    if (now - last < STATUS_QUERY_MIN_INTERVAL_MS) return false;
    this.lastStatusQuery.set(orderId, now);
    return true;
  }
}
