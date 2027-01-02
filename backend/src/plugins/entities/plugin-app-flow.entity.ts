import { Entity, PrimaryColumn, Column } from 'typeorm';

// 进行中（或刚失败）的两步连接；主键 (user_id, plugin_id)。列的含义见 migrations/2027-01-06-feishu-own-app.sql
@Entity('plugin_app_flows')
export class PluginAppFlow {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' }) userId: string;
  @PrimaryColumn({ name: 'plugin_id', type: 'varchar', length: 40 }) pluginId: string;
  @Column({ name: 'run_id', type: 'uuid', default: () => 'gen_random_uuid()' }) runId: string;
  @Column({ type: 'varchar', length: 16 }) phase: 'register' | 'authorize' | 'setup' | 'failed';
  @Column({ type: 'varchar', length: 16, nullable: true }) reason: string | null;
  @Column({ type: 'varchar', length: 16, nullable: true }) notice: string | null;
  @Column({ name: 'total_steps', type: 'smallint' }) totalSteps: number;
  @Column({ name: 'app_id', type: 'varchar', length: 64, nullable: true }) appId: string | null;
  @Column({ name: 'app_secret_enc', type: 'text', nullable: true }) appSecretEnc: string | null;
  @Column({ name: 'device_code_enc', type: 'text', nullable: true }) deviceCodeEnc: string | null;
  @Column({ type: 'text', nullable: true }) link: string | null;
  @Column({ name: 'link_expires_at', type: 'timestamptz', nullable: true }) linkExpiresAt: Date | null;
  @Column({ name: 'interval_seconds', type: 'int', default: 5 }) intervalSeconds: number;
  @Column({ name: 'next_poll_at', type: 'timestamptz', default: () => 'now()' }) nextPollAt: Date;
  @Column({ type: 'smallint', default: 0 }) relinks: number;
  @Column({ name: 'access_token_enc', type: 'text', nullable: true }) accessTokenEnc: string | null;
  @Column({ name: 'refresh_token_enc', type: 'text', nullable: true }) refreshTokenEnc: string | null;
  @Column({ name: 'access_expires_at', type: 'timestamptz', nullable: true }) accessExpiresAt: Date | null;
  @Column({ name: 'refresh_expires_at', type: 'timestamptz', nullable: true }) refreshExpiresAt: Date | null;
  @Column({ type: 'text', nullable: true }) scopes: string | null;
  @Column({ name: 'base_token', type: 'varchar', length: 64, nullable: true }) baseToken: string | null;
  @Column({ name: 'base_url', type: 'text', nullable: true }) baseUrl: string | null;
  @Column({ name: 'base_requested_at', type: 'timestamptz', nullable: true }) baseRequestedAt: Date | null;
  @Column({ name: 'consented_at', type: 'timestamptz' }) consentedAt: Date;
  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' }) createdAt: Date;
}
