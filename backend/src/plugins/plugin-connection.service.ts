import { createHash, randomBytes } from 'node:crypto';
import { BadGatewayException, BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { AnalyticsService } from '../analytics/analytics.service';
import type { User } from '../users/entities/user.entity';
import { PluginDirectory } from './plugin-directory';
import { PluginInstallationsService } from './plugin-installations.service';
import { TokenCrypto, PLUGIN_TOKEN_CRYPTO } from './token-crypto';
import { PluginNotFoundError, PluginNotInstalledError, ReauthRequiredError } from './plugin-errors';
import { audienceOf, isKeyConnector, pick, type ConnectionStatus, type AccessHandle, type TokenSet, type PluginProvider, type PluginUserContext } from './plugin.types';
import type { Language } from '../i18n/language';
import { currentLanguage } from '../i18n/language-context';
import { t } from '../i18n/messages';
import { errorKind } from '../common/error.util';

/** 网页版发起的授权，标识带这个前缀：结束后跳回网页，不是停在「回到 App」的页面。
 *  写在标识里而不是表里：链接失效时表里已经没有这一行，仍要知道该回哪里 */
export const WEB_STATE_PREFIX = 'w.';

// 使用统计里的第三方服务名；以后接新的账号插件时在这里和 events.json 各加一项
const PROVIDER_NAMES: Partial<Record<string, string>> = { 'feishu-notes': 'feishu' };

const KEY_RE = /^[\x21-\x7e]{8,4096}$/;

interface ConsumedState {
  user_id: string;
  plugin_id: string;
  code_verifier: string;
  consented_at: Date;
}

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
    private readonly directory: PluginDirectory,
    private readonly installations: PluginInstallationsService,
    private readonly config: ConfigService,
    @Inject(PLUGIN_TOKEN_CRYPTO) private readonly crypto: TokenCrypto | null,
    private readonly analytics: AnalyticsService,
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

  async start(user: User, pluginId: string, client?: 'web'): Promise<{ authorizeUrl: string }> {
    const provider = await this.directory.getAvailable(pluginId, audienceOf(user), user.isTest === true);
    const connector = provider.account?.connector;
    if (!connector || isKeyConnector(connector)) throw new PluginNotFoundError();
    if (!await this.installations.isInstalled(user.id, pluginId)) {
      throw new PluginNotInstalledError();
    }

    const state = `${client === 'web' ? WEB_STATE_PREFIX : ''}${randomBytes(32).toString('base64url')}`;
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

    const authorizeUrl = connector.authorizeUrl({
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
    const deleteResult: [ConsumedState[], number] = await this.dataSource.query(
      `DELETE FROM plugin_oauth_states
       WHERE state = $1 AND expires_at > now()
       RETURNING user_id, plugin_id, code_verifier, consented_at`,
      [q.state ?? ''],
    );

    const returnedRows = deleteResult[0];
    if (!returnedRows.length) {
      return { pluginId: null, ok: false, reasonKey: 'plugin.connect.linkExpired', language: 'zh' };
    }

    const [state] = returnedRows;
    const result = await this.finishConnection(state, q);
    const provider = PROVIDER_NAMES[state.plugin_id];
    if (provider) {
      const outcome = result.ok ? 'ok' : result.reasonKey.replace('plugin.connect.', '');
      void this.analytics.record(String(state.user_id), 'account_connection', { provider, result: outcome });
    }
    return result;
  }

  private async finishConnection(
    { user_id: userId, plugin_id: pluginId, code_verifier: codeVerifier, consented_at: consentedAt }: ConsumedState,
    q: { code?: string; error?: string },
  ): Promise<{ pluginId: string; ok: boolean; reasonKey?: string; language: Language }> {

    // 2. Load user language and timezone for localised page and PluginUserContext.
    const userRows: Array<{ language: 'zh' | 'en'; timezone: string; is_test: boolean }> = await this.dataSource.query(
      `SELECT language, timezone, is_test FROM users WHERE id = $1`,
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
      provider = await this.directory.getAvailable(pluginId, { userId, language }, userRows[0]?.is_test === true);
    } catch {
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    const connector = provider.account?.connector;
    if (!connector || isKeyConnector(connector) || !q.code) {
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

    // 7. Build an in-memory AccessHandle for onConnected.
    //    token() returns the just-exchanged token directly (no DB round-trip).
    //    invalidate() is a no-op because the row hasn't been persisted yet.
    const inMemoryAccessHandle: AccessHandle = {
      token: () => Promise.resolve(tokenSet.accessToken),
      invalidate: () => Promise.resolve(),
    };

    const ctx: PluginUserContext = { userId, timezone, language, now: new Date() };

    // 8. Let the plugin do first-time setup (e.g. create the Feishu Base).
    //    If it throws, we do NOT write or delete plugin_connections — the existing
    //    row (e.g. 'needs_reauth' from a previous session) is preserved.
    try {
      await connector.onConnected(ctx, inMemoryAccessHandle);
    } catch (err) {
      this.logger.warn(`插件 ${pluginId} onConnected 失败：${(err as Error).message}`);
      return { pluginId, ok: false, reasonKey: 'plugin.connect.setupFailed', language };
    }

    // 9. onConnected succeeded — persist the connection.  ON CONFLICT handles reconnect.
    try {
      await this.dataSource.query(
        `INSERT INTO plugin_connections
           (user_id, plugin_id, status, access_token_enc, refresh_token_enc,
            access_expires_at, refresh_expires_at, scopes, consented_at)
         VALUES ($1, $2, 'connected', $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id, plugin_id) DO UPDATE SET
           status            = 'connected',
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
    } catch (err) {
      this.logger.error(`插件 ${pluginId} 存储连接失败：${(err as Error).message}`);
      return { pluginId, ok: false, reasonKey: 'plugin.connect.unavailable', language };
    }

    return { pluginId, ok: true, language };
  }

  /**
   * 填密钥的连接：先真的调一次，通过了才加密存下。密钥不对和对方连不上给不同的话，两种都不动原来的连接。
   * 密钥不进日志和返回值
   */
  async connectWithKey(user: User, pluginId: string, raw: unknown): Promise<{ connected: true }> {
    const provider = await this.directory.getAvailable(pluginId, audienceOf(user), user.isTest === true);
    const connector = provider.account?.connector;
    if (!connector || !isKeyConnector(connector)) throw new PluginNotFoundError();
    if (!await this.installations.isInstalled(user.id, pluginId)) throw new PluginNotInstalledError();

    const language = currentLanguage();
    const service = pick(provider.account!.serviceName, language);
    const key = typeof raw === 'string' ? raw.trim() : '';
    // 密钥要放进请求头，只能是可见的 ASCII
    if (!KEY_RE.test(key)) throw new BadRequestException(t('plugin.key.malformed', { service }, language));
    if (!this.crypto) {
      this.logger.error('token 主密钥未配置，无法保存连接');
      throw new BadGatewayException(t('plugin.connect.unavailable', { service }, language));
    }

    const access: AccessHandle = { token: () => Promise.resolve(key), invalidate: () => Promise.resolve() };
    const ctx: PluginUserContext = {
      userId: user.id,
      timezone: user.timezone || 'Asia/Shanghai',
      language,
      now: new Date(),
      isTestAccount: user.isTest === true,
      account: { status: 'connected', access },
    };
    try {
      await connector.verify(ctx, key);
    } catch (err) {
      if (err instanceof ReauthRequiredError) {
        throw new BadRequestException(t('plugin.key.rejected', { service }, language));
      }
      // 只记错误种类：第三方的原话里可能带着请求内容
      this.logger.warn(`插件 ${pluginId} 核对密钥时连不上：${errorKind(err)}`);
      throw new BadGatewayException(t('plugin.key.unreachable', { service }, language));
    }

    await this.dataSource.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, consented_at)
       VALUES ($1, $2, 'connected', $3, now())
       ON CONFLICT (user_id, plugin_id) DO UPDATE SET
         status = 'connected', access_token_enc = $3, refresh_token_enc = NULL,
         access_expires_at = NULL, refresh_expires_at = NULL, scopes = NULL,
         consented_at = now(), updated_at = now()`,
      [user.id, pluginId, this.crypto.encrypt(key)],
    );
    return { connected: true };
  }

  async disconnect(userId: string, pluginId: string): Promise<void> {
    await this.dataSource.query(
      'DELETE FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
      [userId, pluginId],
    );
  }

  /**
   * 返回一个 AccessHandle；调用 token() 时：
   * - 距到期 > 5 分钟：直接解密返回
   * - ≤ 5 分钟 且 refresh_token_enc 为 null：标 needs_reauth，抛 ReauthRequiredError
   * - ≤ 5 分钟 且 有 refresh_token_enc：在行锁事务里续期（确保只续一次），
   *   续期失败时在事务外标 needs_reauth、清空密文，然后重抛 ReauthRequiredError
   */
  accessFor(userId: string, provider: PluginProvider): AccessHandle {
    if (!this.crypto) {
      return {
        token: () => Promise.reject(new ReauthRequiredError()),
        invalidate: () => Promise.resolve(),
      };
    }
    const crypto = this.crypto;
    const connector = provider.account!.connector;
    const pluginId = provider.manifest.id;
    const ds = this.dataSource;

    const markNeedsReauth = (): Promise<void> =>
      ds.query(
        `UPDATE plugin_connections
            SET status = 'needs_reauth', access_token_enc = NULL,
                refresh_token_enc = NULL, updated_at = now()
          WHERE user_id = $1 AND plugin_id = $2`,
        [userId, pluginId],
      );

    // 密钥没有续期一说：有就用，对方不认了由插件调 invalidate
    if (isKeyConnector(connector)) {
      return {
        invalidate: markNeedsReauth,
        token: async (): Promise<string> => {
          const rows: { access_token_enc: string | null }[] = await ds.query(
            'SELECT access_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
            [userId, pluginId],
          );
          if (!rows[0]?.access_token_enc) throw new ReauthRequiredError();
          return crypto.decrypt(rows[0].access_token_enc);
        },
      };
    }

    return {
      invalidate: markNeedsReauth,

      token: async (): Promise<string> => {
        // ── 快路径：无锁读 ──────────────────────────────────────────────
        const rows: {
          access_token_enc: string | null;
          refresh_token_enc: string | null;
          access_expires_at: string | null;
        }[] = await ds.query(
          `SELECT access_token_enc, refresh_token_enc, access_expires_at::text
             FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2`,
          [userId, pluginId],
        );

        if (!rows.length) {
          throw new ReauthRequiredError();
        }

        const r = rows[0];
        const fiveMinLater = new Date(Date.now() + 5 * 60 * 1000);

        if (
          r.access_token_enc !== null &&
          r.access_expires_at !== null &&
          new Date(r.access_expires_at) > fiveMinLater
        ) {
          return crypto.decrypt(r.access_token_enc);
        }

        // 没有 refresh token → 无法续期，直接标 needs_reauth（无锁 UPDATE 即可）
        if (r.refresh_token_enc === null) {
          await markNeedsReauth();
          throw new ReauthRequiredError();
        }

        // ── 慢路径：行锁事务，只续一次 ─────────────────────────────────
        // reauthNeeded 在事务内设为 true，使事务外的 catch 能在回滚后写 needs_reauth
        let reauthNeeded = false;
        try {
          return await ds.transaction(async (manager) => {
            const locked: typeof rows = await manager.query(
              `SELECT access_token_enc, refresh_token_enc, access_expires_at::text
                 FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2 FOR UPDATE`,
              [userId, pluginId],
            );

            if (!locked.length) {
              throw new ReauthRequiredError();
            }

            const lk = locked[0];
            const fiveMinLaterInTx = new Date(Date.now() + 5 * 60 * 1000);

            // 重新检查：另一个并发调用可能已经续期
            if (
              lk.access_token_enc !== null &&
              lk.access_expires_at !== null &&
              new Date(lk.access_expires_at) > fiveMinLaterInTx
            ) {
              return crypto.decrypt(lk.access_token_enc);
            }

            // 二次检查 refresh_token（持锁后再确认）
            if (lk.refresh_token_enc === null) {
              reauthNeeded = true;
              throw new ReauthRequiredError();
            }

            const oldRefreshToken = crypto.decrypt(lk.refresh_token_enc);
            let tokenSet: TokenSet;
            try {
              tokenSet = await connector.refresh(oldRefreshToken);
            } catch (err) {
              if (err instanceof ReauthRequiredError) {
                reauthNeeded = true;
              }
              throw err;
            }

            // 写入两份新密文（rotate refresh token；新 refreshToken 为空则存 NULL）
            const newAccessEnc = crypto.encrypt(tokenSet.accessToken);
            const newRefreshEnc = tokenSet.refreshToken ? crypto.encrypt(tokenSet.refreshToken) : null;

            await manager.query(
              `UPDATE plugin_connections
                 SET access_token_enc = $1, refresh_token_enc = $2,
                     access_expires_at = $3, refresh_expires_at = $4,
                     status = 'connected', updated_at = now()
               WHERE user_id = $5 AND plugin_id = $6`,
              [
                newAccessEnc,
                newRefreshEnc,
                tokenSet.accessExpiresAt,
                tokenSet.refreshExpiresAt ?? null,
                userId,
                pluginId,
              ],
            );

            return tokenSet.accessToken;
          });
        } catch (err) {
          // 事务已回滚；在事务外将状态更新为 needs_reauth（单独的写操作）
          if (reauthNeeded) {
            await markNeedsReauth();
          }
          throw err;
        }
      },
    };
  }
}
