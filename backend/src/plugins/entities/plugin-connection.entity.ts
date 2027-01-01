import { Entity, PrimaryColumn, Column } from 'typeorm';

// 记录用户已连接的第三方账号；主键 (user_id, plugin_id)
@Entity('plugin_connections')
export class PluginConnection {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId: string;

  @PrimaryColumn({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  @Column({ type: 'varchar', length: 16 })
  status: 'connected' | 'needs_reauth';

  @Column({ name: 'access_token_enc', type: 'text', nullable: true })
  accessTokenEnc: string | null;

  @Column({ name: 'refresh_token_enc', type: 'text', nullable: true })
  refreshTokenEnc: string | null;

  @Column({ name: 'access_expires_at', type: 'timestamptz', nullable: true })
  accessExpiresAt: Date | null;

  @Column({ name: 'refresh_expires_at', type: 'timestamptz', nullable: true })
  refreshExpiresAt: Date | null;

  @Column({ type: 'text', nullable: true })
  scopes: string | null;

  /** 笔记插件里用户选的「记到哪个文件夹」；没选是 null */
  @Column({ name: 'folder_id', type: 'varchar', length: 100, nullable: true })
  folderId: string | null;

  @Column({ name: 'folder_name', type: 'text', nullable: true })
  folderName: string | null;

  @Column({ name: 'consented_at', type: 'timestamptz' })
  consentedAt: Date;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
