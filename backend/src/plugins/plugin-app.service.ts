// 两步连接：在用户自己的飞书里建应用，再授权。进行到哪一步存在 plugin_app_flows，两端照 view() 给的内容画。
// 接口约定见 openspec 的 plugin/account-link 和 add-feishu-own-app 的 design.md
import { randomUUID } from 'node:crypto';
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
// 夜里续期一批几个、两批之间歇多久
const RENEW_BATCH = 20;
const RENEW_PAUSE_MS = 1000;
// 一晚最多跑这么久，做不完的第二天继续（提前 4 天开始续，余量够）
const RENEW_BUDGET_MS = 15 * 60_000;
// 认领一次最多占这么久：建表要连着发好几个请求。干完马上放开，进程中途没了过这么久别人接手
const HOLD_SECONDS = 60;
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
  /** 每开始一次换一个：迟到的回答对不上就什么都不写 */
  run_id: string;
  phase: 'register' | 'authorize' | 'setup' | 'failed';
  reason: AppFlowView['reason']; notice: 'relinked' | 'appGone' | null; total_steps: number;
  app_id: string | null; app_secret_enc: string | null; device_code_enc: string | null;
  link: string | null; link_expires_at: Date | null; interval_seconds: number; relinks: number;
  access_token_enc: string | null; refresh_token_enc: string | null; access_expires_at: Date | null;
  base_token: string | null; base_url: string | null; base_requested_at: Date | null;
};

type Connection = { status: string; app_id: string | null; app_secret_enc: string | null };

/** 还在用全局应用的老连接；它失效以后的重新连接走两步 */
const isLegacy = (c: Connection) => c.app_id === null && c.status === 'connected';

