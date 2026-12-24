import { Entity, PrimaryColumn, Column } from 'typeorm';

// 每日卡片按天保存：AI 写的内容，或者用户自己写好的内容出到第几条；settings_hash 和当前设置对不上就作废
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

  /** 自己写好的内容出到这一轮的第几个，从 0 起；AI 写的为空 */
  @Column({ name: 'pool_pos', type: 'int', nullable: true })
  poolPos: number | null;

  /** 第几轮，从 0 起；AI 写的为空 */
  @Column({ name: 'pool_round', type: 'int', nullable: true })
  poolRound: number | null;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
