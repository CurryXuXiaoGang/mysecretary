import { describe, it, expect, afterAll, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { FakePluginProvider } from './testing/fake-plugin';
import { createPluginsApp, insertRecipe, PLUGINS_ENTITIES, resetPluginsDb } from './testing/plugins-http-fixture';
import { PUSHUPS } from './testing/pushups';
import { AiNewsProvider } from './ai-news/ai-news.provider';
import { GoalPlanProvider } from './goal-plans/goal-plan.provider';
import { GOAL_PLANS_DIR, loadGoalPlans } from './goal-plans/plan-file';
import type { AccountConnector, TokenSet } from './plugin.types';

vi.setConfig({ testTimeout: 30_000 });

const FAKE_PROVIDER = new FakePluginProvider({
  id: 'test-plugin',
  name: '测试插件',
  intro: '简介',
  manifest: {
    name: { zh: '测试插件', en: 'Test plugin' },
    intro: { zh: '简介', en: 'Intro' },
    description: { zh: '详细说明', en: 'Details' },
    willDo: [{ zh: '做一件事', en: 'Does one thing' }],
  },
});
const AI_NEWS = new AiNewsProvider({} as never, {} as never);

// 最小 AccountConnector stub — 目录接口测试里不会调用这些方法
const FAKE_CONNECTOR: AccountConnector = {
  authorizeUrl: () => 'https://open.feishu.cn/open-apis/authen/v1/authorize',
  exchangeCode: async (): Promise<TokenSet> => ({
    accessToken: 'at', refreshToken: 'rt',
    accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null,
  }),
  refresh: async (): Promise<TokenSet> => ({
    accessToken: 'at2', refreshToken: 'rt2',
    accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null,
  }),
  onConnected: async () => {},
};

const FAKE_ACCOUNT_PROVIDER = new FakePluginProvider({
  id: 'account-plugin',
  name: '账号测试插件',
  manifest: {
    name: { zh: '账号测试插件', en: 'Account Test Plugin' },
    intro: { zh: '需要连接账号', en: 'Needs account' },
    description: { zh: '详细说明', en: 'Details' },
    willDo: [{ zh: '做事', en: 'Does things' }],
  },
  connector: FAKE_CONNECTOR,
  serviceNameLocalized: { zh: '飞书', en: 'Feishu' },
});

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('GET/POST/DELETE /api/plugins（插件目录与安装接口）', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    ctx = await createPluginsApp(ds!, [FAKE_PROVIDER, AI_NEWS]);
  });
  afterAll(async () => {
    await ctx?.app.close();
  });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });

  // ── GET /api/plugins ──────────────────────────────────────────────

  it('列表：未安装用户拿到 installed=false', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toBeInstanceOf(Array);
    const item = res.body.find((p: { id: string }) => p.id === 'test-plugin');
    expect(item).toMatchObject({ id: 'test-plugin', name: '测试插件', installed: false });
  });

  it('列表：官方插件标明没有到点提醒', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA));
    expect(res.body.map((p: { reminder: unknown }) => p.reminder)).toEqual(res.body.map(() => null));
  });

  it('列表：安装后该插件 installed=true', async () => {
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    const res = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA));
    const item = res.body.find((p: { id: string }) => p.id === 'test-plugin');
    expect(item.installed).toBe(true);
  });

  it('列表：未登录返回 401', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins');
    expect(res.status).toBe(401);
  });

  // ── GET /api/plugins/:id ─────────────────────────────────────────

  it('详情：返回完整登记表，包含 description / dataLocation / willDo / cannotDo', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins/test-plugin').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: 'test-plugin', name: '测试插件', installed: false,
      description: expect.any(String), dataLocation: expect.any(String),
      willDo: expect.any(Array), cannotDo: expect.any(Array),
    });
  });

  it('详情：不存在的插件返回 404，message 为「插件不存在」', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins/no-such-plugin').set(auth(userA));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('插件不存在');
  });

  it('详情：未登录返回 401', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins/test-plugin');
    expect(res.status).toBe(401);
  });

  // ── POST /api/plugins/:id/installation ───────────────────────────

  it('安装：成功返回 { installed: true }，库里有安装记录', async () => {
    const res = await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: true });

    const rows = await ds!.query('SELECT * FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(rows).toHaveLength(1);
    expect(rows[0].plugin_id).toBe('test-plugin');
  });

  it('重复安装：成功且安装记录只有一条', async () => {
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    const res = await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    expect(res.status).toBe(200);

    const rows = await ds!.query('SELECT * FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(rows).toHaveLength(1);
  });

  it('安装不存在的插件：404，message 为「插件不存在」', async () => {
    const res = await request(ctx.baseUrl).post('/api/plugins/no-such/installation').set(auth(userA));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('插件不存在');
  });

  it('安装：未登录返回 401', async () => {
    const res = await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation');
    expect(res.status).toBe(401);
  });

  // ── DELETE /api/plugins/:id/installation ─────────────────────────

  it('卸载：成功返回 { installed: false }，安装记录消失', async () => {
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    const res = await request(ctx.baseUrl).delete('/api/plugins/test-plugin/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: false });

    const rows = await ds!.query('SELECT * FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(rows).toHaveLength(0);
  });

  it('卸载未安装的插件：成功（幂等）', async () => {
    const res = await request(ctx.baseUrl).delete('/api/plugins/test-plugin/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: false });
  });

  it('A 卸载不影响 B 的安装记录', async () => {
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userB));

    await request(ctx.baseUrl).delete('/api/plugins/test-plugin/installation').set(auth(userA));

    const rowsA = await ds!.query('SELECT 1 FROM plugin_installations WHERE user_id = $1', [userA]);
    const rowsB = await ds!.query('SELECT 1 FROM plugin_installations WHERE user_id = $1', [userB]);
    expect(rowsA).toHaveLength(0);
    expect(rowsB).toHaveLength(1);
  });

  it('卸载后 onUninstall 钩子被调用（插件数据被删除）', async () => {
    let hookCalled = false;
    // 用带回调的 FakePluginProvider 重建 app
    const provider = new FakePluginProvider({ id: 'hook-test', onUninstallFn: async () => { hookCalled = true; } });
    const hookCtx = await createPluginsApp(ds!, [provider]);
    try {
      const [aId] = await resetPluginsDb(ds!);
      await request(hookCtx.baseUrl).post('/api/plugins/hook-test/installation').set({ Authorization: `Bearer ${hookCtx.tokenFor(aId)}` });
      await request(hookCtx.baseUrl).delete('/api/plugins/hook-test/installation').set({ Authorization: `Bearer ${hookCtx.tokenFor(aId)}` });
      expect(hookCalled).toBe(true);
    } finally {
      await hookCtx.app.close();
    }
  });

  it('卸载不存在的插件：404，message 为「插件不存在」', async () => {
    const res = await request(ctx.baseUrl).delete('/api/plugins/no-such/installation').set(auth(userA));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('插件不存在');
  });

  // ── 中英文 ────────────────────────────────────────────────────────

  it('英文请求：列表返回英文名字、简介和图标上的字', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA)).set('Accept-Language', 'en');
    expect(res.status).toBe(200);
    const test = res.body.find((p: { id: string }) => p.id === 'test-plugin');
    expect(test).toMatchObject({ name: 'Test plugin', intro: 'Intro', icon: { glyph: 'F', color: '#000000' } });
    const news = res.body.find((p: { id: string }) => p.id === 'ai-news');
    expect(news.name).toBe('Daily AI News');
    expect(news.icon.glyph).toBe('AI');
    expect(news.intro).not.toMatch(/[一-鿿]/);
  });

  it('不带语言头：列表与改动前一致（中文）', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA));
    const news = res.body.find((p: { id: string }) => p.id === 'ai-news');
    expect(news).toMatchObject({ name: '每日AI新闻', icon: { glyph: '智', color: '#3B82F6' } });
  });

  it('英文请求：详情的说明和"它会"是英文', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins/test-plugin').set(auth(userA)).set('Accept-Language', 'en');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ description: 'Details', willDo: ['Does one thing'] });
  });

  it('英文请求不存在的插件：404，提示为英文', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins/no-such-plugin').set(auth(userA)).set('Accept-Language', 'en');
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Plugin not found');
  });

  // ── 账号插件：serviceName 和 connection ──────────────────────────

  it('账号插件：列表返回 serviceName（中文）和 connection: none（无连接行）', async () => {
    // ctx 在 beforeAll 里用 [FAKE_PROVIDER, AI_NEWS] 建立；这里需要包含 FAKE_ACCOUNT_PROVIDER 的新 app
    const actx = await createPluginsApp(ds!, [FAKE_PROVIDER, AI_NEWS, FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl).get('/api/plugins').set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      const item = res.body.find((p: { id: string }) => p.id === 'account-plugin');
      expect(item).toMatchObject({ serviceName: '飞书', connection: 'none' });
      // 非账号插件 serviceName/connection 为 null
      const nonAcct = res.body.find((p: { id: string }) => p.id === 'test-plugin');
      expect(nonAcct).toMatchObject({ serviceName: null, connection: null });
    } finally {
      await actx.app.close();
    }
  });

  it('账号插件：英文请求 serviceName 返回英文', async () => {
    const actx = await createPluginsApp(ds!, [FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl)
        .get('/api/plugins')
        .set({ Authorization: `Bearer ${actx.tokenFor(userA)}`, 'Accept-Language': 'en' });
      expect(res.status).toBe(200);
      const item = res.body.find((p: { id: string }) => p.id === 'account-plugin');
      expect(item).toMatchObject({ serviceName: 'Feishu' });
    } finally {
      await actx.app.close();
    }
  });

  it('账号插件：plugin_connections 有 connected 行时返回 connection: connected', async () => {
    // 插入一行 connected 状态
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1::bigint, $2, 'connected', now())`,
      [userA, 'account-plugin'],
    );
    const actx = await createPluginsApp(ds!, [FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl).get('/api/plugins').set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      const item = res.body.find((p: { id: string }) => p.id === 'account-plugin');
      expect(item.connection).toBe('connected');
    } finally {
      await actx.app.close();
    }
  });

  it('账号插件：plugin_connections 有 needs_reauth 行时返回 connection: needs_reauth', async () => {
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1::bigint, $2, 'needs_reauth', now())`,
      [userA, 'account-plugin'],
    );
    const actx = await createPluginsApp(ds!, [FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl).get('/api/plugins').set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      const item = res.body.find((p: { id: string }) => p.id === 'account-plugin');
      expect(item.connection).toBe('needs_reauth');
    } finally {
      await actx.app.close();
    }
  });

  it('账号插件：详情接口也返回 serviceName 和 connection', async () => {
    const actx = await createPluginsApp(ds!, [FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl)
        .get('/api/plugins/account-plugin')
        .set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ serviceName: '飞书', connection: 'none' });
    } finally {
      await actx.app.close();
    }
  });

  it('列表响应体序列化后不含任何 token 字样的键', async () => {
    function allKeys(obj: unknown): string[] {
      if (Array.isArray(obj)) return obj.flatMap(allKeys);
      if (obj !== null && typeof obj === 'object') {
        const rec = obj as Record<string, unknown>;
        return [...Object.keys(rec), ...Object.values(rec).flatMap(allKeys)];
      }
      return [];
    }
    const actx = await createPluginsApp(ds!, [FAKE_PROVIDER, AI_NEWS, FAKE_ACCOUNT_PROVIDER]);
    try {
      const res = await request(actx.baseUrl).get('/api/plugins').set({ Authorization: `Bearer ${actx.tokenFor(userA)}` });
      expect(res.status).toBe(200);
      const tokenKeys = allKeys(res.body).filter(k => /token/i.test(k));
      expect(tokenKeys).toEqual([]);
    } finally {
      await actx.app.close();
    }
  });
});