/** 一次请求里要用的东西 */
type Target = { user: User; pluginId: string; steps: OwnAppSteps };
/** 认领到的那一次 */
type Run = Target & { runId: string };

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
    if (connection && isLegacy(connection)) return null;
    const flow = await this.flow(userId, pluginId);
    const language = currentLanguage();
    const reauth = connection?.status === 'needs_reauth' && !!connection.app_secret_enc;
    return {
      notes: (reauth ? ['note.scope'] : ['note.app', 'note.remove', 'note.scope', 'note.blocked']).map((k) => text(k, language)),
      buttonLabel: text(reauth ? 'reauthButton' : 'connectButton', language),
      disconnectNote: text('disconnectNote', language),
      // 还在第 1 步时不知道用户在飞书里点没点确认，话要留余地
      uninstallNote: flow?.app_id || connection?.app_id ? text('uninstallNote', language) : flow ? text('uninstallNoteMaybe', language) : null,
      flow: flow ? this.view(flow, language) : null,
    };
  }

  /** 开始，或者接着上次的 */
  async start(user: User, pluginId: string): Promise<{ flow: AppFlowView }> {
    const target = await this.target(user, pluginId);
    const language = currentLanguage();
    const connection = await this.connection(user.id, pluginId);
    if (connection && isLegacy(connection)) throw new PluginNotFoundError();
    if (connection?.status === 'connected') return { flow: this.connectedView(language) };

    // 新插进来的这一行直接算认领到了：两个标签页同时点，只有一个去要链接
    const inserted: { run_id: string }[] = await this.dataSource.query(
      `INSERT INTO plugin_app_flows (user_id, plugin_id, phase, total_steps, consented_at, next_poll_at)
       VALUES ($1, $2, 'register', $3, now(), now() + make_interval(secs => $4)) ON CONFLICT DO NOTHING RETURNING run_id`,
      [user.id, pluginId, connection?.app_secret_enc ? 1 : 2, HOLD_SECONDS],
    );
    if (inserted[0]) {
      await this.begin({ ...target, runId: inserted[0].run_id }, null, connection);
    } else {
      const flow = await this.flow(user.id, pluginId);
      const live = flow && flow.phase !== 'failed' && flow.link_expires_at && flow.link_expires_at.getTime() > Date.now();
      // 有人正在办（要链接、建表）就认领不到，把现在的状态交回去
      if (flow && !live && flow.phase !== 'setup') {
        const runId = randomUUID();
        const [claimed]: [Flow[], number] = await this.dataSource.query(
          `UPDATE plugin_app_flows SET run_id = $3, next_poll_at = now() + make_interval(secs => $4)
            WHERE user_id = $1 AND plugin_id = $2 AND run_id = $5 AND (phase = 'failed' OR next_poll_at <= now())
            RETURNING *`,
          [user.id, pluginId, runId, HOLD_SECONDS, flow.run_id],
        );
        if (claimed[0]) await this.begin({ ...target, runId }, claimed[0], connection);
      }
    }
    return { flow: await this.current(user.id, pluginId, language) ?? this.connectedView(language) };
  }

  private async begin(run: Run, flow: Flow | null, connection: Connection | null): Promise<void> {
    // 授权成功、只差建表的：令牌还能用就不再让用户点
    if (flow?.refresh_token_enc && flow.access_expires_at && flow.access_expires_at.getTime() > Date.now() + 60_000) {
      if (await this.write(run, { phase: 'setup', reason: null })) await this.finish(run);
    } else {
      await this.open(run, flow, connection);
    }
    await this.release(run);
  }

  /** 轮询：到了飞书给的间隔才真的去问；同时来几个请求只有一个去问 */
  async check(user: User, pluginId: string): Promise<{ flow: AppFlowView | null }> {
    const target = await this.target(user, pluginId);
    const [claimed]: [Flow[], number] = await this.dataSource.query(
      `UPDATE plugin_app_flows SET next_poll_at = now() + make_interval(secs => $3)
        WHERE user_id = $1 AND plugin_id = $2 AND phase <> 'failed' AND next_poll_at <= now()
        RETURNING *`,
      [user.id, pluginId, HOLD_SECONDS],
    );
    if (claimed[0]) {
      const run = { ...target, runId: claimed[0].run_id };
      await this.advance(run, claimed[0]);
      await this.release(run);
    }
    const language = currentLanguage();
    const flow = await this.current(user.id, pluginId, language);
    if (flow) return { flow };
    const connection = await this.connection(user.id, pluginId);
    return { flow: connection?.status === 'connected' && connection.app_id ? this.connectedView(language) : null };
  }

  /** 办完了放开认领：过一个轮询间隔可以再问 */
  private async release(run: Run): Promise<void> {
    await this.dataSource.query(
      `UPDATE plugin_app_flows SET next_poll_at = now() + make_interval(secs => interval_seconds)
        WHERE user_id = $1 AND plugin_id = $2 AND run_id = $3`,
      [run.user.id, run.pluginId, run.runId],
    );
  }

  /**
   * 每天一次：删掉放了 7 天没连完的，清掉过期的链接，给快到期的授权续期。
   * 发版重启不会补跑；多个实例同时跑时，行锁里会看出别人刚续过
   */
  @Cron('0 3 * * *', { timeZone: 'Asia/Shanghai' })
  async nightly(): Promise<void> {
    try {
      await this.dataSource.query(`DELETE FROM plugin_app_flows WHERE created_at < now() - interval '7 days'`);
      await this.dataSource.query(`UPDATE plugin_app_flows SET link = NULL, device_code_enc = NULL WHERE link_expires_at < now()`);
      const due: { user_id: string; plugin_id: string }[] = await this.dataSource.query(
        `SELECT c.user_id::text, c.plugin_id FROM plugin_connections c
           JOIN plugin_installations i ON i.user_id = c.user_id AND i.plugin_id = c.plugin_id
           JOIN users u ON u.id = c.user_id AND u.status <> 2
          WHERE c.status = 'connected' AND c.refresh_token_enc IS NOT NULL
            AND c.refresh_expires_at < now() + make_interval(secs => $1)
          ORDER BY c.refresh_expires_at`,
        [RENEW_WITHIN_MS / 1000],
      );
      let renewed = 0;
      const deadline = Date.now() + RENEW_BUDGET_MS;
      const failures: string[] = [];
      for (let i = 0; i < due.length && Date.now() < deadline; i += RENEW_BATCH) {
        if (i > 0) await new Promise((resolve) => setTimeout(resolve, RENEW_PAUSE_MS));
        for (const row of due.slice(i, i + RENEW_BATCH)) {
          const provider = this.directory.official(row.plugin_id);
          if (!provider) continue;
          try {
            if (await this.connections.renew(row.user_id, provider, RENEW_WITHIN_MS)) renewed += 1;
          } catch (err) {
            failures.push(errorKind(err));
          }
        }
      }
      if (due.length) {
        this.logger.log(`夜里续期：续了 ${renewed} 个，失败 ${failures.length} 个${failures.length ? `（${[...new Set(failures)].join('、')}）` : ''}`);
      }
    } catch (err) {
      this.logger.error(`夜里续期任务失败：${errorKind(err)}`);
    }
  }

  // ── 状态机 ──────────────────────────────────────────────

  /** 要一个新链接：有能用的应用就直接授权，没有就先建 */
  private async open(run: Run, flow: Flow | null, connection: Connection | null, notice: Flow['notice'] = null): Promise<void> {
    const { steps } = run;
    // 账号被拦、权限不够的，首次连接要从建应用重来；重新授权始终用原来的应用
    const drop = flow?.total_steps !== 1 && (flow?.reason === 'blocked' || flow?.reason === 'scope');
    const app = notice === 'appGone' || drop ? null : this.appOf(flow) ?? this.appOf(connection);
    const reset = { reason: null, notice, relinks: 0, access_token_enc: null, refresh_token_enc: null, access_expires_at: null };
    try {
      if (app) {
        const link = await steps.deviceAuth(app);
        await this.write(run, { ...reset, ...this.linkColumns(link), phase: 'authorize', app_id: app.appId, app_secret_enc: this.crypto!.encrypt(app.appSecret) });
      } else {
        const link = await steps.beginApp();
        // 丢掉不用的旧密钥；编号留着，卸载时还要提醒用户
        await this.write(run, { ...reset, ...this.linkColumns(link), phase: 'register', total_steps: 2, app_secret_enc: null });
      }
    } catch (err) {
      if (app && err instanceof OwnAppError && err.kind === 'gone') {
        await this.forgetApp(run);
        return this.open(run, null, null, 'appGone');
      }
      await this.fail(run, err);
    }
  }

  private async advance(run: Run, flow: Flow): Promise<void> {
    const { steps } = run;
    if (flow.phase === 'setup') return this.finish(run);
    try {
      if (!flow.link_expires_at || flow.link_expires_at.getTime() <= Date.now()) throw new OwnAppError('expired');
      const deviceCode = this.crypto!.decrypt(flow.device_code_enc!);
      if (flow.phase === 'register') {
        const app = await steps.pollApp(deviceCode);
        const columns = { app_id: app.appId, app_secret_enc: this.crypto!.encrypt(app.appSecret) };
        if (!await this.write(run, { ...columns, device_code_enc: null, link: null })) return;
        // 同一次里把第 2 步的链接要好
        return this.open(run, { ...flow, ...columns, reason: null }, null);
      }
      const app = this.appOf(flow)!;
      const tokens = await steps.pollAuth(app, deviceCode);
      // refresh_token 实测一定给；哪天不给，这里会说成“没拿到权限”
      if (!steps.enough(tokens)) throw new OwnAppError('scope');
      // 进建表的同时继续占着，别的查询插不进来
      const kept = await this.write(run, {
        ...this.tokenColumns(tokens), phase: 'setup', device_code_enc: null, link: null,
        next_poll_at: new Date(Date.now() + HOLD_SECONDS * 1000),
      });
      // 授权回来时用户已经断开或卸载：把刚拿到的撤销掉
      if (!kept) return this.revoke(run, app, tokens.refreshToken);
      await this.finish(run);
    } catch (err) {
      const kind = err instanceof OwnAppError ? err.kind : null;
      // 没消息：接着等
      if (kind === 'pending' || kind === 'unreachable') return;
      if (kind === 'slow_down') {
        await this.write(run, { interval_seconds: flow.interval_seconds + 5 });
        return;
      }
      if (kind === 'expired' && flow.phase === 'authorize' && flow.relinks < MAX_RELINKS) {
        await this.open(run, flow, null, 'relinked');
        await this.write(run, { relinks: flow.relinks + 1 });
        return;
      }
      if (kind === 'gone') {
        await this.forgetApp(run);
        return this.open(run, null, null, 'appGone');
      }
      await this.fail(run, err);
    }
  }

  /** 建好笔记表，写进连接表 */
  private async finish(run: Run): Promise<void> {
    const { user, pluginId, steps } = run;
    const flow = await this.flow(user.id, pluginId);
    if (!flow?.access_token_enc) return;
    const ctx: PluginUserContext = {
      userId: user.id, timezone: user.timezone || 'Asia/Shanghai', language: currentLanguage(), now: new Date(), isTestAccount: user.isTest === true,
    };
    const draft: SetupDraft = { baseToken: flow.base_token, baseUrl: flow.base_url, requestedAt: flow.base_requested_at };
    try {
      await steps.setup(ctx, this.crypto!.decrypt(flow.access_token_enc), draft, async (d) => {
        await this.write(run, { base_token: d.baseToken, base_url: d.baseUrl, base_requested_at: d.requestedAt });
      });
    } catch (err) {
      const { code, name } = err as { code?: number; name?: string };
      this.logger.warn(`插件 ${pluginId} 建表没成：${errorKind(err)}`);
      // 令牌不认了：重试要重新授权
      if (name === 'FeishuAuthError') await this.write(run, { access_token_enc: null, refresh_token_enc: null, access_expires_at: null });
      return this.fail(run, new OwnAppError(code === 21001 ? 'blocked' : 'setup'));
    }

    const saved = await this.dataSource.transaction(async (manager) => {
      // 建表的时候用户断开了或卸载了：什么都不写
      const rows: unknown[] = await manager.query(
        'SELECT 1 FROM plugin_app_flows WHERE user_id = $1 AND plugin_id = $2 AND run_id = $3 FOR UPDATE', [user.id, pluginId, run.runId]);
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
    if (saved) return this.record(user.id, 'ok');
    const app = this.appOf(flow);
    if (app && flow.refresh_token_enc) await this.revoke(run, app, this.crypto!.decrypt(flow.refresh_token_enc));
  }

  private async fail(run: Run, err: unknown): Promise<void> {
    const kind: OwnAppErrorKind = err instanceof OwnAppError ? err.kind : 'unreachable';
    if (!(err instanceof OwnAppError)) this.logger.warn(`插件 ${run.pluginId} 连接出错：${errorKind(err)}`);
    const reason = REASONS.find((r) => r === kind) ?? 'unreachable';
    await this.write(run, { phase: 'failed', reason, notice: null, device_code_enc: null, link: null, link_expires_at: null });
    // 统计只用原有的几个取值；链接过期和原来一样不记
    if (reason !== 'expired') this.record(run.user.id, reason === 'denied' ? 'denied' : reason === 'setup' ? 'setupFailed' : 'unavailable');
  }

  private record(userId: string, result: 'ok' | 'denied' | 'unavailable' | 'setupFailed'): void {
    void this.analytics.record(userId, 'account_connection', { provider: 'feishu', result });
  }

  private async revoke(run: Run, app: OwnApp, refreshToken: string): Promise<void> {
    try {
      await run.steps.revoke(app, refreshToken);
    } catch (err) {
      this.logger.warn(`插件 ${run.pluginId} 通知撤销没成：${errorKind(err)}`);
    }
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

  /** 列名全部来自本文件。只写进自己这一次：行被删掉或换成了新的一次就什么都不写，返回 false */
  private async write({ user, pluginId, runId }: Run, columns: Record<string, unknown>): Promise<boolean> {
    const names = Object.keys(columns);
    const [, count]: [unknown, number] = await this.dataSource.query(
      `UPDATE plugin_app_flows SET ${names.map((n, i) => `${n} = $${i + 4}`).join(', ')} WHERE user_id = $1 AND plugin_id = $2 AND run_id = $3`,
      [user.id, pluginId, runId, ...names.map((n) => columns[n])],
    );
    return count > 0;
  }

  /** 应用在对方那里没了：丢掉密钥，留着编号（卸载时还要提醒用户） */
  private async forgetApp(run: Run): Promise<void> {
    await this.dataSource.query(
      'UPDATE plugin_connections SET app_secret_enc = NULL WHERE user_id = $1 AND plugin_id = $2', [run.user.id, run.pluginId],
    );
    await this.write(run, { app_secret_enc: null, total_steps: 2 });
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
      retryLabel: failed ? text(flow.reason === 'approval' ? 'approved' : flow.reason === 'setup' || flow.reason === 'unreachable' ? 'again' : 'retry', language) : null,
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
