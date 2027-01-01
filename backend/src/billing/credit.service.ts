import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { UserCredits } from './entities/user-credits.entity';
import { CreditTransaction } from './entities/credit-transaction.entity';

const TOKENS_PER_POINT = 4500;
const SEARCH_RESERVE_MILLI = 1000; // 扣完搜索费后至少剩 1 点，留给这条回复本身

// 新用户注册赠送的点数；测试账户清空时恢复到同一个数
export const NEW_USER_GIFT_POINTS = 50;

@Injectable()
export class CreditService {
  constructor(
    @InjectRepository(UserCredits)
    private readonly creditsRepo: Repository<UserCredits>,
    @InjectRepository(CreditTransaction)
    private readonly txRepo: Repository<CreditTransaction>,
    private readonly dataSource: DataSource,
    private readonly analytics: AnalyticsService,
  ) {}

  /** 余额有没有到 atLeast 毫点；不给就是还有余额 */
  async hasBalance(userId: string, atLeast = 1): Promise<boolean> {
    const rec = await this.creditsRepo.findOne({ where: { userId } });
    return !!rec && Number(rec.balance) >= atLeast;
  }

  // kind 只用于使用统计：聊天回复、插件里用模型，还是写复盘建议
  async consume(userId: string, outputTokens: number, kind: 'chat' | 'plugin' | 'review'): Promise<void> {
    const points = Math.ceil(outputTokens / TOKENS_PER_POINT);
    const delta = points * 1000; // 毫点
    await this.dataSource.transaction(async (em) => {
      const result = await em.query(
        `UPDATE user_credits SET balance = balance - $1, updated_at = NOW()
         WHERE user_id = $2 AND balance >= $1
         RETURNING balance`,
        [delta, userId],
      );
      if (!result[0] || result[0].length === 0) {
        throw new Error('INSUFFICIENT_CREDITS');
      }
      const balanceAfter = result[0][0].balance;
      await em.save(CreditTransaction, {
        userId,
        deltaMilliPoints: -delta,
        reason: 'consume',
        outputTokens,
        balanceAfter: Number(balanceAfter),
      });
    });
    if (delta > 0) void this.analytics.record(userId, 'credits_charged', { millipoints: delta, kind });
  }

  // 联网搜索先扣点再搜索：扣完之后余额要不少于 1 点，否则返回 false、不改任何数据
  async chargeSearch(userId: string, points: number): Promise<boolean> {
    const delta = points * 1000;
    return this.dataSource.transaction(async (em) => {
      const result = await em.query(
        `UPDATE user_credits SET balance = balance - $1, updated_at = NOW()
         WHERE user_id = $2 AND balance >= $3
         RETURNING balance`,
        [delta, userId, delta + SEARCH_RESERVE_MILLI],
      );
      if (!result[0] || result[0].length === 0) return false;
      await em.save(CreditTransaction, {
        userId,
        deltaMilliPoints: -delta,
        reason: 'search',
        balanceAfter: Number(result[0][0].balance),
      });
      return true;
    });
  }

  // 搜索失败：把扣掉的点数原样加回，另记一条流水，不动原来的 search 流水
  async refundSearch(userId: string, points: number): Promise<void> {
    await this.applyDelta(userId, points * 1000, 'search_refund');
  }

  // 传入 manager 时加入调用方的事务（调用方负责提交或回滚），否则自己开一个事务
  async topUp(
    userId: string,
    points: number,
    reason: 'purchase' | 'gift_new_user',
    orderId?: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.applyDelta(userId, points * 1000, reason, orderId, manager);
  }

  // 退款扣回点数。已经花掉的部分也照扣，余额可以变成负数（之后充值先抵扣）
  async refund(userId: string, points: number, orderId: string, manager?: EntityManager): Promise<void> {
    await this.applyDelta(userId, -points * 1000, 'refund', orderId, manager);
  }

  // 退款被支付宝拒绝时，把之前扣掉的点数加回来（留一条冲回流水，不删除原来的退款流水）
  async reverseRefund(userId: string, points: number, orderId: string, manager?: EntityManager): Promise<void> {
    await this.applyDelta(userId, points * 1000, 'refund_reversal', orderId, manager);
  }

  private async applyDelta(
    userId: string,
    delta: number,
    reason: 'purchase' | 'gift_new_user' | 'refund' | 'refund_reversal' | 'search_refund',
    orderId?: string,
    manager?: EntityManager,
  ): Promise<void> {
    const apply = async (em: EntityManager) => {
      await em.query(
        `INSERT INTO user_credits (user_id, balance) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET balance = user_credits.balance + $2, updated_at = NOW()`,
        [userId, delta],
      );
      const rec = await em.findOne(UserCredits, { where: { userId } });
      await em.save(CreditTransaction, {
        userId,
        deltaMilliPoints: delta,
        reason,
        relatedOrderId: orderId ?? null,
        balanceAfter: Number(rec!.balance),
      });
    };
    if (manager) await apply(manager);
    else await this.dataSource.transaction(apply);
  }

  async initNewUser(userId: string): Promise<void> {
    const exists = await this.creditsRepo.findOne({ where: { userId } });
    if (exists) return;
    await this.topUp(userId, NEW_USER_GIFT_POINTS, 'gift_new_user');
  }

  // 把余额直接设成指定毫点数并记一条流水（差额为 0 不记）；必须在调用方的事务里执行
  async setBalance(
    userId: string,
    milliPoints: number,
    reason: 'test_account_reset',
    manager: EntityManager,
  ): Promise<void> {
    const rows: Array<{ balance: string }> = await manager.query(
      'SELECT balance FROM user_credits WHERE user_id = $1 FOR UPDATE',
      [userId],
    );
    const before = rows.length > 0 ? Number(rows[0].balance) : 0;
    await manager.query(
      `INSERT INTO user_credits (user_id, balance) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET balance = $2, updated_at = NOW()`,
      [userId, milliPoints],
    );
    const delta = milliPoints - before;
    if (delta === 0) return;
    await manager.save(CreditTransaction, { userId, deltaMilliPoints: delta, reason, balanceAfter: milliPoints });
  }

  async getBalance(userId: string): Promise<{ balance: number; estimatedReplies: number }> {
    const rec = await this.creditsRepo.findOne({ where: { userId } });
    const balance = rec ? Math.floor(Number(rec.balance) / 1000) : 0;
    return { balance, estimatedReplies: Math.floor(balance / 2) };
  }
}
