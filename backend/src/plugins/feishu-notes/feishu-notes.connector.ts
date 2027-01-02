import type { AccountConnector, AccessHandle, OwnApp, OwnAppSteps, SetupDraft, TokenSet, PluginUserContext } from '../plugin.types';
import { AppGoneError, OwnAppError, ReauthRequiredError } from '../plugin-errors';
import type { FeishuClient } from './feishu.client';
import type { FeishuAppClient } from './feishu-app.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import { FeishuAuthError, FeishuError, FeishuTableMissingError, FeishuUnavailableError } from './feishu.errors';

// 建多维表格的请求结果不明时，这么久内不再建，免得用户飞书里出现两张
const REBUILD_WAIT_MS = 5 * 60_000;

export class FeishuNotesConnector implements AccountConnector {
  readonly ownApp?: OwnAppSteps;

  constructor(
    private readonly client: FeishuClient,
    private readonly targets: FeishuNotesTargets,
    private readonly apps?: FeishuAppClient,
  ) {
    if (!apps) return;
    this.ownApp = {
      beginApp: () => apps.beginApp(),
      pollApp: (deviceCode) => apps.pollApp(deviceCode),
      deviceAuth: (app) => apps.deviceAuth(app),
      pollAuth: (app, deviceCode) => apps.pollAuth(app, deviceCode),
      enough: (tokens) => !!tokens.refreshToken && (tokens.scopes === null || tokens.scopes.split(' ').includes('bitable:app')),
      revoke: (app, token) => apps.revoke(app, token),
      setup: (ctx, accessToken, draft, save) => this.setup(ctx, accessToken, draft, save),
    };
  }

  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    return this.client.authorizeUrl(p);
  }

  exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    return this.client.exchangeCode(p);
  }

  async refresh(refreshToken: string, app?: OwnApp): Promise<TokenSet> {
    if (!app) return this.client.refresh(refreshToken);
    try {
      return await this.apps!.refresh(app, refreshToken);
    } catch (err) {
      if (!(err instanceof OwnAppError)) throw err;
      if (err.kind === 'gone') throw new AppGoneError();
      if (err.kind === 'invalid' || err.kind === 'denied') throw new ReauthRequiredError();
      // 连不上、超时、5xx、说不清的：不清令牌，下次再试
      throw new FeishuUnavailableError(err.code);
    }
  }

  async onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> {
    const existing = await this.targets.get(ctx.userId);
    if (existing) return;
    const { appToken, tableId, url } = await this.client.createNotesBase(await access.token());
    await this.targets.save(ctx.userId, { appToken, tableId, tableUrl: url });
  }

  /** 两步连接拿到令牌后准备笔记表：原来的还能用就接着用；建到一半的接着建 */
  private async setup(ctx: PluginUserContext, token: string, draft: SetupDraft, save: (d: SetupDraft) => Promise<void>): Promise<void> {
    const existing = await this.targets.get(ctx.userId);
    if (existing && !draft.baseToken) {
      try {
        const list = await this.client.listTables(token, existing.appToken);
        // 存着的那张还在就用它（改过名也认得）；不在了按名字找，再没有就补一张
        if (list.some((t) => t.table_id === existing.tableId)) return;
        const found = list.find((t) => t.name === '笔记')?.table_id
          ?? await this.client.addNotesTable(token, { appToken: existing.appToken, defaultTableId: null });
        await this.targets.save(ctx.userId, { ...existing, tableId: found });
        return;
      } catch (err) {
        // 换了飞书账号或者表删掉了：新建。别的错照抛，免得多建一张
        if (!(err instanceof FeishuTableMissingError) && !this.forbidden(err)) throw err;
      }
    }
    let { baseToken, baseUrl } = draft;
    let defaultTableId: string | null = null;
    let tableId: string | null = null;
    if (baseToken) {
      tableId = (await this.client.listTables(token, baseToken)).find((t) => t.name === '笔记')?.table_id ?? null;
    } else {
      if (draft.requestedAt && Date.now() - draft.requestedAt.getTime() < REBUILD_WAIT_MS) throw new OwnAppError('setup');
      await save({ baseToken: null, baseUrl: null, requestedAt: new Date() });
      try {
        ({ appToken: baseToken, url: baseUrl, defaultTableId } = await this.client.createBase(token));
      } catch (err) {
        // 飞书明确说没建成的，可以马上再试；超时和 5xx 说不准
        if (err instanceof FeishuError && err.code !== undefined) await save({ baseToken: null, baseUrl: null, requestedAt: null });
        throw err;
      }
      await save({ baseToken, baseUrl, requestedAt: null });
    }
    tableId ??= await this.client.addNotesTable(token, { appToken: baseToken, defaultTableId });
    await this.targets.save(ctx.userId, { appToken: baseToken, tableId, tableUrl: baseUrl! });
  }

  private forbidden(err: unknown): boolean {
    return err instanceof FeishuError && !(err instanceof FeishuAuthError) && (err.status === 403 || err.code === 91403 || err.code === 1254302);
  }
}
