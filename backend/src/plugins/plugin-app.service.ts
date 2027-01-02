// 两步连接：在用户自己的飞书里建应用，再授权。进行到哪一步存在 plugin_app_flows，两端照 view() 给的内容画。
// 接口约定见 openspec 的 plugin/account-link 和 add-feishu-own-app 的 design.md
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { errorKind } from '../common/error.util';
import type { Language } from '../i18n/language';
import { currentLanguage } from '../i18n/language-context';
import { t, type MessageKey } from '../i18n/messages';
import type { User } from '../users/entities/user.entity';
import { PluginConnectionService } from './plugin-connection.service';
import { PluginDirectory } from './plugin-directory';
import { OwnAppError, PluginNotFoundError, PluginNotInstalledError, type OwnAppErrorKind } from './plugin-errors';
import { PluginInstallationsService } from './plugin-installations.service';
import { audienceOf, isKeyConnector, type DeviceLink, type OwnApp, type OwnAppSteps, type PluginProvider, type PluginUserContext, type SetupDraft, type TokenSet } from './plugin.types';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from './token-crypto';

const RENEW_WITHIN_MS = 4 * 86_400_000;
const MAX_RELINKS = 5;
// 建表要连着发几个请求，这段时间里别的查询不插手
const SETUP_HOLD_SECONDS = 60;
const REASONS = ['expired', 'denied', 'blocked', 'approval', 'lark', 'scope', 'unreachable', 'setup'] as const;

export type AppFlowView = {
  state: 'waiting' | 'failed' | 'connected';
  step: number; totalSteps: number;
  title: string; text: string; notice: string | null;
  link: string | null; openLabel: string; checkLabel: string; scanHint: string; expiresText: string | null;
  retryLabel: string | null;
  reason: (typeof REASONS)[number] | null;
  pollAfterMs: number | null;
};

export type AppConnectView = {
  notes: string[]; buttonLabel: string; disconnectNote: string; uninstallNote: string | null; flow: AppFlowView | null;
};

type Flow = {
  phase: 'register' | 'authorize' | 'setup' | 'failed';
  reason: AppFlowView['reason']; notice: 'relinked' | 'appGone' | null; total_steps: number;
  app_id: string | null; app_secret_enc: string | null; device_code_enc: string | null;
  link: string | null; link_expires_at: Date | null; interval_seconds: number; relinks: number;
  access_token_enc: string | null; refresh_token_enc: string | null; access_expires_at: Date | null;
  base_token: string | null; base_url: string | null; base_requested_at: Date | null;
};

type Connection = { status: string; app_id: string | null; app_secret_enc: string | null };

/** 一次请求里要用的东西 */
type Target = { user: User; pluginId: string; steps: OwnAppSteps };

const text = (key: string, language: Language, params?: Record<string, string | number>) =>
  t(`plugin.app.${key}` as MessageKey, params, language);

@Injectable()
export class PluginAppService {
  private readonly logger = new Logger(PluginAppService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly directory: PluginDirectory,
    private readonly installations: PluginInstallationsService,
    private readonly connections: PluginConnectionService,
    @Inject(PLUGIN_TOKEN_CRYPTO) private readonly crypto: TokenCrypto | null,
    private readonly analytics: AnalyticsService,
  ) {}

  /** 详情页用。不走两步连接的插件、用全局应用的老连接返回 null */
  async describe(userId: string, provider: PluginProvider): Promise<AppConnectView | null> {
    const connector = provider.account?.connector;
    if (!connector || isKeyConnector(connector) || !connector.ownApp) return null;
    const pluginId = provider.manifest.id;
    const connection = await this.connection(userId, pluginId);
    if (connection && connection.app_id === null) return null;
    const flow = await this.flow(userId, pluginId);
    const language = currentLanguage();
    const reauth = connection?.status === 'needs_reauth' && !!connection.app_secret_enc;
    return {
      notes: (reauth ? ['note.scope'] : ['note.app', 'note.remove', 'note.scope', 'note.blocked']).map((k) => text(k, language)),
      buttonLabel: text(reauth ? 'reauthButton' : 'connectButton', language),
      disconnectNote: text('disconnectNote', language),
      uninstallNote: flow?.app_id || connection?.app_id ? text('uninstallNote', language) : null,
      flow: flow ? this.view(flow, language) : null,
    };
  }