describe.skipIf(!ds)('GET /api/plugins：kind 字段', () => {
  const PLAN_ZH = new FakePluginProvider({
    id: 'plan-zh',
    manifest: { kind: 'plan' as const, singleLanguage: 'zh' as const },
  });

  let kindCtx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;

  beforeAll(async () => {
    kindCtx = await createPluginsApp(ds!, [FAKE_PROVIDER, PLAN_ZH]);
  });
  afterAll(async () => {
    await kindCtx?.app.close();
  });
  beforeEach(async () => {
    [userA] = await resetPluginsDb(ds!);
  });

  it('列表：每项都有 kind 字段，普通插件为 plugin，方案插件为 plan', async () => {
    const res = await request(kindCtx.baseUrl)
      .get('/api/plugins')
      .set({ Authorization: `Bearer ${kindCtx.tokenFor(userA)}` });
    expect(res.status).toBe(200);
    const fake = res.body.find((p: { id: string }) => p.id === 'test-plugin');
    expect(fake?.kind).toBe('plugin');
    const plan = res.body.find((p: { id: string }) => p.id === 'plan-zh');
    expect(plan?.kind).toBe('plan');
  });

  it('详情：kind 字段也返回', async () => {
    const res = await request(kindCtx.baseUrl)
      .get('/api/plugins/plan-zh')
      .set({ Authorization: `Bearer ${kindCtx.tokenFor(userA)}` });
    expect(res.status).toBe(200);
    expect(res.body.kind).toBe('plan');
  });
});

