import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { FeedbackCategory } from './feedback.constants';

export interface SubmitFeedbackInput {
  content: string;
  category: FeedbackCategory;
  platform?: string;
  appVersion?: string;
}

@Injectable()
export class FeedbackService {
  constructor(private readonly dataSource: DataSource) {}

  async submit(userId: string, input: SubmitFeedbackInput): Promise<{ id: string }> {
    const rows = await this.dataSource.query(
      `INSERT INTO user_feedback (user_id, category, content, platform, app_version) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [userId, input.category, input.content, input.platform ?? null, input.appVersion ?? null],
    );
    return { id: String(rows[0].id) };
  }
}
