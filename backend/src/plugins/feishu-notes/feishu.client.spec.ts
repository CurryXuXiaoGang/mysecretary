import { describe, it, expect, vi, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { FeishuClient } from './feishu.client';
import type { FeishuConfig } from './feishu.config';
import { readFeishuConfig } from './feishu.config';
import {
  classifyFeishuError,
  FeishuAuthError,
  FeishuRateLimitError,
  FeishuTableMissingError,
  FeishuUnavailableError,
} from './feishu.errors';
import { ReauthRequiredError } from '../plugin-errors';

afterEach(() => { vi.restoreAllMocks(); });

// ─── helpers ────────────────────────────────────────────────────────────────

const CFG: FeishuConfig = {
  appId: 'test_app_id',
  appSecret: 'SECRET_VALUE',
  baseUrl: 'https://open.feishu.cn',
  scopes: 'offline_access bitable:app',
  allowedUserIds: [],
};

function makeResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeClient(fake: ReturnType<typeof vi.fn>, timeoutMs = 5000): FeishuClient {
  return new FeishuClient(CFG, fake as unknown as typeof fetch, timeoutMs);
}

// ─── classifyFeishuError ─────────────────────────────────────────────────────

describe('classifyFeishuError', () => {
  it('HTTP 401 → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 401, body: {} });
    expect(err).toBeInstanceOf(FeishuAuthError);
    expect(err.status).toBe(401);
  });

  it('code 99991663 (tenant token invalid) → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 99991663, msg: 'tenant access token invalid' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
    expect(err.code).toBe(99991663);
  });

  it('code 99991671 (access token invalid) → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 99991671, msg: 'access token invalid' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('code 20037 (refresh token 续期失败) → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 20037, msg: 'refresh token error' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('msg 含 "token" 且含 "expired" → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 500, msg: 'token has expired' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('msg 含 "token" 且含 "invalid" → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 500, msg: 'access token is invalid' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('OAuth2 error=expired_token → FeishuAuthError', () => {
    const err = classifyFeishuError({ status: 400, body: { error: 'expired_token', error_description: 'Refresh token expired' } });
    expect(err).toBeInstanceOf(FeishuAuthError);
  });

  it('HTTP 429 → FeishuRateLimitError', () => {
    const err = classifyFeishuError({ status: 429, body: {} });
    expect(err).toBeInstanceOf(FeishuRateLimitError);
    expect(err.status).toBe(429);
  });

  it('code 99991400 → FeishuRateLimitError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 99991400, msg: 'too many requests' } });
    expect(err).toBeInstanceOf(FeishuRateLimitError);
  });

  it('msg 含 "rate limit" → FeishuRateLimitError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 999, msg: 'API rate limit exceeded' } });
    expect(err).toBeInstanceOf(FeishuRateLimitError);
  });

  it('msg 含 "frequency" → FeishuRateLimitError', () => {
    const err = classifyFeishuError({ status: 200, body: { code: 999, msg: 'request frequency too high' } });
    expect(err).toBeInstanceOf(FeishuRateLimitError);
  });

  it('code 1254003 → FeishuTableMissingError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 1254003, msg: 'table not exist' } });
    expect(err).toBeInstanceOf(FeishuTableMissingError);
    expect(err.code).toBe(1254003);
  });

  it('code 1254044 → FeishuTableMissingError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 1254044, msg: 'bitable not found' } });
    expect(err).toBeInstanceOf(FeishuTableMissingError);
  });

  it('msg 含 "not exist" → FeishuTableMissingError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 999, msg: 'table does not exist' } });
    expect(err).toBeInstanceOf(FeishuTableMissingError);
  });

  it('msg 含 "NotFound" → FeishuTableMissingError', () => {
    const err = classifyFeishuError({ status: 404, body: { code: 999, msg: 'resource NotFound' } });
    expect(err).toBeInstanceOf(FeishuTableMissingError);
  });

  it('HTTP 503 → FeishuUnavailableError', () => {
    const err = classifyFeishuError({ status: 503, body: {} });
    expect(err).toBeInstanceOf(FeishuUnavailableError);
    expect(err.status).toBe(503);
  });

  it('未知错误（code 999999）→ FeishuUnavailableError', () => {
    const err = classifyFeishuError({ status: 400, body: { code: 999999, msg: 'unknown' } });
    expect(err).toBeInstanceOf(FeishuUnavailableError);
  });
});