  /** 开始，或者接着上次的 */
  async start(user: User, pluginId: string): Promise<{ flow: AppFlowView }> {
    const target = await this.target(user, pluginId);
    const language = currentLanguage();
    const connection = await this.connection(user.id, pluginId);
    if (connection && connection.app_id === null) throw new PluginNotFoundError();
    if (connection?.status === 'connected') return { flow: this.connectedView(language) };

    const flow = await this.flow(user.id, pluginId);
    if (flow && flow.phase !== 'failed' && flow.link_expires_at && flow.link_expires_at.getTime() > Date.now()) {
      return { flow: this.view(flow, language) };
    }
    if (!flow) {
      await this.dataSource.query(
        `INSERT INTO plugin_app_flows (user_id, plugin_id, phase, total_steps, consented_at)
         VALUES ($1, $2, 'register', $3, now()) ON CONFLICT DO NOTHING`,
        [user.id, pluginId, connection?.app_secret_enc ? 1 : 2],
      );
    }
    // 授权成功、只差建表的：令牌还能用就不再让用户点
    if (flow?.refresh_token_enc && flow.access_expires_at && flow.access_expires_at.getTime() > Date.now() + 60_000) {
      await this.write(target, { phase: 'setup', reason: null });
      await this.finish(target);
    } else {
      await this.open(target, flow, connection);
    }
    return { flow: await this.current(user.id, pluginId, language) ?? this.connectedView(language) };
  }

  /** 轮询：到了飞书给的间隔才真的去问；同时来几个请求只有一个去问 */
  async check(user: User, pluginId: string): Promise<{ flow: AppFlowView | null }> {
    const target = await this.target(user, pluginId);
    const [claimed]: [Flow[], number] = await this.dataSource.query(
      `UPDATE plugin_app_flows
          SET next_poll_at = now() + make_interval(secs => CASE WHEN phase = 'setup' THEN $3::int ELSE interval_seconds END)
        WHERE user_id = $1 AND plugin_id = $2 AND phase <> 'failed' AND next_poll_at <= now()
        RETURNING *`,
      [user.id, pluginId, SETUP_HOLD_SECONDS],
    );
    if (claimed[0]) await this.advance(target, claimed[0]);
    const language = currentLanguage();
    const flow = await this.current(user.id, pluginId, language);
    if (flow) return { flow };
    const connection = await this.connection(user.id, pluginId);
    return { flow: connection?.status === 'connected' && connection.app_id ? this.connectedView(language) : null };
  }

  /** 每天一次：删掉放了 7 天没连完的，给快到期的授权续期 */
  @Cron('0 3 * * *', { timeZone: 'Asia/Shanghai' })
  async nightly(): Promise<void> {
    try {
      await this.dataSource.query(`DELETE FROM plugin_app_flows WHERE created_at < now() - interval '7 days'`);
      const due: { user_id: string; plugin_id: string }[] = await this.dataSource.query(
        `SELECT c.user_id::text, c.plugin_id FROM plugin_connections c
           JOIN plugin_installations i ON i.user_id = c.user_id AND i.plugin_id = c.plugin_id
           JOIN users u ON u.id = c.user_id AND u.status <> 2
          WHERE c.status = 'connected' AND c.refresh_token_enc IS NOT NULL
            AND c.refresh_expires_at < now() + make_interval(secs => $1)`,
        [RENEW_WITHIN_MS / 1000],
      );
      for (const row of due) {
        const provider = this.directory.official(row.plugin_id);
        if (!provider) continue;
        try {
          await this.connections.renew(row.user_id, provider, RENEW_WITHIN_MS);
        } catch (err) {
          this.logger.warn(`插件 ${row.plugin_id} 夜里续期没成：${errorKind(err)}`);
        }
      }
    } catch (err) {
      this.logger.error(`夜里续期任务失败：${errorKind(err)}`);
    }
  }

