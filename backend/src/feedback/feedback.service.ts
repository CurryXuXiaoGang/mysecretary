import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { DAILY_SUBMIT_LIMIT, FeedbackCategory } from './feedback.constants';
import { t } from '../i18n/messages';

export interface SubmitFeedbackInput {
  content: string;
  category: FeedbackCategory;
  platform?: string;
  appVersion?: string;
}

@Injectable()
export class FeedbackService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly analytics: AnalyticsService,
  ) {}

  // 每用户每天（北京时间日界）最多 DAILY_SUBMIT_LIMIT 条。同一个用户的并发提交先排队：
  // 没有这把锁，两个请求可能同时数到 4 条、都插入，变成 6 条。不依赖 Redis（项目约定）。
  async submit(userId: string, input: SubmitFeedbackInput): Promise<{ id: string }> {
    const saved = await this.dataSource.transaction(async (em) => {
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`feedback:${userId}`]);
      const [{ n }] = await em.query(
        `SELECT count(*)::int AS n FROM user_feedback
          WHERE user_id = $1
            AND created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai')`,
        [userId],
      );
      if (n >= DAILY_SUBMIT_LIMIT) throw new HttpException(t('feedback.dailyLimit'), HttpStatus.TOO_MANY_REQUESTS);

      const rows = await em.query(
        `INSERT INTO user_feedback (user_id, category, content, platform, app_version) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [userId, input.category, input.content, input.platform ?? null, input.appVersion ?? null],
      );
      return { id: String(rows[0].id) };
    });
    void this.analytics.record(userId, 'feedback_submitted', { category: input.category });
    return saved;
  }
}