// ─── readFeishuConfig ────────────────────────────────────────────────────────

function makeConfig(values: Record<string, unknown>): Pick<ConfigService, 'get'> {
  return { get: ((k: string, def?: unknown) => values[k] ?? def) as ConfigService['get'] };
}

describe('readFeishuConfig', () => {
  it('缺少 app_id → null', () => {
    expect(readFeishuConfig(makeConfig({ 'feishu.app_secret': 's' }))).toBeNull();
  });

  it('缺少 app_secret → null', () => {
    expect(readFeishuConfig(makeConfig({ 'feishu.app_id': 'id' }))).toBeNull();
  });

  it('两者都有 → 返回 FeishuConfig，baseUrl 缺省 open.feishu.cn', () => {
    const result = readFeishuConfig(makeConfig({ 'feishu.app_id': 'id', 'feishu.app_secret': 'sec' }));
    expect(result).not.toBeNull();
    expect(result!.appId).toBe('id');
    expect(result!.appSecret).toBe('sec');
    expect(result!.baseUrl).toBe('https://open.feishu.cn');
  });

  it('allowed_user_ids 中的数字转为字符串', () => {
    const result = readFeishuConfig(makeConfig({
      'feishu.app_id': 'id',
      'feishu.app_secret': 'sec',
      'feishu_notes.allowed_user_ids': [123, '456'],
    }));
    expect(result!.allowedUserIds).toEqual(['123', '456']);
  });

  it('allowed_user_ids 缺省空数组', () => {
    const result = readFeishuConfig(makeConfig({ 'feishu.app_id': 'id', 'feishu.app_secret': 'sec' }));
    expect(result!.allowedUserIds).toEqual([]);
  });
});

// ─── FeishuClient.authorizeUrl ───────────────────────────────────────────────

describe('FeishuClient.authorizeUrl', () => {
  it('包含正确的端点路径和全部查询参数', () => {
    const client = new FeishuClient(CFG);
    const urlStr = client.authorizeUrl({
      state: 'my_state',
      codeChallenge: 'my_challenge',
      redirectUri: 'https://example.com/callback',
    });
    const url = new URL(urlStr);
    expect(url.origin + url.pathname).toBe('https://open.feishu.cn/open-apis/authen/v1/authorize');
    expect(url.searchParams.get('client_id')).toBe('test_app_id');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('redirect_uri')).toBe('https://example.com/callback');
    expect(url.searchParams.get('code_challenge')).toBe('my_challenge');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe('my_state');
    expect(url.searchParams.get('scope')).toBe('offline_access bitable:app');
  });
});

// ─── exchangeCode ─────────────────────────────────────────────────────────────

describe('FeishuClient.exchangeCode', () => {
  it('请求到正确端点，Content-Type=application/json; charset=utf-8，body 包含六个字段', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      access_token: 'at_xyz',
      token_type: 'Bearer',
      expires_in: 7200,
      refresh_token: 'rt_abc',
      refresh_token_expires_in: 86400,
      scope: 'offline_access bitable:app',
    }));
    const client = makeClient(fake);
    const result = await client.exchangeCode({
      code: 'code123',
      codeVerifier: 'verifier456',
      redirectUri: 'https://example.com/callback',
    });

    const [url, init] = fake.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://open.feishu.cn/open-apis/authen/v2/oauth/token');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json; charset=utf-8');
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({
      grant_type: 'authorization_code',
      client_id: 'test_app_id',
      client_secret: 'SECRET_VALUE',
      code: 'code123',
      redirect_uri: 'https://example.com/callback',
      code_verifier: 'verifier456',
    });

    expect(result.accessToken).toBe('at_xyz');
    expect(result.refreshToken).toBe('rt_abc');
    expect(result.scopes).toBe('offline_access bitable:app');
    expect(result.accessExpiresAt).toBeInstanceOf(Date);
    expect(result.refreshExpiresAt).toBeInstanceOf(Date);
  });

  it('响应无 refresh_token → refreshToken="" refreshExpiresAt=null', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      access_token: 'at_xyz',
      token_type: 'Bearer',
      expires_in: 7200,
    }));
    const client = makeClient(fake);
    const result = await client.exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'https://r.com/cb' });
    expect(result.refreshToken).toBe('');
    expect(result.refreshExpiresAt).toBeNull();
  });

  it('飞书返回 { code: 99991663 } → 抛 FeishuAuthError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 99991663, msg: 'token invalid' }, 401));
    const client = makeClient(fake);
    await expect(client.exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'https://r.com/cb' }))
      .rejects.toBeInstanceOf(FeishuAuthError);
  });
});

