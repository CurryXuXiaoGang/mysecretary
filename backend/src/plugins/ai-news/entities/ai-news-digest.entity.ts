import { Entity, PrimaryColumn, Column } from 'typeorm';

// 每日AI新闻生成记录，每个用户一行；换日时整行覆盖，不保留历史
@Entity('plugin_ai_news_digests')
export class AiNewsDigest {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ name: 'digest_date', type: 'date' })
  digestDate: string;

  @Column({ type: 'varchar', length: 16 })
  status: 'generating' | 'ready' | 'failed';

  @Column({ type: 'jsonb', nullable: true })
  items: Array<Record<string, unknown>> | null;

  @Column({ name: 'output_tokens', type: 'int', nullable: true })
  outputTokens: number | null;

  @Column({ name: 'generated_at', type: 'timestamptz', nullable: true })
  generatedAt: Date | null;

  @Column({ name: 'claimed_at', type: 'timestamptz', default: () => 'now()' })
  claimedAt: Date;
}
