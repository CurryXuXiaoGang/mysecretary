import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

// 一次对话（一条用户消息）里对任务做的一批改动；整批可以一起撤销
@Entity('task_undo_batches')
@Index('uq_task_undo_batches_user_key', ['userId', 'batchKey'], { unique: true })
@Index('idx_task_undo_batches_user_latest', ['userId', 'undoneAt', 'id'])
export class TaskUndoBatch {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  // 每次 streamChat 生成的批次标识，同一轮里的多个工具调用共用
  @Column({ name: 'batch_key', type: 'varchar', length: 64 })
  batchKey: string;

  // 触发这一轮改动的用户消息编号
  @Column({ name: 'source_message_id', type: 'bigint', nullable: true })
  sourceMessageId: string | null;

  @Column({ name: 'undone_at', type: 'timestamptz', nullable: true })
  undoneAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
