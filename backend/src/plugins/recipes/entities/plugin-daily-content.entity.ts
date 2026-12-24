import { Entity, PrimaryColumn, Column } from 'typeorm';

// 模型写的每日卡片按天缓存；settings_hash 和当前设置对不上就作废
@Entity('plugin_daily_content')
export class PluginDailyContent {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @PrimaryColumn({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  @PrimaryColumn({ name: 'day', type: 'date' })
  day: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ name: 'settings_hash', type: 'varchar', length: 64 })
  settingsHash: string;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
