import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// 一条使用记录。没有用户编号：subject 是带密钥的摘要。客户端没带、或不是请求触发的（定时任务），平台、版本、会话为空
@Entity('usage_events')
@Index('usage_events_subject_occurred_idx', ['subject', 'occurredAt'])
@Index('usage_events_occurred_idx', ['occurredAt'])
export class UsageEvent {
  @PrimaryColumn({ name: 'event_id', type: 'uuid' })
  eventId: string;

  @Column({ type: 'varchar', length: 64 })
  subject: string;

  @Column({ type: 'varchar', length: 40 })
  name: string;

  @Column({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt: Date;

  @Column({ name: 'received_at', type: 'timestamptz', default: () => 'now()' })
  receivedAt: Date;

  @Column({ type: 'varchar', length: 10, nullable: true })
  platform: string | null;

  @Column({ name: 'app_version', type: 'varchar', length: 32, nullable: true })
  appVersion: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  language: string | null;

  @Column({ name: 'session_id', type: 'uuid', nullable: true })
  sessionId: string | null;

  // 会话内的序号，只有客户端记的事件有
  @Column({ type: 'int', nullable: true })
  seq: number | null;

  @Column({ type: 'jsonb', default: {} })
  props: Record<string, unknown>;
}
