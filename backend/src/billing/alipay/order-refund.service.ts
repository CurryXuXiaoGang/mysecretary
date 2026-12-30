import { ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, EntityManager } from 'typeorm';
import { CreditService } from '../credit.service';
import { ORDER_STATUS, OrderStatusName, orderStatusName } from '../order-status';
import { AlipayService, RefundOutcome } from './alipay.service';
import { AlipayOrdersService, isOrderId, logSafe } from './alipay-orders.service';
import { judgeRefunds, PoolOrder, RefundJudgement, RefundReason } from './refund-eligibility';

// 创建不到一分钟的「退款中」订单先不碰：给正在进行的请求留时间
const RECONCILE_MIN_AGE_SECONDS = 60;
const RECONCILE_BATCH = 20;
// 退款中超过这么久还没了结，打一条日志提醒人工看
const STUCK_AFTER_MS = 60 * 60 * 1000;
const RECORD_LIMIT = 10;

const REASON_MESSAGE: Record<RefundReason | 'not_paid', string> = {
  used: '这笔订单的点数已经被使用，不能退款',
  expired: '这笔订单已超过两个月，不能退款',
  refunding: '这笔订单正在退款，请稍候',
  refunded: '这笔订单已经退款',
  unsupported_channel: '这笔订单不支持在 App 内退款',
  not_paid: '这笔订单还没有付款，不能退款',
};

export interface OrderRecord {
  orderId: string;
  packageName: string;
  amountCents: number;
  points: number;
  paidAt: Date | null;
  status: OrderStatusName;
  refundable: boolean;
  reason: RefundReason | null;
  // 付款后两个月的截止时间
  refundDeadline: Date;
}

export interface RefundResult {
  status: 'refunded' | 'refunding';
  amountCents: number;
  points: number;
}

interface RefundTarget {
  id: string;
  userId: string;
  outTradeNo: string;
  amountCents: number;
  points: number;
  platform: string;
}

