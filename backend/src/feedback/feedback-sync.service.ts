import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { FeedbackSyncClient, FeedbackSyncError, FeedbackSyncResult } from './feedback-sync.client';

export interface ClaimedFeedback {
  id: string;
  category: string;
  content: string;
  platform: string | null;
  appVersion: string | null;
  attempts: number;
  createdAt: Date;
}

export const SYNC_BATCH_SIZE = 5;

// 下面两个常量会拼进 SQL，只能是写死的字面量，不能来自外部
const STALE_SYNCING = `interval '10 minutes'`;
const GIVE_UP_AFTER = `interval '24 hours'`;

// TypeORM 的 UPDATE ... RETURNING 返回 [行, 受影响行数]，SELECT 和 INSERT 直接返回行
export function rowsOf<T>(result: unknown): T[] {
  return Array.isArray(result) && Array.isArray(result[0]) ? (result[0] as T[]) : (result as T[]);
}

// 失败后的退避：第 n 次失败后等 min(60, 2^(n-1)) 分钟
export const retryDelayMinutes = (attemptsAfter: number): number => Math.min(60, 2 ** (attemptsAfter - 1));

// 日志里只写错误名或我们自己写的固定消息，不写任何可能带反馈内容的文字
const reasonOf = (err: unknown): string => (err instanceof FeedbackSyncError ? err.message : err instanceof Error ? err.name : 'UnknownError');

@Injectable()
export class FeedbackSyncService {
  private readonly logger = new Logger(FeedbackSyncService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly client: FeedbackSyncClient,
  ) {}

  // 取走到点的待同步反馈。FOR UPDATE SKIP LOCKED：多个 ECS 实例同时跑也不会取到同一行
  async claimBatch(): Promise<ClaimedFeedback[]> {
    const result = await this.dataSource.query(`
      WITH updated AS (
        UPDATE user_feedback SET status = 'syncing', claimed_at = now()
         WHERE id IN (
           SELECT id FROM user_feedback
            WHERE created_at >= now() - ${GIVE_UP_AFTER}
              AND ((status = 'pending' AND next_attempt_at <= now())
                OR (status = 'syncing' AND claimed_at < now() - ${STALE_SYNCING}))
            ORDER BY id
            LIMIT ${SYNC_BATCH_SIZE}
            FOR UPDATE SKIP LOCKED)
        RETURNING id, category, content, platform, app_version AS "appVersion", attempts, created_at AS "createdAt"
      )
      SELECT * FROM updated ORDER BY id`);
    return rowsOf<ClaimedFeedback>(result);
  }

  // 每分钟一轮。进程内防重入：上一轮没跑完（比如 Lambda 慢）就跳过，不叠第二轮。
  // 异常在这里吞掉并记 WARN：定时任务抛出的异常没人接，会变成未处理的 Promise 拒绝
  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.syncOnce();
    } catch (err) {
      this.logger.warn(`反馈同步这一轮失败：${reasonOf(err)}`);
    } finally {
      this.running = false;
    }
  }

  // 没配置同步目标（本地开发）时什么都不做，连「放弃」也不做。一轮：先放弃太老的，再取一批，逐条同步并回写
  async syncOnce(): Promise<void> {
    if (!this.client.enabled) return;
    await this.abandonStale();
    for (const row of await this.claimBatch()) await this.syncOne(row);
  }

  // 从提交起超过 24 小时仍没同步成功的，标为失败、不再自动重试；ERROR 日志会被错误分诊开成 Issue 提醒运维。
  // 日志里只有编号。失败的反馈仍在库里，运维人员可以人工处理
  async abandonStale(): Promise<void> {
    const rows = rowsOf<{ id: string }>(
      await this.dataSource.query(`
        UPDATE user_feedback SET status = 'failed', claimed_at = NULL
         WHERE created_at < now() - ${GIVE_UP_AFTER}
           AND (status = 'pending' OR (status = 'syncing' AND claimed_at < now() - ${STALE_SYNCING}))
        RETURNING id`),
    );
    if (rows.length > 0) this.logger.error(`反馈同步放弃：编号 ${rows.map((r) => r.id).join('、')} 从提交起超过 24 小时仍未同步成功`);
  }

  private async syncOne(row: ClaimedFeedback): Promise<void> {
    // 取行到调用之间这一行可能已被注销清除：先确认还在，免得把已删除用户的反馈开成公开 Issue
    const stillThere = await this.dataSource.query(`SELECT 1 FROM user_feedback WHERE id = $1 AND status = 'syncing'`, [row.id]);
    if (stillThere.length === 0) return;

    let result: FeedbackSyncResult;
    try {
      result = await this.client.sync({
        id: row.id,
        category: row.category,
        content: row.content,
        platform: row.platform,
        appVersion: row.appVersion,
        createdAt: row.createdAt,
      });
    } catch (err) {
      await this.recordFailure(row, err);
      return;
    }

    // 回写都带 status = 'syncing'：这一行已被注销清除时更新 0 行，不报错
    switch (result.status) {
      case 'created':
      case 'exists':
        await this.dataSource.query(
          `UPDATE user_feedback SET status = 'created', issue_number = $2, issue_url = $3, synced_at = now(), claimed_at = NULL
            WHERE id = $1 AND status = 'syncing'`,
          [row.id, result.issueNumber, result.issueUrl],
        );
        this.logger.log(`反馈 ${row.id} 已同步为 Issue #${result.issueNumber}`);
        return;
      case 'in_progress':
        await this.reschedule(row.id, `now() + interval '1 minute'`);
        return;
      case 'quota_exceeded':
        await this.reschedule(row.id, `(date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') + interval '1 day') AT TIME ZONE 'Asia/Shanghai'`);
        this.logger.warn(`反馈 ${row.id} 今天的名额用完了，推迟到明天`);
        return;
      default: {
        // 编译期穷举检查：扩展 FeedbackSyncResult 而不处理新 case 时会报类型错误
        const _exhaustive: never = result;
        void _exhaustive;
        await this.recordFailure(row, new FeedbackSyncError('分诊处理程序返回了不认识的状态'));
        return;
      }
    }
  }

  // nextAttemptSql 只能是上面写死的 SQL 片段，不能来自外部
  private async reschedule(id: string, nextAttemptSql: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE user_feedback SET status = 'pending', claimed_at = NULL, next_attempt_at = ${nextAttemptSql} WHERE id = $1 AND status = 'syncing'`,
      [id],
    );
  }

  private async recordFailure(row: ClaimedFeedback, err: unknown): Promise<void> {
    const attempts = row.attempts + 1;
    await this.dataSource.query(
      `UPDATE user_feedback SET status = 'pending', claimed_at = NULL, attempts = $2, next_attempt_at = now() + make_interval(mins => $3::int)
        WHERE id = $1 AND status = 'syncing'`,
      [row.id, attempts, retryDelayMinutes(attempts)],
    );
    this.logger.warn(`反馈 ${row.id} 同步失败（第 ${attempts} 次）：${reasonOf(err)}`);
  }
}
