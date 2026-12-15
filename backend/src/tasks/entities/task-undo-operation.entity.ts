import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { TaskUndoBatch } from './task-undo-batch.entity';

// 撤销批次里的单次任务改动：新建、修改或删除。按发生顺序保存，撤销时倒序还原
@Entity('task_undo_operations')
@Index('idx_task_undo_operations_batch', ['batchId'])
export class TaskUndoOperation {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'batch_id', type: 'bigint' })
  batchId: string;

  @ManyToOne(() => TaskUndoBatch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'batch_id' })
  batch: TaskUndoBatch;

  // create / update / delete
  @Column({ type: 'varchar', length: 16 })
  kind: string;

  @Column({ name: 'task_id', type: 'bigint' })
  taskId: string;

  // 改动前任务行的完整快照（新建时为空）
  @Column({ name: 'before_state', type: 'jsonb', nullable: true })
  beforeState: Record<string, unknown> | null;

  // 改动后任务行的完整快照（删除时为空）
  @Column({ name: 'after_state', type: 'jsonb', nullable: true })
  afterState: Record<string, unknown> | null;

  // 删除操作额外保存被连带删除/解挂的子树快照
  @Column({ type: 'jsonb', nullable: true })
  payload: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
