import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { FeedbackSyncClient } from './feedback-sync.client';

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

@Injectable()
export class FeedbackSyncService {
  private readonly logger = new Logger(FeedbackSyncService.name);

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
}
