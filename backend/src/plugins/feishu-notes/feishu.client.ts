import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TokenSet } from '../plugin.types';
import { ReauthRequiredError } from '../plugin-errors';
import type { FeishuConfig } from './feishu.config';
import { FeishuAuthError, FeishuUnavailableError, classifyFeishuError } from './feishu.errors';

export interface FeishuNote {
  recordId: string;
  title: string;
  content: string;
  tags: string[];
  recordedAt: Date | null;
  source: string | null;
}

export class FeishuClient {
  private readonly logger = new Logger(FeishuClient.name);

  constructor(
    private readonly cfg: FeishuConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 10_000,
  ) {}

  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    const url = new URL(`${this.cfg.baseUrl}/open-apis/authen/v1/authorize`);
    url.searchParams.set('client_id', this.cfg.appId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', p.redirectUri);
    url.searchParams.set('code_challenge', p.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', p.state);
    url.searchParams.set('scope', this.cfg.scopes);
    return url.toString();
  }

  async exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    return this.fetchToken({
      grant_type: 'authorization_code',
      client_id: this.cfg.appId,
      client_secret: this.cfg.appSecret,
      code: p.code,
      redirect_uri: p.redirectUri,
      code_verifier: p.codeVerifier,
    });
  }

  async refresh(refreshToken: string): Promise<TokenSet> {
    try {
      return await this.fetchToken({
        grant_type: 'refresh_token',
        client_id: this.cfg.appId,
        client_secret: this.cfg.appSecret,
        refresh_token: refreshToken,
      });
    } catch (err) {
      if (err instanceof FeishuAuthError) throw new ReauthRequiredError();
      throw err;
    }
  }

  async createNotesBase(accessToken: string): Promise<{ appToken: string; tableId: string; url: string }> {
    const base = await this.createBase(accessToken);
    return { appToken: base.appToken, url: base.url, tableId: await this.addNotesTable(accessToken, base) };
  }

  /** 第一段：建多维表格 */
  async createBase(accessToken: string): Promise<{ appToken: string; url: string; defaultTableId: string | null }> {
    const appData = await this.callBusiness('POST', '/open-apis/bitable/v1/apps', accessToken, { name: '我的秘书笔记' });
    const app = appData.app as Record<string, unknown>;
    return { appToken: app.app_token as string, url: app.url as string, defaultTableId: app.default_table_id as string };
  }

  /** 多维表格里叫「笔记」的数据表；没有返回 null，整张表格不在了抛错 */
  async findNotesTable(accessToken: string, appToken: string): Promise<string | null> {
    const data = await this.callBusiness('GET', `/open-apis/bitable/v1/apps/${appToken}/tables?page_size=100`, accessToken, null);
    const items = (data.items ?? []) as Array<{ table_id: string; name: string }>;
    return items.find((t) => t.name === '笔记')?.table_id ?? null;
  }

  /** 第二段：建数据表（五列，顺序和类型来自 contract.md），再删默认表 */
  async addNotesTable(accessToken: string, base: { appToken: string; defaultTableId: string | null }): Promise<string> {
    const tableData = await this.callBusiness('POST', `/open-apis/bitable/v1/apps/${base.appToken}/tables`, accessToken, {
      table: {
        name: '笔记',
        default_view_name: '全部笔记',
        fields: [
          { field_name: '标题', type: 1 },
          { field_name: '内容', type: 1 },
          { field_name: '标签', type: 4 },
          { field_name: '记录时间', type: 5 },
          { field_name: '来源', type: 3 },
        ],
      },
    });
    // 删默认表失败忽略；不能删最后一张表，所以先建新表再删
    if (base.defaultTableId) {
      try {
        await this.callBusiness('DELETE', `/open-apis/bitable/v1/apps/${base.appToken}/tables/${base.defaultTableId}`, accessToken, null);
      } catch (err) {
        this.logger.warn(`删除默认表失败（已忽略）：code=${(err as { code?: number }).code ?? '-'}`);
      }
    }
    return tableData.table_id as string;
  }

  async addNote(
    accessToken: string,
    target: { appToken: string; tableId: string },
    note: { title: string; content: string; tags: string[]; recordedAt: Date; source: '聊天' | '插件页' },
  ): Promise<{ recordId: string }> {
    const clientToken = randomUUID();
    const path = `/open-apis/bitable/v1/apps/${target.appToken}/tables/${target.tableId}/records?client_token=${clientToken}`;
    const data = await this.callBusiness('POST', path, accessToken, {
      fields: {
        '标题': note.title,
        '内容': note.content,
        '标签': note.tags,
        '记录时间': note.recordedAt.getTime(),
        '来源': note.source,
      },
    });
    return { recordId: (data.record as Record<string, unknown>).record_id as string };
  }

  async searchNotes(
    accessToken: string,
    target: { appToken: string; tableId: string },
    keyword: string,
    limit: number,
  ): Promise<FeishuNote[]> {
    const path = `/open-apis/bitable/v1/apps/${target.appToken}/tables/${target.tableId}/records/search?page_size=${limit}`;
    const data = await this.callBusiness('POST', path, accessToken, {
      sort: [{ field_name: '记录时间', desc: true }],
      filter: {
        conjunction: 'or',
        conditions: [
          { field_name: '标题', operator: 'contains', value: [keyword] },
          { field_name: '内容', operator: 'contains', value: [keyword] },
        ],
      },
    });
    return this.parseNotes((data.items ?? []) as unknown[]);
  }

