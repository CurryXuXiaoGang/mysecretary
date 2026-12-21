import { Entity, PrimaryColumn, Column } from 'typeorm';

// 记录用户安装的插件；主键 (user_id, plugin_id)
@Entity('plugin_installations')
export class PluginInstallation {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @PrimaryColumn({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  @Column({ name: 'installed_at', type: 'timestamptz', default: () => 'now()' })
  installedAt: Date;
}
