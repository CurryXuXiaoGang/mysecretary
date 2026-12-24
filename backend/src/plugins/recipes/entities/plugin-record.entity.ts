import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

// 插件记录本：按 (user_id, plugin_id) 存，data 的键是字段 key（f1…）
// 线上索引以迁移为准：(user_id, plugin_id, day DESC, id DESC)；@Index 写不出排序方向
@Entity('plugin_records')
@Index('plugin_records_user_plugin_day_idx', ['userId', 'pluginId', 'day'])
export class PluginRecord {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'jsonb' })
  data: Record<string, unknown>;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