  // ── 状态机 ──────────────────────────────────────────────

  /** 要一个新链接：有能用的应用就直接授权，没有就先建 */
  private async open(target: Target, flow: Flow | null, connection: Connection | null, notice: Flow['notice'] = null): Promise<void> {
    const { steps } = target;
    // 账号被拦、权限不够的，首次连接要从建应用重来；重新授权始终用原来的应用
    const drop = flow?.total_steps !== 1 && (flow?.reason === 'blocked' || flow?.reason === 'scope');
    const app = notice === 'appGone' || drop ? null : this.appOf(flow) ?? this.appOf(connection);
    const reset = { reason: null, notice, relinks: 0, access_token_enc: null, refresh_token_enc: null, access_expires_at: null };
    try {
      if (app) {
        const link = await steps.deviceAuth(app);
        await this.write(target, { ...reset, ...this.linkColumns(link), phase: 'authorize', app_id: app.appId, app_secret_enc: this.crypto!.encrypt(app.appSecret) });
      } else {
        const link = await steps.beginApp();
        // 丢掉不用的旧密钥；编号留着，卸载时还要提醒用户
        await this.write(target, { ...reset, ...this.linkColumns(link), phase: 'register', total_steps: 2, app_secret_enc: null });
      }
    } catch (err) {
      if (app && err instanceof OwnAppError && err.kind === 'gone') {
        await this.forgetApp(target);
        return this.open(target, null, null, 'appGone');
      }
      await this.fail(target, err);
    }
  }

  private async advance(target: Target, flow: Flow): Promise<void> {
    const { steps } = target;
    if (flow.phase === 'setup') return this.finish(target);
    try {
      if (!flow.link_expires_at || flow.link_expires_at.getTime() <= Date.now()) throw new OwnAppError('expired');
      const deviceCode = this.crypto!.decrypt(flow.device_code_enc!);
      if (flow.phase === 'register') {
        const app = await steps.pollApp(deviceCode);
        const columns = { app_id: app.appId, app_secret_enc: this.crypto!.encrypt(app.appSecret) };
        await this.write(target, { ...columns, device_code_enc: null, link: null });
        // 同一次里把第 2 步的链接要好
        return this.open(target, { ...flow, ...columns, reason: null }, null);
      }
      const tokens = await steps.pollAuth(this.appOf(flow)!, deviceCode);
      if (!steps.enough(tokens)) throw new OwnAppError('scope');
      await this.write(target, { ...this.tokenColumns(tokens), phase: 'setup', device_code_enc: null, link: null });
      await this.finish(target);
    } catch (err) {
      const kind = err instanceof OwnAppError ? err.kind : null;
      // 没消息：接着等
      if (kind === 'pending' || kind === 'unreachable') return;
      if (kind === 'slow_down') return this.write(target, { interval_seconds: flow.interval_seconds + 5 });
      if (kind === 'expired' && flow.phase === 'authorize' && flow.relinks < MAX_RELINKS) {
        await this.open(target, flow, null, 'relinked');
        await this.write(target, { relinks: flow.relinks + 1 });
        return;
      }
      if (kind === 'gone') {
        await this.forgetApp(target);
        return this.open(target, null, null, 'appGone');
      }
      await this.fail(target, err);
    }
  }