describe.skipIf(!ds)('插件目录：有没有练习计划，是不是方案', () => {
  const EXPRESSION = 'plan-expression-12w';
  const REMIND = { times: ['21:00'], days: [1], text: '今天练了吗？' };
  const { plan: _plan, ...NO_PLAN } = PUSHUPS;

  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;

  beforeAll(async () => {
    const official = loadGoalPlans(GOAL_PLANS_DIR, { error: (msg) => { throw new Error(msg); } }).map(p => new GoalPlanProvider(p));
    ctx = await createPluginsApp(ds!, [FAKE_PROVIDER, ...official]);
  });
  afterAll(async () => {
    await ctx?.app.close();
  });
  beforeEach(async () => {
    [userA] = await resetPluginsDb(ds!);
  });

  const send = (method: 'get' | 'post' | 'delete', path = '') =>
    request(ctx.baseUrl)[method](`/api/plugins${path}`).set({ Authorization: `Bearer ${ctx.tokenFor(userA)}` });

  it('Scenario 只有计划的插件算方案：列表和详情都写明类别、是不是我建的、有没有计划；官方的拆解方案都算有', async () => {
    const pushups = await insertRecipe(ds!, userA, PUSHUPS);
    const both = await insertRecipe(ds!, userA, { ...PUSHUPS, remind: REMIND });
    const remindOnly = await insertRecipe(ds!, userA, { ...NO_PLAN, remind: REMIND });
    const list = (await send('get')).body as Array<{ id: string }>;
    for (const [id, expected] of [
      [pushups, { kind: 'plan', mine: true, hasPlan: true }],
      [both, { kind: 'recipe', mine: true, hasPlan: true }],
      [remindOnly, { kind: 'recipe', mine: true, hasPlan: false }],
      [EXPRESSION, { kind: 'plan', mine: false, hasPlan: true }],
      ['test-plugin', { kind: 'plugin', mine: false, hasPlan: false }],
    ] as const) {
      expect(list.find(p => p.id === id), id).toMatchObject(expected);
      expect((await send('get', `/${id}`)).body, id).toMatchObject(expected);
    }
  });

  it('Scenario 开始时说的那句话：详情里带着；没有计划的、官方方案、别的插件是空的；列表里没有这一项', async () => {
    const pushups = await insertRecipe(ds!, userA, PUSHUPS);
    const both = await insertRecipe(ds!, userA, { ...PUSHUPS, remind: REMIND });
    const noPlan = await insertRecipe(ds!, userA, { ...NO_PLAN, remind: REMIND });
    for (const [id, start] of [[pushups, '开始练俯卧撑'], [both, '开始练俯卧撑'], [noPlan, null], [EXPRESSION, null], ['test-plugin', null]] as const) {
      const { status, body } = await send('get', `/${id}`);
      expect([status, body.planStart], id).toEqual([200, start]);
    }
    for (const row of (await send('get')).body) expect(row, row.id).not.toHaveProperty('planStart');
  });

  it('读不出来的自建插件：标明没有计划', async () => {
    const id = await insertRecipe(ds!, userA, { ...PUSHUPS, name: '' });
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const list = (await send('get')).body as Array<{ id: string }>;
    errorSpy.mockRestore();
    expect(list.find(p => p.id === id)).toMatchObject({ kind: 'recipe', needsFix: true, hasPlan: false });
  });

  it('Scenario 卸载自建的计划：插件里的计划还在，能重新装上、打开', async () => {
    const id = await insertRecipe(ds!, userA, PUSHUPS, { install: true });
    expect((await send('delete', `/${id}/installation`)).body).toEqual({ installed: false });
    expect(await ds!.query('SELECT package FROM user_plugins WHERE id = $1', [id])).toEqual([{ package: PUSHUPS }]);
    expect((await send('post', `/${id}/installation`)).body).toEqual({ installed: true });
    expect((await send('get', `/${id}/page`)).body.title).toBe('俯卧撑');
  });
});