// ─── refresh ────────────────────────────────────────────────────────────────

describe('FeishuClient.refresh', () => {
  it('body 含 grant_type=refresh_token 和 refresh_token', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      access_token: 'new_at',
      token_type: 'Bearer',
      expires_in: 7200,
      refresh_token: 'new_rt',
      refresh_token_expires_in: 86400,
    }));
    const client = makeClient(fake);
    const result = await client.refresh('old_refresh_token');

    const [, init] = fake.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({
      grant_type: 'refresh_token',
      client_id: 'test_app_id',
      client_secret: 'SECRET_VALUE',
      refresh_token: 'old_refresh_token',
    });
    expect(result.accessToken).toBe('new_at');
    expect(result.refreshToken).toBe('new_rt');
  });

  it('凭证失效（FeishuAuthError）→ 转为 ReauthRequiredError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 20037, msg: 'refresh token invalid' }, 401));
    const client = makeClient(fake);
    await expect(client.refresh('bad_refresh')).rejects.toBeInstanceOf(ReauthRequiredError);
  });

  it('限流错误（FeishuRateLimitError）→ 原样抛出，不转 ReauthRequiredError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 99991400, msg: 'rate limit' }, 429));
    const client = makeClient(fake);
    await expect(client.refresh('rt')).rejects.toBeInstanceOf(FeishuRateLimitError);
  });
});

// ─── createNotesBase ─────────────────────────────────────────────────────────

describe('FeishuClient.createNotesBase', () => {
  it('按顺序发出三次请求：建 app → 建表（五列、类型正确）→ 删默认表', async () => {
    const fake = vi.fn()
      .mockResolvedValueOnce(makeResponse({
        code: 0,
        data: { app: { app_token: 'app_tok', default_table_id: 'tbl_default', url: 'https://feishu.cn/base/app_tok' } },
      }))
      .mockResolvedValueOnce(makeResponse({ code: 0, data: { table_id: 'tbl_notes' } }))
      .mockResolvedValueOnce(makeResponse({ code: 0, data: {} }));

    const client = makeClient(fake);
    const result = await client.createNotesBase('user_access_token');

    // call 1: 建 app
    const [url1, init1] = fake.mock.calls[0] as [string, RequestInit];
    expect(url1).toBe('https://open.feishu.cn/open-apis/bitable/v1/apps');
    expect(init1.method).toBe('POST');
    expect((init1.headers as Record<string, string>)['Authorization']).toBe('Bearer user_access_token');
    expect(JSON.parse(init1.body as string)).toEqual({ name: '我的秘书笔记' });

    // call 2: 建表
    const [url2, init2] = fake.mock.calls[1] as [string, RequestInit];
    expect(url2).toBe('https://open.feishu.cn/open-apis/bitable/v1/apps/app_tok/tables');
    expect(init2.method).toBe('POST');
    const tableBody = JSON.parse(init2.body as string);
    expect(tableBody.table.name).toBe('笔记');
    expect(tableBody.table.default_view_name).toBe('全部笔记');
    expect(tableBody.table.fields).toEqual([
      { field_name: '标题', type: 1 },
      { field_name: '内容', type: 1 },
      { field_name: '标签', type: 4 },
      { field_name: '记录时间', type: 5 },
      { field_name: '来源', type: 3 },
    ]);

    // call 3: 删默认表
    const [url3, init3] = fake.mock.calls[2] as [string, RequestInit];
    expect(url3).toBe('https://open.feishu.cn/open-apis/bitable/v1/apps/app_tok/tables/tbl_default');
    expect(init3.method).toBe('DELETE');

    expect(result).toEqual({ appToken: 'app_tok', tableId: 'tbl_notes', url: 'https://feishu.cn/base/app_tok' });
  });

  it('删除默认表失败时 createNotesBase 仍然成功返回', async () => {
    const fake = vi.fn()
      .mockResolvedValueOnce(makeResponse({
        code: 0,
        data: { app: { app_token: 'app_tok', default_table_id: 'tbl_default', url: 'https://feishu.cn/base/app_tok' } },
      }))
      .mockResolvedValueOnce(makeResponse({ code: 0, data: { table_id: 'tbl_notes' } }))
      .mockResolvedValueOnce(makeResponse({ code: 1254004, msg: 'table not found' }, 400));

    const client = makeClient(fake);
    const result = await client.createNotesBase('user_access_token');
    expect(result.tableId).toBe('tbl_notes');
    expect(fake).toHaveBeenCalledTimes(3);
  });
});