@Injectable()
export class OrderRefundService {
  private readonly logger = new Logger(OrderRefundService.name);
  private reconciling = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly credit: CreditService,
    private readonly orders: AlipayOrdersService,
    private readonly alipay: AlipayService,
    private readonly config: ConfigService,
  ) {}

  private get production(): boolean {
    return this.config.get<string>('app.mode', 'production') === 'production';
  }

  // ---------------------------------------------------------------- 判定

  // 判定谁能退。需要：赠送点数总和、累计消耗点数、该用户已付款/退款中/已退款订单；规则见 refund-eligibility.ts
  private async judge(em: EntityManager, userId: string): Promise<Map<string, RefundJudgement>> {
    const [gift] = await em.query(`SELECT COALESCE(SUM(delta_milli_points), 0) AS n FROM credit_transactions WHERE user_id = $1 AND reason = 'gift_new_user'`, [userId]);
    const [consumed] = await em.query(`SELECT COALESCE(-SUM(delta_milli_points), 0) AS n FROM credit_transactions WHERE user_id = $1 AND reason IN ('consume', 'search', 'search_refund')`, [userId]);
    const rows = await em.query(
      `SELECT id::text AS id, channel, status, credit_count, paid_at,
              (paid_at IS NOT NULL AND paid_at + interval '2 months' > now()) AS within_window
         FROM purchase_orders
        WHERE user_id = $1 AND status IN ($2, $3, $4)`,
      [userId, ORDER_STATUS.PAID, ORDER_STATUS.REFUNDED, ORDER_STATUS.REFUNDING],
    );
    const orders: PoolOrder[] = rows.map((r: Record<string, unknown>) => ({
      id: String(r.id),
      channel: String(r.channel),
      status: Number(r.status),
      creditCount: Number(r.credit_count),
      paidAt: r.paid_at ? new Date(r.paid_at as string) : null,
      withinWindow: r.within_window === true,
    }));
    return judgeRefunds({ giftMilli: Number(gift.n), consumedMilli: Number(consumed.n), orders });
  }

  // ---------------------------------------------------------------- 最近 10 条充值记录

  async listRecords(userId: string): Promise<OrderRecord[]> {
    const judgements = await this.judge(this.dataSource.manager, userId);
    const rows = await this.dataSource.query(
      `SELECT o.id::text AS id, o.amount_cents, o.credit_count, o.paid_at, o.status,
              COALESCE(p.name, '充值') AS package_name,
              o.paid_at + interval '2 months' AS refund_deadline
         FROM purchase_orders o LEFT JOIN credit_packages p ON p.id = o.package_id
        WHERE o.user_id = $1 AND o.channel = 'alipay' AND o.status IN ($2, $3, $4)
        ORDER BY o.paid_at DESC NULLS LAST, o.id DESC
        LIMIT ${RECORD_LIMIT}`,
      [userId, ORDER_STATUS.PAID, ORDER_STATUS.REFUNDED, ORDER_STATUS.REFUNDING],
    );
    return rows.map((r: Record<string, unknown>) => {
      const j = judgements.get(String(r.id)) ?? { refundable: false, reason: 'unsupported_channel' as RefundReason };
      return {
        orderId: String(r.id),
        packageName: String(r.package_name),
        amountCents: Number(r.amount_cents),
        points: Number(r.credit_count),
        paidAt: r.paid_at as Date | null,
        status: orderStatusName(Number(r.status)),
        refundable: j.refundable,
        reason: j.reason,
        refundDeadline: r.refund_deadline as Date,
      };
    });
  }

  // ---------------------------------------------------------------- 申请退款

  // 先在事务里锁账户、重新判定、把订单标为退款中并扣点数；提交之后才向支付宝退钱。
  // 这样退钱期间点数不会被花掉，进程崩溃也不会出现「钱退了点数还在」。
  async requestRefund(userId: string, orderId: string): Promise<RefundResult> {
    if (!isOrderId(orderId)) throw new NotFoundException('订单不存在');

    const target = await this.dataSource.transaction(async (em): Promise<RefundTarget> => {
      // 和聊天扣点、充值入账串行：判定到扣点之间点数不会再变
      await em.query('SELECT 1 FROM user_credits WHERE user_id = $1 FOR UPDATE', [userId]);
      const rows = await em.query(`SELECT id::text AS id, user_id::text AS user_id, channel_order_id, amount_cents, credit_count, platform FROM purchase_orders WHERE id = $1 AND user_id = $2`, [orderId, userId]);
      if (rows.length === 0) throw new NotFoundException('订单不存在');
      const row = rows[0];

      const judgement = (await this.judge(em, userId)).get(String(row.id)) ?? { refundable: false, reason: 'not_paid' as const };
      if (!judgement.refundable) throw new ConflictException({ message: REASON_MESSAGE[judgement.reason!], reason: judgement.reason });
      // 这笔订单的应用没配置，钱退不出去：要在扣点数之前拒绝
      if (this.production && !this.alipay.canServe(String(row.platform))) throw new ServiceUnavailableException('暂时无法退款，请稍后再试');

      const moved = await em.query(`UPDATE purchase_orders SET status = $2, updated_at = now() WHERE id = $1 AND status = $3 RETURNING id`, [row.id, ORDER_STATUS.REFUNDING, ORDER_STATUS.PAID]);
      const claimed = (Array.isArray(moved[0]) ? moved[0] : moved) as unknown[];
      if (claimed.length === 0) throw new ConflictException({ message: REASON_MESSAGE.refunding, reason: 'refunding' });

      await this.credit.refund(userId, Number(row.credit_count), String(row.id), em);
      return { id: String(row.id), userId: String(row.user_id), outTradeNo: String(row.channel_order_id), amountCents: Number(row.amount_cents), points: Number(row.credit_count), platform: String(row.platform) };
    });

    // 开发模式没有连支付宝，直接算退款成功
    const outcome: RefundOutcome = this.production ? await this.alipay.refundTrade(this.refundRequest(target), target.platform) : { result: 'success' };
    const settled = await this.settle(target, outcome);
    if (settled === 'rolled_back') throw new ServiceUnavailableException('暂时无法退款，请稍后再试');
    return { status: settled, amountCents: target.amountCents, points: target.points };
  }

  private refundRequest(t: RefundTarget) {
    // 一笔订单只有一次全额退款，请求号固定，任何重试都用同一个
    return { outTradeNo: t.outTradeNo, amountCents: t.amountCents, outRequestNo: `rf-${t.id}`, reason: '用户申请退款' };
  }

  // 根据支付宝的结果收尾：成功 -> 已退款；明确拒绝 -> 点数加回、恢复已付款；不确定 -> 保持退款中
  private async settle(t: RefundTarget, outcome: RefundOutcome): Promise<'refunded' | 'refunding' | 'rolled_back'> {
    if (outcome.result === 'success') {
      await this.orders.completeRefund(t.id);
      return 'refunded';
    }
    if (outcome.result === 'rejected') {
      await this.rollback(t, outcome.subCode);
      return 'rolled_back';
    }
    return 'refunding';
  }

  private async rollback(t: RefundTarget, subCode: string | undefined): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      await em.query('SELECT 1 FROM user_credits WHERE user_id = $1 FOR UPDATE', [t.userId]);
      const moved = await em.query(`UPDATE purchase_orders SET status = $2, updated_at = now() WHERE id = $1 AND status = $3 RETURNING id`, [t.id, ORDER_STATUS.PAID, ORDER_STATUS.REFUNDING]);
      const rows = (Array.isArray(moved[0]) ? moved[0] : moved) as unknown[];
      if (rows.length === 0) return; // 已经被别处了结（比如通知先到了）
      await this.credit.reverseRefund(t.userId, t.points, t.id, em);
    });
    this.logger.error(`ALIPAY_REFUND_FAILED order=${t.id} sub_code=${logSafe(subCode)} 支付宝拒绝了退款，已把点数加回、订单恢复为已付款`);
  }

  // ---------------------------------------------------------------- 对账：退款中的订单

  // 每分钟：先用同一个退款请求号查结果；查到成功就收尾，查不到就用同一个请求号重发（支付宝幂等），再按结果收尾。
  @Cron(CronExpression.EVERY_MINUTE)
  async reconcileRefunding(): Promise<number> {
    if (!this.production || !this.alipay.enabled || this.reconciling) return 0;
    this.reconciling = true;
    try {
      const rows = await this.dataSource.query(
        `SELECT id::text AS id, user_id::text AS user_id, channel_order_id, amount_cents, credit_count, platform,
                EXTRACT(EPOCH FROM (now() - updated_at)) * 1000 AS age_ms
           FROM purchase_orders
          WHERE status = $1 AND channel = 'alipay' AND updated_at < now() - interval '${RECONCILE_MIN_AGE_SECONDS} seconds'
          -- 网页应用没配置时网页订单了结不了，排到最后，不让它们占掉手机订单的名额；不滤掉，卡久了照样要告警
          ORDER BY (platform = 'web' AND NOT $2::boolean), purchase_orders.id LIMIT ${RECONCILE_BATCH}`,
        [ORDER_STATUS.REFUNDING, this.alipay.canServe('web')],
      );
      for (const r of rows) {
        const target: RefundTarget = { id: String(r.id), userId: String(r.user_id), outTradeNo: String(r.channel_order_id), amountCents: Number(r.amount_cents), points: Number(r.credit_count), platform: String(r.platform) };
        try {
          let state: 'refunded' | 'refunding' | 'rolled_back' = 'refunding';
          const queried = await this.alipay.queryRefund(target.outTradeNo, `rf-${target.id}`, target.platform);
          if (queried === 'success') {
            await this.orders.completeRefund(target.id);
            state = 'refunded';
          } else if (queried === 'not_found') {
            state = await this.settle(target, await this.alipay.refundTrade(this.refundRequest(target), target.platform));
          }
          if (state === 'refunding' && Number(r.age_ms) > STUCK_AFTER_MS) {
            this.logger.error(`ALIPAY_REFUND_STUCK order=${target.id} 退款中已超过 ${Math.round(Number(r.age_ms) / 60000)} 分钟还没有了结，需要人工看一下`);
          }
        } catch (err) {
          this.logger.error(`对账退款订单 ${target.id} 出错：${(err as Error).message}`);
        }
      }
      return rows.length;
    } finally {
      this.reconciling = false;
    }
  }
}
