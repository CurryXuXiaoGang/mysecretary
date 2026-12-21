import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import type { User } from '../users/entities/user.entity';
import { PluginRegistry } from './plugin-registry';
import { PluginInstallationsService } from './plugin-installations.service';
import { TokenCrypto, PLUGIN_TOKEN_CRYPTO } from './token-crypto';
import { PluginNotFoundError, PluginNotInstalledError } from './plugin-errors';
import type { ConnectionStatus } from './plugin.types';

/** Generates a PKCE pair per RFC 7636 S256. */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');   // 43 chars — within [43, 128]
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

@Injectable()
export class PluginConnectionService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly registry: PluginRegistry,
    private readonly installations: PluginInstallationsService,
    private readonly config: ConfigService,
    @Inject(PLUGIN_TOKEN_CRYPTO) private readonly crypto: TokenCrypto | null,
  ) {}

  /**
   * 读取 plugin_connections 表，返回每个 pluginId 的连接状态。
   * 表里没有该用户该插件的行时，Map 中该键不存在，调用方应视为 'none'。
   */
  async statusFor(userId: string, pluginIds: string[]): Promise<Map<string, ConnectionStatus>> {
    const result = new Map<string, ConnectionStatus>();
    if (pluginIds.length === 0) return result;
    const rows = await this.dataSource.query<Array<{ plugin_id: string; status: string }>>(
      `SELECT plugin_id, status
         FROM plugin_connections
        WHERE user_id = $1::bigint
          AND plugin_id = ANY($2)`,
      [userId, pluginIds],
    );
    for (const row of rows) {
      result.set(row.plugin_id, row.status as ConnectionStatus);
    }
    return result;
  }

  async start(user: User, pluginId: string): Promise<{ authorizeUrl: string }> {
    const provider = this.registry.getAvailable(pluginId, user.id);
    if (!provider.account) throw new PluginNotFoundError();
    if (!await this.installations.isInstalled(user.id, pluginId)) {
      throw new PluginNotInstalledError();
    }

    const state = randomBytes(32).toString('base64url');
    const { verifier, challenge } = createPkcePair();
    const redirectUri = this.config.get<string>('plugins.oauth_redirect_url') ?? '';
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);   // 10 minutes

    await this.dataSource.query(
      `INSERT INTO plugin_oauth_states
         (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ($1, $2::bigint, $3, $4, now(), $5)`,
      [state, user.id, pluginId, verifier, expiresAt],
    );

    // Housekeeping: purge rows whose expiry passed more than 1 day ago
    await this.dataSource.query(
      `DELETE FROM plugin_oauth_states WHERE expires_at < now() - interval '1 day'`,
    );

    const authorizeUrl = provider.account.connector.authorizeUrl({
      state,
      codeChallenge: challenge,
      redirectUri,
    });

    return { authorizeUrl };
  }
}