// ─── addNote ─────────────────────────────────────────────────────────────────

describe('FeishuClient.addNote', () => {
  it('URL 路径正确，client_token 是有效 UUIDv4，fields 映射正确，recordedAt 转毫秒', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      code: 0,
      data: { record: { record_id: 'rec123' } },
    }));
    const client = makeClient(fake);
    const recordedAt = new Date('2024-06-15T10:00:00.000Z');

    const result = await client.addNote(
      'user_access_token',
      { appToken: 'app_tok', tableId: 'tbl_notes' },
      { title: '测试标题', content: '测试内容', tags: ['工作', '重要'], recordedAt, source: '聊天' },
    );

    const [urlStr, init] = fake.mock.calls[0] as [string, RequestInit];
    const urlObj = new URL(urlStr);
    expect(urlObj.pathname).toBe('/open-apis/bitable/v1/apps/app_tok/tables/tbl_notes/records');

    // client_token 必须是有效的 UUIDv4
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(urlObj.searchParams.get('client_token')).toMatch(UUID_REGEX);

    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer user_access_token');

    const body = JSON.parse(init.body as string);
    expect(body.fields['标题']).toBe('测试标题');
    expect(body.fields['内容']).toBe('测试内容');
    expect(body.fields['标签']).toEqual(['工作', '重要']);
    expect(body.fields['记录时间']).toBe(recordedAt.getTime());
    expect(body.fields['来源']).toBe('聊天');

    expect(result).toEqual({ recordId: 'rec123' });
  });

  it('source="插件页" 时字段值为 "插件页"', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      code: 0,
      data: { record: { record_id: 'rec456' } },
    }));
    const client = makeClient(fake);
    await client.addNote(
      'token',
      { appToken: 'a', tableId: 't' },
      { title: 't', content: 'c', tags: [], recordedAt: new Date(), source: '插件页' },
    );
    const [, init] = fake.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.fields['来源']).toBe('插件页');
  });
});

// ─── searchNotes ─────────────────────────────────────────────────────────────

