import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

/** 照计划排的目标上记着的排法。days 里 1 是周一；byUser 是日子由用户自己说的；through 是排到了哪天；weeks 是排的时候一共几周；preview 是照哪条消息里给看过的那份排的 */
export interface TaskPlanSchedule { days: number[]; byUser: boolean; time: string; through: string; weeks: number; preview: string }

@Entity('tasks')
@Index(['userId', 'level', 'periodStart', 'periodEnd'])
@Index(['parentId'])
export class Task {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ name: 'parent_id', type: 'bigint', nullable: true })
  parentId: string | null;

  @ManyToOne(() => Task, { nullable: true })
  @JoinColumn({ name: 'parent_id' })
  parent: Task;

  @OneToMany(() => Task, (task) => task.parent)
  children: Task[];

  // 1=年, 5=季, 2=月, 3=周, 4=日（大小顺序见 goal-levels.ts）
  @Column({ type: 'smallint' })
  level: number;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ name: 'period_start', type: 'date' })
  periodStart: string;

  @Column({ name: 'period_end', type: 'date' })
  periodEnd: string;

  // 仅日级别使用
  @Column({ name: 'start_time', type: 'time', nullable: true })
  startTime: string | null;

  @Column({ name: 'end_time', type: 'time', nullable: true })
  endTime: string | null;

  @Column({ name: 'estimated_duration_min', type: 'int', nullable: true })
  estimatedDurationMin: number | null;

  // 1=未开始/进行中, 2=已完成, 3=已取消/已放弃, 4=没做到，只用于年月周目标
  @Column({ type: 'smallint', default: 1 })
  status: number;

  // 没做到的原因，只有 status=4 才有（规则见 task-history.ts）
  @Column({ name: 'outcome_note', type: 'varchar', length: 200, nullable: true })
  outcomeNote: string | null;

  // 1=用户聊天直接创建, 2=由上级任务拆解生成, 3=系统批量计算调整
  @Column({ type: 'smallint' })
  source: number;

  @Column({ name: 'source_message_id', type: 'bigint', nullable: true })
  sourceMessageId: string | null;

  // 仅日级别使用
  @Column({ name: 'synced_to_system_calendar', type: 'boolean', default: false })
  syncedToSystemCalendar: boolean;

  @Column({ name: 'last_synced_at', type: 'timestamptz', nullable: true })
  lastSyncedAt: Date | null;

  // 拆解方案
  @Column({ name: 'plan_id', type: 'varchar', length: 40, nullable: true })
  planId: string | null;

  @Column({ name: 'plan_start_stage', type: 'smallint', nullable: true })
  planStartStage: number | null;

  // YYYY-MM-DD 字符串；TypeORM 返回 date 列时用文本取避免时区挪一天
  @Column({ name: 'plan_started_on', type: 'date', nullable: true })
  planStartedOn: string | null;

  @Column({ name: 'plan_practice', type: 'varchar', length: 40, nullable: true })
  planPractice: string | null;

  // 只有照计划排的目标有；以前按方案建的目标没记，是空的
  @Column({ name: 'plan_schedule', type: 'jsonb', nullable: true })
  planSchedule: TaskPlanSchedule | null;

  // 第一次延期之前的日期；没延期过为空，读的时候用 originalDate ?? periodStart
  @Column({ name: 'original_date', type: 'date', nullable: true })
  originalDate: string | null;

  // 日级任务改到更晚日期的累计次数
  @Column({ name: 'postpone_count', type: 'smallint', default: 0 })
  postponeCount: number;

  // 标记为已完成的时刻；未完成、已取消时为空
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  // 只有目标记：false 是不拆；true 和空（上线前就有的）都算拆
  @Column({ name: 'auto_split', type: 'boolean', nullable: true })
  autoSplit: boolean | null;

  // 旧列，下一版删：goalIds 的第一个。读的时候并进 goalIds（见 goal-links.ts）
  @Column({ name: 'goal_id', type: 'bigint', nullable: true })
  goalId: string | null;

  // 只有日级任务记：除了从哪拆出来的以外，还算在哪几个目标里。不建外键，目标删了就连不上，撤销后又连上
  @Column({ name: 'goal_ids', type: 'bigint', array: true, default: () => "'{}'" })
  goalIds: string[];

  // 从它拆出来、后来被用户去掉了的目标：夜间排期不再给它在这一天补
  @Column({ name: 'dropped_goal_ids', type: 'bigint', array: true, default: () => "'{}'" })
  droppedGoalIds: string[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