  async recentNotes(
    accessToken: string,
    target: { appToken: string; tableId: string },
    limit: number,
  ): Promise<FeishuNote[]> {
    const path = `/open-apis/bitable/v1/apps/${target.appToken}/tables/${target.tableId}/records/search?page_size=${limit}`;
    const data = await this.callBusiness('POST', path, accessToken, {
      sort: [{ field_name: '记录时间', desc: true }],
    });
    return this.parseNotes((data.items ?? []) as unknown[]);
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchToken(body: Record<string, unknown>): Promise<TokenSet> {
    const url = `${this.cfg.baseUrl}/open-apis/authen/v2/oauth/token`;
    let res: Response;
    try {
      res = await this.fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(body),
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw new FeishuUnavailableError();
      throw new FeishuUnavailableError();
    }
    // 网关的错误页不是 JSON
    const json = await res.json().catch(() => null) as Record<string, unknown> | null;
    if (!json) throw new FeishuUnavailableError(undefined, res.status);
    const hasError = json.error || (typeof json.code === 'number' && json.code !== 0);
    if (hasError) {
      const feishuErr = classifyFeishuError({ status: res.status, body: json });
      this.logger.warn(
        `飞书 token 请求失败: status=${res.status} code=${json.code ?? '-'}`,
      );
      throw feishuErr;
    }
    // 5xx 和没给令牌的都不算成功
    if (!res.ok || typeof json.access_token !== 'string') throw new FeishuUnavailableError(undefined, res.status);
    return this.parseTokenSet(json);
  }

  private async callBusiness(
    method: string,
    path: string,
    accessToken: string,
    body: unknown,
  ): Promise<Record<string, unknown>> {
    const url = path.startsWith('http') ? path : `${this.cfg.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
    };
    if (body !== null) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
    }

    let res: Response;
    try {
      res = await this.fetchWithTimeout(url, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw new FeishuUnavailableError();
      throw new FeishuUnavailableError();
    }

    const json = await res.json() as Record<string, unknown>;
    if (typeof json.code === 'number' && json.code !== 0) {
      const feishuErr = classifyFeishuError({ status: res.status, body: json });
      this.logger.warn(`飞书业务请求失败: status=${res.status} code=${json.code}`);
      throw feishuErr;
    }
    if (!res.ok) {
      const feishuErr = classifyFeishuError({ status: res.status, body: json });
      this.logger.warn(`飞书业务请求失败: status=${res.status} code=${json.code ?? '-'}`);
      throw feishuErr;
    }

    return (json.data ?? json) as Record<string, unknown>;
  }

  private parseTokenSet(json: Record<string, unknown>): TokenSet {
    const now = Date.now();
    const expiresIn = (json.expires_in as number) ?? 7200;
    const refreshExpiresIn = json.refresh_token_expires_in as number | undefined;
    return {
      accessToken: json.access_token as string,
      refreshToken: (json.refresh_token as string) ?? '',
      accessExpiresAt: new Date(now + expiresIn * 1000),
      refreshExpiresAt: refreshExpiresIn != null ? new Date(now + refreshExpiresIn * 1000) : null,
      scopes: (json.scope as string) ?? null,
    };
  }

  /**
   * 把文本字段（标题/内容）从 string 或片段数组解析成 string。
   * - string：原样返回
   * - 数组：把每段的 `text` 属性拼接
   * - 其他：返回空串
   */
  private static parseTextField(val: unknown): string {
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) {
      return val
        .map((seg: unknown) => {
          if (typeof seg === 'string') return seg;
          if (typeof seg === 'object' && seg !== null && 'text' in seg) {
            return String((seg as { text: unknown }).text);
          }
          return '';
        })
        .join('');
    }
    return '';
  }

  /**
   * 把单选字段（来源）从 string、{ text } 对象或片段数组解析成 string | null。
   */
  private static parseSingleSelectField(val: unknown): string | null {
    if (typeof val === 'string') return val;
    if (typeof val === 'object' && val !== null && 'text' in val) {
      return String((val as { text: unknown }).text);
    }
    if (Array.isArray(val) && val.length > 0) {
      const first = val[0];
      if (typeof first === 'string') return first;
      if (typeof first === 'object' && first !== null && 'text' in first) {
        return String((first as { text: unknown }).text);
      }
    }
    return null;
  }

  private parseNotes(items: unknown[]): FeishuNote[] {
    return items.map((item) => {
      const r = item as { record_id?: string; fields?: Record<string, unknown> };
      const fields = r.fields ?? {};
      return {
        recordId: r.record_id ?? '',
        title:  FeishuClient.parseTextField(fields['标题']),
        content: FeishuClient.parseTextField(fields['内容']),
        // 标签：保持 string[]，非 string 元素丢弃
        tags: Array.isArray(fields['标签'])
          ? (fields['标签'] as unknown[]).filter((t) => typeof t === 'string') as string[]
          : [],
        recordedAt: typeof fields['记录时间'] === 'number' ? new Date(fields['记录时间'] as number) : null,
        source: FeishuClient.parseSingleSelectField(fields['来源']),
      };
    });
  }
}
