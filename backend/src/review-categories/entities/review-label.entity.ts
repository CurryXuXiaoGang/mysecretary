import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

// 一个用户对一个事情名字的分类。只存名字的摘要，不另存一份标题
@Entity('review_labels')
export class ReviewLabel {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @PrimaryColumn({ name: 'title_hash', type: 'varchar', length: 64 })
  titleHash: string;

  // 自带大类的键，或长出来、用户自己写的名字
  @Column({ type: 'varchar', length: 20 })
  major: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  sub: string | null;

  // 用户改过的，归类时不覆盖
  @Column({ name: 'by_user', type: 'boolean', default: false })
  byUser: boolean;

  // 这个大类是从「其他」里攒出来的；最多 5 个这样的大类
  @Column({ type: 'boolean', default: false })
  grown: boolean;

  // 下面三个都是目标任务编号（字符串）：问过模型的、模型说对得上的、用户否掉的
  @Column({ name: 'asked_goal_ids', type: 'jsonb', default: () => "'[]'" })
  askedGoalIds: string[];

  @Column({ name: 'goal_ids', type: 'jsonb', default: () => "'[]'" })
  goalIds: string[];

  @Column({ name: 'rejected_goal_ids', type: 'jsonb', default: () => "'[]'" })
  rejectedGoalIds: string[];

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