  /** 建好笔记表，写进连接表 */
  private async finish(target: Target): Promise<void> {
    const { user, pluginId, steps } = target;
    const flow = await this.flow(user.id, pluginId);
    if (!flow?.access_token_enc) return;
    const ctx: PluginUserContext = {
      userId: user.id, timezone: user.timezone || 'Asia/Shanghai', language: currentLanguage(), now: new Date(), isTestAccount: user.isTest === true,
    };
    const draft: SetupDraft = { baseToken: flow.base_token, baseUrl: flow.base_url, requestedAt: flow.base_requested_at };
    try {
      await steps.setup(ctx, this.crypto!.decrypt(flow.access_token_enc), draft, (d) =>
        this.write(target, { base_token: d.baseToken, base_url: d.baseUrl, base_requested_at: d.requestedAt }));
    } catch (err) {
      const { code, name } = err as { code?: number; name?: string };
      this.logger.warn(`插件 ${pluginId} 建表没成：${errorKind(err)}`);
      // 令牌不认了：重试要重新授权
      if (name === 'FeishuAuthError') await this.write(target, { access_token_enc: null, refresh_token_enc: null, access_expires_at: null });
      return this.fail(target, new OwnAppError(code === 21001 ? 'blocked' : 'setup'));
    }

    const saved = await this.dataSource.transaction(async (manager) => {
      // 建表的时候用户断开了或卸载了：什么都不写
      const rows: unknown[] = await manager.query('SELECT 1 FROM plugin_app_flows WHERE user_id = $1 AND plugin_id = $2 FOR UPDATE', [user.id, pluginId]);
      if (!rows.length) return false;
      await manager.query(
        `INSERT INTO plugin_connections
           (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, scopes, consented_at, app_id, app_secret_enc)
         SELECT user_id, plugin_id, 'connected', access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, scopes, consented_at, app_id, app_secret_enc
           FROM plugin_app_flows WHERE user_id = $1 AND plugin_id = $2
         ON CONFLICT (user_id, plugin_id) DO UPDATE SET
           status = 'connected', access_token_enc = EXCLUDED.access_token_enc, refresh_token_enc = EXCLUDED.refresh_token_enc,
           access_expires_at = EXCLUDED.access_expires_at, refresh_expires_at = EXCLUDED.refresh_expires_at, scopes = EXCLUDED.scopes,
           consented_at = EXCLUDED.consented_at, app_id = EXCLUDED.app_id, app_secret_enc = EXCLUDED.app_secret_enc, updated_at = now()`,
        [user.id, pluginId],
      );
      await manager.query('DELETE FROM plugin_app_flows WHERE user_id = $1 AND plugin_id = $2', [user.id, pluginId]);
      return true;
    });
    if (saved) this.record(user.id, 'ok');
  }

  private async fail(target: Target, err: unknown): Promise<void> {
    const kind: OwnAppErrorKind = err instanceof OwnAppError ? err.kind : 'unreachable';
    if (!(err instanceof OwnAppError)) this.logger.warn(`插件 ${target.pluginId} 连接出错：${errorKind(err)}`);
    const reason = REASONS.find((r) => r === kind) ?? 'unreachable';
    await this.write(target, { phase: 'failed', reason, notice: null, device_code_enc: null, link: null, link_expires_at: null });
    // 统计只用原有的几个取值；链接过期和原来一样不记
    if (reason !== 'expired') this.record(target.user.id, reason === 'denied' ? 'denied' : reason === 'setup' ? 'setupFailed' : 'unavailable');
  }

  private record(userId: string, result: 'ok' | 'denied' | 'unavailable' | 'setupFailed'): void {
    void this.analytics.record(userId, 'account_connection', { provider: 'feishu', result });
  }

  // ── 读写 ──────────────────────────────────────────────

  private async target(user: User, pluginId: string): Promise<Target> {
    const provider = await this.directory.getAvailable(pluginId, audienceOf(user), user.isTest === true);
    const connector = provider.account?.connector;
    if (!connector || isKeyConnector(connector) || !connector.ownApp || !this.crypto) throw new PluginNotFoundError();
    if (!await this.installations.isInstalled(user.id, pluginId)) throw new PluginNotInstalledError();
    return { user, pluginId, steps: connector.ownApp };
  }

  private async flow(userId: string, pluginId: string): Promise<Flow | null> {
    const rows: Flow[] = await this.dataSource.query('SELECT * FROM plugin_app_flows WHERE user_id = $1 AND plugin_id = $2', [userId, pluginId]);
    return rows[0] ?? null;
  }

  private async current(userId: string, pluginId: string, language: Language): Promise<AppFlowView | null> {
    const flow = await this.flow(userId, pluginId);
    return flow ? this.view(flow, language) : null;
  }