describe.skipIf(!ds)('GET/POST /api/plugins：方案插件按用户语言过滤', () => {
  const ZH_PLAN = new FakePluginProvider({
    id: 'plan-zh-filter',
    manifest: { kind: 'plan' as const, singleLanguage: 'zh' as const },
    isAvailableToFn: (audience) => audience.language === 'zh',
  });

  let langCtx: Awaited<ReturnType<typeof createPluginsApp>>;
  let zhUserId: string;
  let enUserId: string;

  beforeAll(async () => {
    langCtx = await createPluginsApp(ds!, [ZH_PLAN]);
  });
  afterAll(async () => {
    await langCtx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query(
      'TRUNCATE plugin_feishu_notes_targets, plugin_oauth_states, plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE',
    );
    const [zhRow] = await ds!.query(
      `INSERT INTO users (nickname) VALUES (NULL) RETURNING id`,
    );
    zhUserId = String(zhRow.id);
    const [enRow] = await ds!.query(
      `INSERT INTO users (language) VALUES ('en') RETURNING id`,
    );
    enUserId = String(enRow.id);
  });

  it('zh 用户列表里能看到中文方案插件', async () => {
    const res = await request(langCtx.baseUrl)
      .get('/api/plugins')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(zhUserId)}` });
    expect(res.status).toBe(200);
    const plan = res.body.find((p: { id: string }) => p.id === 'plan-zh-filter');
    expect(plan).toBeDefined();
    expect(plan?.kind).toBe('plan');
  });

  it('en 用户列表里看不到中文方案插件', async () => {
    const res = await request(langCtx.baseUrl)
      .get('/api/plugins')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(enUserId)}` });
    expect(res.status).toBe(200);
    const plan = res.body.find((p: { id: string }) => p.id === 'plan-zh-filter');
    expect(plan).toBeUndefined();
  });

  it('en 用户请求中文方案插件详情：404', async () => {
    const res = await request(langCtx.baseUrl)
      .get('/api/plugins/plan-zh-filter')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(enUserId)}` });
    expect(res.status).toBe(404);
  });

  it('en 用户安装中文方案插件：404', async () => {
    const res = await request(langCtx.baseUrl)
      .post('/api/plugins/plan-zh-filter/installation')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(enUserId)}` });
    expect(res.status).toBe(404);
  });

  it('en 用户请求中文方案插件页面：404', async () => {
    // zh 用户先安装，确保插件存在安装记录，再用 en 用户请求页面
    await request(langCtx.baseUrl)
      .post('/api/plugins/plan-zh-filter/installation')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(zhUserId)}` });
    const res = await request(langCtx.baseUrl)
      .get('/api/plugins/plan-zh-filter/page')
      .set({ Authorization: `Bearer ${langCtx.tokenFor(enUserId)}` });
    expect(res.status).toBe(404);
  });

  it('飞书白名单：isAvailableToFn 以 audience.userId 判断，白名单用户可见、非白名单不可见', async () => {
    const feishuLike = new FakePluginProvider({
      id: 'allow-test',
      isAvailableToFn: (audience) => audience.userId === zhUserId,
    });
    const fCtx = await createPluginsApp(ds!, [feishuLike]);
    try {
      const zhRes = await request(fCtx.baseUrl)
        .get('/api/plugins')
        .set({ Authorization: `Bearer ${fCtx.tokenFor(zhUserId)}` });
      const enRes = await request(fCtx.baseUrl)
        .get('/api/plugins')
        .set({ Authorization: `Bearer ${fCtx.tokenFor(enUserId)}` });
      expect(zhRes.body.some((p: { id: string }) => p.id === 'allow-test')).toBe(true);
      expect(enRes.body.some((p: { id: string }) => p.id === 'allow-test')).toBe(false);
    } finally {
      await fCtx.app.close();
    }
  });
});
