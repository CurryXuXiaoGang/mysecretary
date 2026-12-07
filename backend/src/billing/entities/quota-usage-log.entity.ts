import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

@Entity('quota_usage_logs')
export class QuotaUsageLog {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ name: 'chat_message_id', type: 'bigint', nullable: true })
  chatMessageId: string | null;

  // daily_free | purchased_package
  @Column({ type: 'varchar', length: 32 })
  source: string;

  @Column({ name: 'package_order_id', type: 'bigint', nullable: true })
  packageOrderId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
