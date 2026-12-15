import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

// 用户反馈：先存库，再由定时任务同步成 GitHub Issue。生产库的表由 backend/migrations 建，本地和测试库由这个实体建
@Entity('user_feedback')
@Index('idx_user_feedback_user_created', ['userId', 'createdAt'])
@Index('idx_user_feedback_sync', ['status', 'nextAttemptAt'])
export class UserFeedback {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  // bug / idea / other
  @Column({ type: 'varchar', length: 16, default: 'bug' })
  category: string;

  @Column({ type: 'text' })
  content: string;

  @Column({ type: 'varchar', length: 16, nullable: true })
  platform: string | null;

  @Column({ name: 'app_version', type: 'varchar', length: 32, nullable: true })
  appVersion: string | null;

  // pending 待同步 / syncing 同步中 / created 已同步 / failed 放弃
  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status: string;

  @Column({ type: 'smallint', default: 0 })
  attempts: number;

  @Column({ name: 'next_attempt_at', type: 'timestamptz', default: () => 'now()' })
  nextAttemptAt: Date;

  @Column({ name: 'claimed_at', type: 'timestamptz', nullable: true })
  claimedAt: Date | null;

  @Column({ name: 'issue_number', type: 'int', nullable: true })
  issueNumber: number | null;

  @Column({ name: 'issue_url', type: 'varchar', length: 255, nullable: true })
  issueUrl: string | null;

  @Column({ name: 'synced_at', type: 'timestamptz', nullable: true })
  syncedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
