import { Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

export type AiNewsItem = { title: string; why: string; source: string; link: string };

export type DigestRow = {
  userId: string;
  digestDate: string;
  status: 'generating' | 'ready' | 'failed';
  items: AiNewsItem[] | null;
  outputTokens: number | null;
  generatedAt: Date | null;
  claimedAt: Date;
};

export class AiNewsDigestStore {
  private readonly logger = new Logger(AiNewsDigestStore.name);

  constructor(private readonly dataSource: DataSource) {}

  // 条件性抢占（INSERT ... ON CONFLICT DO UPDATE WHERE ...）：
  //   - 新的一天、failed、或 generating 超过 2 分钟 → 更新并返回 true
  //   - 否则 DO NOTHING → 返回 false
  async claim(userId: string, digestDate: string): Promise<boolean> {
    const rows = await this.dataSource.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status, claimed_at)
       VALUES ($1, $2, 'generating', now())
       ON CONFLICT (user_id) DO UPDATE
         SET digest_date   = EXCLUDED.digest_date,
             status        = 'generating',
             items         = NULL,
             output_tokens = NULL,
             generated_at  = NULL,
             claimed_at    = now()
         WHERE plugin_ai_news_digests.digest_date < EXCLUDED.digest_date
            OR plugin_ai_news_digests.status = 'failed'
            OR (plugin_ai_news_digests.status = 'generating'
                AND plugin_ai_news_digests.claimed_at < now() - interval '2 minutes')
       RETURNING user_id`,
      [userId, digestDate],
    );
    return rows.length > 0;
  }

  async get(userId: string): Promise<DigestRow | null> {
    const rows = await this.dataSource.query(
      `SELECT user_id, digest_date::text, status, items, output_tokens, generated_at, claimed_at
       FROM plugin_ai_news_digests
       WHERE user_id = $1`,
      [userId],
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      userId: String(r.user_id),
      digestDate: String(r.digest_date),
      status: r.status as 'generating' | 'ready' | 'failed',
      items: r.items as AiNewsItem[] | null,
      outputTokens: r.output_tokens != null ? Number(r.output_tokens) : null,
      generatedAt: r.generated_at ? new Date(r.generated_at as string) : null,
      claimedAt: new Date(r.claimed_at as string),
    };
  }

  async markReady(userId: string, digestDate: string, items: AiNewsItem[], outputTokens: number): Promise<void> {
    await this.dataSource.query(
      `UPDATE plugin_ai_news_digests
       SET status = 'ready', items = $3, output_tokens = $4, generated_at = now()
       WHERE user_id = $1 AND digest_date = $2`,
      [userId, digestDate, JSON.stringify(items), outputTokens],
    );
  }

  async markFailed(userId: string, digestDate: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE plugin_ai_news_digests
       SET status = 'failed'
       WHERE user_id = $1 AND digest_date = $2`,
      [userId, digestDate],
    );
  }

  // 在调用方事务里删除该用户的所有摘要记录（插件卸载 / 注销账号时调用）
  async deleteFor(userId: string, manager: EntityManager): Promise<void> {
    await manager.query('DELETE FROM plugin_ai_news_digests WHERE user_id = $1', [userId]);
  }
}
