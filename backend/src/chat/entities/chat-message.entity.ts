import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import type { PluginCardRecord } from '../../plugins/plugin-output';

@Entity('chat_messages')
@Index(['userId', 'createdAt'])
export class ChatMessage {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'user_id' })
  user: User;

  // 1=user, 2=assistant
  @Column({ type: 'smallint' })
  role: number;

  @Column({ type: 'text' })
  content: string;

  // 1=文字, 2=语音转文字
  @Column({ name: 'input_type', type: 'smallint', default: 1 })
  inputType: number;

  @Column({ name: 'is_proactive_greeting', type: 'boolean', default: false })
  isProactiveGreeting: boolean;

  @Column({ name: 'related_task_ids', type: 'jsonb', nullable: true })
  relatedTaskIds: string[] | null;

  @Column({ name: 'counted_in_quota', type: 'boolean', default: false })
  countedInQuota: boolean;

  @Column({ name: 'plugin_cards', type: 'jsonb', nullable: true })
  pluginCards: PluginCardRecord[] | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