describe('FeishuClient.searchNotes', () => {
  it('sort desc 记录时间 + or-filter contains 标题/内容 + page_size=limit', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      code: 0,
      data: {
        items: [{
          record_id: 'r1',
          fields: { '标题': '笔记一', '内容': '内容一', '标签': ['标签'], '记录时间': 1700000000000, '来源': '聊天' },
        }],
      },
    }));
    const client = makeClient(fake);
    const results = await client.searchNotes('token', { appToken: 'app_tok', tableId: 'tbl_notes' }, '笔记', 5);

    const [urlStr, init] = fake.mock.calls[0] as [string, RequestInit];
    const urlObj = new URL(urlStr);
    expect(urlObj.pathname).toBe('/open-apis/bitable/v1/apps/app_tok/tables/tbl_notes/records/search');
    expect(urlObj.searchParams.get('page_size')).toBe('5');
    expect(init.method).toBe('POST');

    const body = JSON.parse(init.body as string);
    expect(body.sort).toEqual([{ field_name: '记录时间', desc: true }]);
    expect(body.filter).toEqual({
      conjunction: 'or',
      conditions: [
        { field_name: '标题', operator: 'contains', value: ['笔记'] },
        { field_name: '内容', operator: 'contains', value: ['笔记'] },
      ],
    });

    expect(results).toHaveLength(1);
    expect(results[0].recordId).toBe('r1');
    expect(results[0].title).toBe('笔记一');
    expect(results[0].recordedAt).toBeInstanceOf(Date);
    expect(results[0].recordedAt!.getTime()).toBe(1700000000000);
    expect(results[0].source).toBe('聊天');
  });
});

// ─── recentNotes ─────────────────────────────────────────────────────────────

describe('FeishuClient.recentNotes', () => {
  it('sort desc 记录时间，无 filter 字段', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 0, data: { items: [] } }));
    const client = makeClient(fake);
    await client.recentNotes('token', { appToken: 'app_tok', tableId: 'tbl_notes' }, 10);

    const [urlStr, init] = fake.mock.calls[0] as [string, RequestInit];
    const urlObj = new URL(urlStr);
    expect(urlObj.searchParams.get('page_size')).toBe('10');

    const body = JSON.parse(init.body as string);
    expect(body.sort).toEqual([{ field_name: '记录时间', desc: true }]);
    expect(body.filter).toBeUndefined();
  });

  it('返回 FeishuNote 数组，recordedAt=null 当字段缺失', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({
      code: 0,
      data: {
        items: [{ record_id: 'r2', fields: { '标题': '无时间', '内容': 'c', '标签': [] } }],
      },
    }));
    const client = makeClient(fake);
    const results = await client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5);
    expect(results[0].recordedAt).toBeNull();
  });
});

// ─── 超时与错误分类（通过客户端方法触发）────────────────────────────────────

describe('FeishuClient 超时与错误分类', () => {
  it('fetchWithTimeout 超时 → 抛 FeishuUnavailableError', async () => {
    // fake fetch 监听 signal，signal abort 时 reject AbortError
    const fake = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        (init.signal as AbortSignal).addEventListener('abort', () => {
          const err = new DOMException('The operation was aborted.', 'AbortError');
          reject(err);
        });
      });
    });
    const client = makeClient(fake, 50); // 50 ms 超时
    await expect(
      client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5),
    ).rejects.toBeInstanceOf(FeishuUnavailableError);
  }, 2000); // 2 s 测试超时，给 50 ms abort + reject 传播留余量

  it('业务接口：飞书返回 HTTP 401 → 抛 FeishuAuthError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 0 }, 401));
    const client = makeClient(fake);
    await expect(
      client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5),
    ).rejects.toBeInstanceOf(FeishuAuthError);
  });

  it('业务接口：飞书返回 HTTP 500 → 抛 FeishuUnavailableError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 0 }, 500));
    const client = makeClient(fake);
    await expect(
      client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5),
    ).rejects.toBeInstanceOf(FeishuUnavailableError);
  });

  it('业务接口：code=1254003 → 抛 FeishuTableMissingError', async () => {
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 1254003, msg: 'table not exist' }));
    const client = makeClient(fake);
    await expect(
      client.recentNotes('token', { appToken: 'a', tableId: 't' }, 5),
    ).rejects.toBeInstanceOf(FeishuTableMissingError);
  });
});

// ─── 日志安全：Bearer 和 app_secret 不出现在任何日志里 ───────────────────────

