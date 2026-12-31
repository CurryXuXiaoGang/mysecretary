import { Column, Entity, PrimaryColumn } from 'typeorm';

// 对方改过、这个用户还没确认的功能
@Entity('remote_plugin_disabled')
export class RemotePluginDisabled {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @PrimaryColumn({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  @PrimaryColumn({ type: 'varchar', length: 64 })
  tool: string;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
