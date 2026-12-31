import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// 外部服务插件；package 里没有密钥（密钥在 plugin_connections）
@Entity('remote_plugins')
@Index('remote_plugins_user_id_idx', ['userId'])
export class RemotePlugin {
  @PrimaryColumn({ type: 'varchar', length: 10 })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ type: 'jsonb' })
  package: unknown;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