describe('FeishuClient 日志安全', () => {
  it('任何日志行都不包含 "Bearer" 或 app_secret', async () => {
    const logged: string[] = [];

    // 拦截 Logger 实例方法（Nest Logger 通过 prototype 分发）
    for (const method of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, method).mockImplementation((...args: unknown[]) => {
        logged.push(String(args[0]));
      });
    }

    // 触发一次业务接口失败，让客户端记录 warn 日志
    const fake = vi.fn().mockResolvedValue(makeResponse({ code: 99991663, msg: 'token invalid' }, 401));
    const client = makeClient(fake);
    await expect(
      client.recentNotes('act_xyz_access_token', { appToken: 'app_tok', tableId: 'tbl_notes' }, 5),
    ).rejects.toBeInstanceOf(FeishuAuthError);

    // 触发一次 token 换取失败
    const fake2 = vi.fn().mockResolvedValue(makeResponse({ code: 20037, msg: 'refresh token error' }, 400));
    const client2 = makeClient(fake2);
    await expect(
      client2.refresh('old_refresh_token'),
    ).rejects.toBeInstanceOf(ReauthRequiredError);

    // 验证：所有日志行都不含 Bearer 或 app_secret
    expect(logged.length).toBeGreaterThan(0); // 确保确实有日志被记录
    for (const msg of logged) {
      expect(msg, `日志行不应含 "Bearer"：${msg}`).not.toContain('Bearer');
      expect(msg, `日志行不应含 app_secret：${msg}`).not.toContain(CFG.appSecret);
    }
  });
});

// ─── F6：parseNotes 格式兼容 ─────────────────────────────────────────────────

describe('FeishuClient.parseNotes — 字段格式兼容（通过 recentNotes 间接测）', () => {
  function makeRecentNotesClient(fields: Record<string, unknown>) {
    const fake = vi.fn().mockResolvedValue(
      makeResponse({
        code: 0,
        data: {
          items: [{ record_id: 'r1', fields }],
        },
      }),
    );
    return makeClient(fake);
  }

  it('string 格式：标题和内容直接用，来源 string 保留', async () => {
    const client = makeRecentNotesClient({
      标题: '买牛奶',
      内容: '全脂牛奶两升',
      标签: ['购物', '食品'],
      记录时间: 1_700_000_000_000,
      来源: '聊天',
    });
    const notes = await client.recentNotes('tok', { appToken: 'app1', tableId: 'tbl1' }, 10);
    expect(notes[0].title).toBe('买牛奶');
    expect(notes[0].content).toBe('全脂牛奶两升');
    expect(notes[0].source).toBe('聊天');
    expect(notes[0].tags).toEqual(['购物', '食品']);
  });

  it('片段数组格式：每段的 text 拼接成字符串', async () => {
    const client = makeRecentNotesClient({
      标题: [{ type: 'text', text: '待办' }, { type: 'text', text: '事项' }],
      内容: [{ type: 'text', text: '买菜' }, { type: 'text', text: '打扫' }],
      标签: ['个人'],
      记录时间: 1_700_000_000_000,
      来源: { text: '插件页' },
    });
    const notes = await client.recentNotes('tok', { appToken: 'app1', tableId: 'tbl1' }, 10);
    expect(notes[0].title).toBe('待办事项');
    expect(notes[0].content).toBe('买菜打扫');
    expect(notes[0].source).toBe('插件页');
  });

  it('来源为 { text } 对象时正确解析', async () => {
    const client = makeRecentNotesClient({
      标题: '测试',
      内容: '内容',
      标签: [],
      记录时间: 1_700_000_000_000,
      来源: { text: '聊天' },
    });
    const notes = await client.recentNotes('tok', { appToken: 'app1', tableId: 'tbl1' }, 10);
    expect(notes[0].source).toBe('聊天');
  });

  it('标签中非 string 元素丢弃', async () => {
    const client = makeRecentNotesClient({
      标题: '测试',
      内容: '内容',
      标签: ['valid', { text: '对象' }, 42],
      记录时间: 1_700_000_000_000,
      来源: null,
    });
    const notes = await client.recentNotes('tok', { appToken: 'app1', tableId: 'tbl1' }, 10);
    expect(notes[0].tags).toEqual(['valid']);
  });
});
