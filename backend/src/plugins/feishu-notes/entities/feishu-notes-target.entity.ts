import { Entity, PrimaryColumn, Column } from 'typeorm';

// 记录每个用户在飞书里建的「我的秘书笔记」多维表格位置；重连时复用，不新建
@Entity('plugin_feishu_notes_targets')
export class FeishuNotesTarget {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ name: 'app_token', type: 'varchar', length: 64 })
  appToken: string;

  @Column({ name: 'table_id', type: 'varchar', length: 64 })
  tableId: string;

  @Column({ name: 'table_url', type: 'text' })
  tableUrl: string;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
