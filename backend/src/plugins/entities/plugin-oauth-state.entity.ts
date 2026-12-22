import { Entity, PrimaryColumn, Column, Index } from 'typeorm';

// OAuth PKCE 状态令牌，10 分钟过期，只能使用一次；(user_id) 上有索引便于删过期行
@Entity('plugin_oauth_states')
@Index('idx_plugin_oauth_states_user_id', ['userId'])
export class PluginOAuthState {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  state: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  @Column({ name: 'plugin_id', type: 'varchar', length: 40 })
  pluginId: string;

  @Column({ name: 'code_verifier', type: 'varchar', length: 128 })
  codeVerifier: string;

  @Column({ name: 'consented_at', type: 'timestamptz' })
  consentedAt: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
