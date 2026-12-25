// backend/src/plugins/plugin-connection.start.http.spec.ts
import { describe, it, expect, afterAll, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from './testing/plugins-http-fixture';
import { FakePluginProvider } from './testing/fake-plugin';
import { AiNewsProvider } from './ai-news/ai-news.provider';
import type { AccountConnector, TokenSet } from './plugin.types';

vi.setConfig({ testTimeout: 30_000 });

const REDIRECT_URI = 'https://test.example.com/api/plugins/oauth/callback';

// Fake connector whose authorizeUrl embeds state/code_challenge/code_challenge_method/redirect_uri
// as query params so the tests can inspect them on the returned URL.
const FAKE_CONNECTOR: AccountConnector = {
  authorizeUrl({ state, codeChallenge, redirectUri }) {
    const url = new URL('https://fake.example.com/auth');
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('redirect_uri', redirectUri);
    return url.toString();
  },
  async exchangeCode(): Promise<TokenSet> {
    return { accessToken: 'at', refreshToken: 'rt', accessExpiresAt: new Date(Date.now() + 7_200_000), refreshExpiresAt: null, scopes: null };
  },
  async refresh(): Promise<TokenSet> {
    return { accessToken: 'at2', refreshToken: 'rt2', accessExpiresAt: new Date(Date.now() + 7_200_000), refreshExpiresAt: null, scopes: null };
  },
  async onConnected() {},
};

// needsAccount: true is set automatically when connector option is provided (Task 2.1 FakePluginProvider)
const ACCOUNT_PLUGIN = new FakePluginProvider({
  id: 'account-plugin',
  connector: FAKE_CONNECTOR,
  serviceNameLocalized: { zh: '测试服务', en: 'Test Service' },
});
const AI_NEWS = new AiNewsProvider({} as never, {} as never);

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('POST /api/plugins/:id/connection/start', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    // Override ConfigService to supply plugins.oauth_redirect_url
    ctx = await createPluginsApp(ds!, [ACCOUNT_PLUGIN, AI_NEWS], [
      {
        provide: ConfigService,
        useValue: {
          get: (key: string, fallback?: unknown) =>
            key === 'plugins.oauth_redirect_url' ? REDIRECT_URI : fallback,
        },
      },
    ]);
  });

  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
    // plugin_oauth_states has no FK to users; truncate separately
    await ds!.query('TRUNCATE plugin_oauth_states');
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });

  it('URL 里有 state / code_challenge / code_challenge_method=S256 / redirect_uri，state 存入数据库', async () => {
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/installation').set(auth(userA));

    const res = await request(ctx.baseUrl)
      .post('/api/plugins/account-plugin/connection/start')
      .set(auth(userA));

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('authorizeUrl');

    const url = new URL(res.body.authorizeUrl as string);
    const state = url.searchParams.get('state');
    expect(state).toBeTruthy();
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);

    // the exact state value must exist in plugin_oauth_states
    const rows = await ds!.query(
      'SELECT 1 FROM plugin_oauth_states WHERE user_id = $1::bigint AND state = $2',
      [userA, state],
    );
    expect(rows).toHaveLength(1);
  });

  it('两次调用得到两个不同的 state，数据库有两行', async () => {
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/installation').set(auth(userA));

    const r1 = await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start').set(auth(userA));
    const r2 = await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start').set(auth(userA));

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const state1 = new URL(r1.body.authorizeUrl as string).searchParams.get('state');
    const state2 = new URL(r2.body.authorizeUrl as string).searchParams.get('state');
    expect(state1).not.toBe(state2);

    const rows = await ds!.query(
      'SELECT state FROM plugin_oauth_states WHERE user_id = $1::bigint',
      [userA],
    );
    expect(rows).toHaveLength(2);
  });

  it('把 consented_at 存进 plugin_oauth_states（非 null，不早于调用前一分钟）', async () => {
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/installation').set(auth(userA));

    await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start').set(auth(userA));

    const rows = await ds!.query(
      `SELECT consented_at IS NOT NULL                   AS has_consented,
              consented_at > now() - interval '1 minute' AS is_recent
         FROM plugin_oauth_states WHERE user_id = $1::bigint`,
      [userA],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].has_consented).toBe(true);
    expect(rows[0].is_recent).toBe(true);
  });

  // ── 网页发起：标识带前缀，回调据此跳回网页 ─────────────────────────────

  async function startWith(send: (r: request.Test) => request.Test): Promise<{ status: number; state: string | null }> {
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/installation').set(auth(userA));
    const res = await send(request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start').set(auth(userA)));
    const url = res.body.authorizeUrl as string | undefined;
    return { status: res.status, state: url ? new URL(url).searchParams.get('state') : null };
  }

  it("client: 'web' → 标识是 w. 加原来那 43 个字符，整串存进数据库", async () => {
    const { status, state } = await startWith((r) => r.send({ client: 'web' }));

    expect(status).toBe(200);
    expect(state).toMatch(/^w\.[A-Za-z0-9_-]{43}$/);
    const rows = await ds!.query(
      'SELECT 1 FROM plugin_oauth_states WHERE user_id = $1::bigint AND state = $2',
      [userA, state],
    );
    expect(rows).toHaveLength(1);
  });

  it.each<[string, (r: request.Test) => request.Test]>([
    ['没有请求体', (r) => r],
    ['声明了 JSON 但没有内容（手机 App 就是这样发的）', (r) => r.set('Content-Type', 'application/json')],
    ['空对象', (r) => r.send({})],
    ['client 是别的字', (r) => r.send({ client: 'app' })],
    ['client 大小写不对', (r) => r.send({ client: 'WEB' })],
    ['client 是 null', (r) => r.send({ client: null })],
    ['client 是数组', (r) => r.send({ client: ['web'] })],
    ['client 是对象', (r) => r.send({ client: { web: true } })],
    ['请求体是数组', (r) => r.send(['web'])],
  ])('%s → 当作手机发起：200，标识不带前缀', async (_name, send) => {
    const { status, state } = await startWith(send);
    expect(status).toBe(200);
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('ai-news（无 account）→ 404', async () => {
    // ai-news is available but has no account connector; start should return 404
    const res = await request(ctx.baseUrl)
      .post('/api/plugins/ai-news/connection/start')
      .set(auth(userA));
    expect(res.status).toBe(404);
  });

  it('account-plugin 未安装 → 403', async () => {
    // do NOT install
    const res = await request(ctx.baseUrl)
      .post('/api/plugins/account-plugin/connection/start')
      .set(auth(userA));
    expect(res.status).toBe(403);
  });

  it('调用时顺手删掉过期超过一天的 plugin_oauth_states 行', async () => {
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/installation').set(auth(userA));

    // Insert a stale row for userB (expires_at two days ago; well past the 1-day purge threshold)
    // state: 43 chars (within varchar(64)); verifier: 43 chars (within varchar(128))
    await ds!.query(
      `INSERT INTO plugin_oauth_states
         (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ('stale-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', $1::bigint, 'account-plugin',
               'fakeverifier1234567890123456789012345678901',
               now() - interval '2 days', now() - interval '2 days')`,
      [userB],
    );

    // start for userA triggers the housekeeping DELETE
    await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start').set(auth(userA));

    const staleRows = await ds!.query(
      "SELECT 1 FROM plugin_oauth_states WHERE state = 'stale-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'",
    );
    expect(staleRows).toHaveLength(0);
  });

  it('未登录 → 401', async () => {
    const res = await request(ctx.baseUrl).post('/api/plugins/account-plugin/connection/start');
    expect(res.status).toBe(401);
  });
});
