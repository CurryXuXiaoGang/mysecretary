import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import type { User } from '../users/entities/user.entity';
import { PluginRegistry } from './plugin-registry';
import { PluginInstallationsService } from './plugin-installations.service';
import { TokenCrypto, PLUGIN_TOKEN_CRYPTO } from './token-crypto';
import { PluginNotFoundError, PluginNotInstalledError } from './plugin-errors';
import type { ConnectionStatus, AccessHandle, TokenSet, PluginProvider, PluginUserContext } from './plugin.types';
import type { Language } from '../i18n/language';

/** Generates a PKCE pair per RFC 7636 S256. */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');   // 43 chars — within [43, 128]
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

@Injectable()
export class PluginConnectionService {
  private readonly logger = new Logger(PluginConnectionService.name);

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

  async handleCallback(
    q: { code?: string; state?: string; error?: string },
  ): Promise<{ pluginId: string | null; ok: boolean; reasonKey?: string; language: Language }> {
    // 1. Atomic consume — DELETE returns the row only if it exists AND is not expired.
    //    After this, the state can never be used again.
    // TypeORM DataSource.query() for DELETE ... RETURNING returns [rowsArray, affectedCount].
    const deleteResult: [Array<{
      user_id: string;
      plugin_id: string;
      code_verifier: string;
      consented_at: Date;
    }>, number] = await this.dataSource.query(
      `DELETE FROM plugin_oauth_states
       WHERE state = $1 AND expires_at > now()
       RETURNING user_id, plugin_id, code_verifier, consented_at`,
      [q.state ?? ''],
    );

    const returnedRows = deleteResult[0];
    if (!returnedRows.length) {
      return { pluginId: null, ok: false, reasonKey: 'plugin.connect.linkExpired', language: 'zh' };
    }

    const { user_id: userId, plugin_id: pluginId, code_verifier: codeVerifier, consented_at: consentedAt } = returnedRows[0];

    // 2. Load user language and timezone for localised page and PluginUserContext.
    const userRows: Array<{ language: 'zh' | 'en'; timezone: string }> = await this.dataSource.query(
      `SELECT language, timezone FROM users WHERE id = $1`,
      [userId],
    );
    const language: Language = userRows[0]?.language ?? 'zh';
    const timezone: string = userRows[0]?.timezone ?? 'Asia/Shanghai';

    // 3. If the third-party returned an error (e.g. user denied), state was consumed above;
    //    no exchange, no connection row.
    if (q.error) {
      return { pluginId, ok: false, reasonKey: 'plugin.connect.denied', language };
    }

    // 4. Find the provider and its connector.
    let provider: PluginProvider;
    try {
      provider = this.registry.getAvailable(pluginId, userId);
    } catch {
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    const connector = provider.account?.connector;
    if (!connector || !q.code) {
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    // 5. Exchange code for tokens.
    let tokenSet: TokenSet;
    try {
      const redirectUri = this.config.get<string>('plugins.oauth_redirect_url', '');
      tokenSet = await connector.exchangeCode({ code: q.code, codeVerifier, redirectUri });
    } catch (err) {
      this.logger.warn(`插件 ${pluginId} 换取凭证失败：${(err as Error).message}`);
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    // 6. Encrypt — no plaintext token ever reaches the database column.
    if (!this.crypto) {
      this.logger.error('token 主密钥未配置，无法保存连接');
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    const accessTokenEnc = this.crypto.encrypt(tokenSet.accessToken);
    const refreshTokenEnc = tokenSet.refreshToken
      ? this.crypto.encrypt(tokenSet.refreshToken)
      : null;

    // 7. Upsert the connection row.  ON CONFLICT handles the reconnect case.
    await this.dataSource.query(
      `INSERT INTO plugin_connections
         (user_id, plugin_id, status, access_token_enc, refresh_token_enc,
          access_expires_at, refresh_expires_at, scopes, consented_at)
       VALUES ($1, $2, 'connected', $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id, plugin_id) DO UPDATE SET
         status           = 'connected',
         access_token_enc  = $3,
         refresh_token_enc = $4,
         access_expires_at  = $5,
         refresh_expires_at = $6,
         scopes            = $7,
         consented_at      = $8,
         updated_at        = now()`,
      [
        userId, pluginId, accessTokenEnc, refreshTokenEnc,
        tokenSet.accessExpiresAt, tokenSet.refreshExpiresAt,
        tokenSet.scopes, consentedAt,
      ],
    );

    // 8. Build a minimal AccessHandle for onConnected.
    //    Full refresh logic (row-lock, 5-min window) is in task 2.4.
    const crypto = this.crypto;
    const ds = this.dataSource;
    const accessHandle: AccessHandle = {
      async token(): Promise<string> {
        const r: Array<{ access_token_enc: string }> = await ds.query(
          `SELECT access_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
          [userId, pluginId],
        );
        if (!r.length) throw new Error('Connection not found');
        return crypto.decrypt(r[0].access_token_enc);
      },
    };

    const ctx: PluginUserContext = { userId, timezone, language, now: new Date() };

    // 9. Let the plugin do first-time setup (e.g. create the Feishu Base).
    //    If it throws, we roll back by deleting the connection row we just inserted.
    try {
      await connector.onConnected(ctx, accessHandle);
    } catch (err) {
      this.logger.warn(`插件 ${pluginId} onConnected 失败：${(err as Error).message}`);
      await this.dataSource.query(
        `DELETE FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
        [userId, pluginId],
      );
      return { pluginId, ok: false, reasonKey: 'plugin.connect.setupFailed', language };
    }

    return { pluginId, ok: true, language };
  }
}