  private async connection(userId: string, pluginId: string): Promise<Connection | null> {
    const rows: Connection[] = await this.dataSource.query(
      'SELECT status, app_id, app_secret_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2', [userId, pluginId],
    );
    return rows[0] ?? null;
  }

  /** 列名全部来自本文件。行已经被删掉（断开、卸载）就什么都不写 */
  private async write({ user, pluginId }: Target, columns: Record<string, unknown>): Promise<void> {
    const names = Object.keys(columns);
    await this.dataSource.query(
      `UPDATE plugin_app_flows SET ${names.map((n, i) => `${n} = $${i + 3}`).join(', ')} WHERE user_id = $1 AND plugin_id = $2`,
      [user.id, pluginId, ...names.map((n) => columns[n])],
    );
  }

  /** 应用在对方那里没了：丢掉密钥，留着编号（卸载时还要提醒用户） */
  private async forgetApp(target: Target): Promise<void> {
    await this.dataSource.query(
      'UPDATE plugin_connections SET app_secret_enc = NULL WHERE user_id = $1 AND plugin_id = $2', [target.user.id, target.pluginId],
    );
    await this.write(target, { app_secret_enc: null, total_steps: 2 });
  }

  private appOf(row: { app_id: string | null; app_secret_enc: string | null } | null): OwnApp | null {
    return row?.app_id && row.app_secret_enc ? { appId: row.app_id, appSecret: this.crypto!.decrypt(row.app_secret_enc) } : null;
  }

  private linkColumns(link: DeviceLink) {
    return {
      device_code_enc: this.crypto!.encrypt(link.deviceCode),
      link: link.link,
      link_expires_at: new Date(Date.now() + link.expiresIn * 1000),
      interval_seconds: link.interval,
      next_poll_at: new Date(Date.now() + link.interval * 1000),
    };
  }

  private tokenColumns(tokens: TokenSet) {
    return {
      access_token_enc: this.crypto!.encrypt(tokens.accessToken),
      refresh_token_enc: this.crypto!.encrypt(tokens.refreshToken),
      access_expires_at: tokens.accessExpiresAt,
      refresh_expires_at: tokens.refreshExpiresAt,
      scopes: tokens.scopes,
    };
  }

  // ── 给两端看的 ──────────────────────────────────────────

  private view(flow: Flow, language: Language): AppFlowView {
    const failed = flow.phase === 'failed';
    const reauth = flow.total_steps === 1;
    const step = reauth || flow.phase === 'register' ? 1 : 2;
    const key = reauth ? 'reauth' : step === 1 ? 'step1' : 'step2';
    const link = !failed && flow.link && flow.link_expires_at && flow.link_expires_at.getTime() > Date.now() ? flow.link : null;
    return {
      state: failed ? 'failed' : 'waiting',
      step,
      totalSteps: flow.total_steps,
      title: text(failed ? `failed.${flow.reason}.title` : `${key}.title`, language),
      text: text(failed ? `failed.${flow.reason}.text` : `${key}.text`, language),
      notice: !failed && flow.notice ? text(`notice.${flow.notice}`, language) : null,
      link,
      ...this.labels(language),
      expiresText: link ? text('expiresIn', language, { n: Math.max(1, Math.ceil((flow.link_expires_at!.getTime() - Date.now()) / 60_000)) }) : null,
      retryLabel: failed ? text(flow.reason === 'approval' ? 'approved' : 'retry', language) : null,
      reason: failed ? flow.reason : null,
      pollAfterMs: failed ? null : flow.interval_seconds * 1000,
    };
  }

  private connectedView(language: Language): AppFlowView {
    return {
      state: 'connected', step: 1, totalSteps: 1, title: '', text: '', notice: null, link: null,
      ...this.labels(language), expiresText: null, retryLabel: null, reason: null, pollAfterMs: null,
    };
  }

  private labels(language: Language) {
    return { openLabel: text('open', language), checkLabel: text('check', language), scanHint: text('scan', language) };
  }
}
