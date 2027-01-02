// 各连各的飞书：两步连接、续期、断开和清理，对着假飞书走完整的接口
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';
import { startFakeFeishu } from '../testing/fake-feishu';
import { FeishuClient } from './feishu.client';
import { FeishuAppClient } from './feishu-app.client';
import { FeishuNotesTargets } from './feishu-notes.targets';
import { FeishuNotesProvider } from './feishu-notes.provider';
import { readFeishuConfig } from './feishu.config';
import { PluginAppController } from '../plugin-app.controller';
import { PluginAppService } from '../plugin-app.service';
import { PluginConnectionService } from '../plugin-connection.service';
import { PluginRuntime } from '../plugin-runtime';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from '../token-crypto';
import { TestAccountService } from '../../test-account/test-account.service';
import { AccountPurgeService, PERSONAL_TABLES } from '../../users/account-purge.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
const crypto = new TokenCrypto({ '1': Buffer.alloc(32, 7).toString('base64') }, '1');
const ID = 'feishu-notes';

describe.skipIf(!ds)('飞书笔记：各连各的飞书', () => {
  let fake: Awaited<ReturnType<typeof startFakeFeishu>>;
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let app: PluginAppService;
  let connections: PluginConnectionService;
  let provider: FeishuNotesProvider;
  let userA: string;
  let userB: string;
  let allowed: string[];
  const logs: string[] = [];
  const replies: string[] = [];
  let serial = 0;

  beforeAll(async () => {
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(' ')); });
    }
    fake = await startFakeFeishu();
    const values: Record<string, unknown> = {
      'feishu.app_id': 'cli_global', 'feishu.app_secret': 'global-secret',
      'feishu.base_url': fake.url, 'feishu.accounts_url': fake.url,
      'plugins.oauth_redirect_url': 'https://test.example.com/api/plugins/oauth/callback',
    };
    const config = { get: (key: string, fallback?: unknown) => values[key] ?? fallback };
    const cfg = readFeishuConfig(config);
    allowed = cfg.allowedUserIds; // 读配置时复制过一份，名单要改这一份
    provider = new FeishuNotesProvider(new FeishuClient(cfg), new FeishuNotesTargets(ds!), cfg, new FeishuAppClient(cfg));
    ctx = await createPluginsApp(ds!, [provider], [
      { provide: ConfigService, useValue: config },
      { provide: PLUGIN_TOKEN_CRYPTO, useValue: crypto },
      PluginAppService,
    ], {}, [PluginAppController]);
    app = ctx.moduleRef.get(PluginAppService);
    connections = ctx.moduleRef.get(PluginConnectionService);
  });

  afterAll(async () => {
    await ctx?.app.close();
    await fake?.close();
    await destroyTestDataSource(ds);
    vi.restoreAllMocks();
  });

  beforeEach(async () => {
    // 限频按用户记在内存里：每条用例换一对用户编号
    await resetPluginsDb(ds!);
    serial += 10;
    [userA, userB] = [String(serial + 1), String(serial + 2)];
    await ds!.query('UPDATE users SET id = id + $1', [serial]);
    await ds!.query('TRUNCATE plugin_app_flows');
    allowed.splice(0, allowed.length, userA, userB);
    fake.reset();
    logs.length = 0;
    replies.length = 0;
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });
  const api = async (method: 'get' | 'post' | 'delete', path: string, user: string) => {
    const res = await request(ctx.baseUrl)[method](`/api/plugins${path}`).set(auth(user));
    replies.push(JSON.stringify(res.body));
    return res;
  };
  const install = (user: string) => api('post', `/${ID}/installation`, user);
  const start = async (user = userA) => (await api('post', `/${ID}/connection/app`, user)).body.flow;
  /** 把“下次可以问飞书”的时间拨到现在，再查一次 */
  const check = async (user = userA) => {
    await ds!.query(`UPDATE plugin_app_flows SET next_poll_at = now() - interval '1 second' WHERE user_id = $1`, [user]);
    const res = await api('post', `/${ID}/connection/app/check`, user);
    expect(res.status).toBe(200);
    return res.body.flow;
  };
  const detail = async (user = userA) => (await api('get', `/${ID}`, user)).body;
  const row = async (user = userA) => (await ds!.query('SELECT * FROM plugin_connections WHERE user_id = $1', [user]))[0];
  const flowRow = async (user = userA) => (await ds!.query('SELECT * FROM plugin_app_flows WHERE user_id = $1', [user]))[0];
  const called = (path: string) => fake.calls.filter((c) => c.path === path);
  const begins = () => fake.calls.filter((c) => c.form.action === 'begin').length;
  const connect = async (user = userA) => {
    await install(user);
    await start(user);
    fake.next.app = 'ok';
    await check(user);
    fake.next.auth = 'ok';
    const flow = await check(user);
    expect(flow.state).toBe('connected');
  };
  const expireRefresh = (user = userA, days = 3) =>
    ds!.query(`UPDATE plugin_connections SET refresh_expires_at = now() + make_interval(days => $2) WHERE user_id = $1`, [user, days]);
  const expireAccess = (user = userA) =>
    ds!.query(`UPDATE plugin_connections SET access_expires_at = now() WHERE user_id = $1`, [user]);
  const tokenOf = (user = userA) => connections.accessFor(user, provider).token();

  /** 接口返回和日志里不许出现任何密钥、令牌、设备码；飞书错误原话（带 FAKELEAK）也不许 */
  const assertNoSecrets = () => {
    const text = [...logs, ...replies].join('\n');
    expect(text).not.toContain('FAKELEAK');
    for (const value of fake.issued) expect(text).not.toContain(value);
    expect(logs.join('\n')).not.toMatch(/feishu\.cn\//);
  };

  it('没连上时详情给出说明和按钮', async () => {
    const body = await detail();
    expect(body.appConnect.buttonLabel).toBe('同意并连接飞书');
    expect(body.appConnect.notes).toHaveLength(4);
    expect(body.appConnect.uninstallNote).toBeNull();
    for (const word of ['建一个', '加密保存', '你自己删']) expect(body.appConnect.notes.join('')).toContain(word);
    expect(body.appConnect.flow).toBeNull();
    expect(body.willDo).toContain('在你的飞书里建一个只给你用的应用');
    expect(body.cannotDo).toContain('你飞书里多维表格以外的文档、消息和日历');
  });

  it('一路走通：两步之后已连接，表建好，能记能查，密钥只以密文落库', async () => {
    await install(userA);
    const first = await start();
    expect(first).toMatchObject({ state: 'waiting', step: 1, totalSteps: 2, reason: null });
    const link = new URL(first.link);
    expect(link.hostname).toBe('open.feishu.cn');
    expect(link.searchParams.get('createOnly')).toBe('true');
    expect(link.searchParams.get('name')).toBe('我的秘书');
    const { gunzipSync } = await import('node:zlib');
    expect(JSON.parse(gunzipSync(Buffer.from(link.searchParams.get('addons')!, 'base64url')).toString()))
      .toEqual({ preset: false, scopes: { user: ['bitable:app', 'offline_access'] } });

    fake.next.app = 'ok';
    const second = await check();
    expect(second).toMatchObject({ state: 'waiting', step: 2 });
    expect(new URL(second.link).hostname).toBe('accounts.feishu.cn');
    expect(second.expiresText).toBe('链接 10 分钟内有效');

    fake.next.auth = 'ok';
    expect(await check()).toMatchObject({ state: 'connected', pollAfterMs: null });
    const saved = await row();
    expect(saved.status).toBe('connected');
    expect(saved.app_id).toMatch(/^cli_/);
    for (const column of ['app_secret_enc', 'access_token_enc', 'refresh_token_enc']) expect(saved[column]).toMatch(/^v1:/);
    expect(await flowRow()).toBeUndefined();

    const after = await detail();
    expect(after.connection).toBe('connected');
    expect(after.appConnect.flow).toBeNull();
    const added = await request(ctx.baseUrl).post(`/api/plugins/${ID}/actions`).set(auth(userA)).send({ action: 'add_note', text: '周末买蓝色雨伞' });
    expect(added.status).toBe(200);
    expect(JSON.stringify(added.body)).toContain('周末买蓝色雨伞');
    // 链接是要给两端的，其余一概不许出现
    assertNoSecrets();
  });

  it('两个标签页同时查，只问飞书一次', async () => {
    await install(userA);
    await start();
    await ds!.query(`UPDATE plugin_app_flows SET next_poll_at = now() - interval '1 second'`);
    await Promise.all([api('post', `/${ID}/connection/app/check`, userA), api('post', `/${ID}/connection/app/check`, userA)]);
    await api('post', `/${ID}/connection/app/check`, userA); // 间隔没到，也不问
    expect(fake.calls.filter((c) => c.form.action === 'poll')).toHaveLength(1);
  });

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const toStep2 = async () => {
    await install(userA);
    await start();
    fake.next.app = 'ok';
    await check();
  };
  const bases = () => called('/open-apis/bitable/v1/apps').filter((c) => c.method === 'POST').length;
  /** 不改 next_poll_at 的查询：页面自己发的 */
  const poll = () => api('post', `/${ID}/connection/app/check`, userA);

  it('建表很慢时，别的查询和「开始」不插手，只建一张表', async () => {
    await toStep2();
    fake.next.auth = 'ok';
    fake.next.baseDelayMs = 2000;
    await ds!.query(`UPDATE plugin_app_flows SET next_poll_at = now() - interval '1 second', interval_seconds = 1`);
    const first = poll();
    await sleep(1300); // 过了轮询间隔，建表还没完
    const during = await poll();
    expect(during.body.flow).toMatchObject({ state: 'waiting', step: 2 });
    await sleep(100);
    const restarted = await api('post', `/${ID}/connection/app`, userA);
    expect(restarted.body.flow).toMatchObject({ state: 'waiting' });
    await poll();
    expect((await first).body.flow.state).toBe('connected');
    expect(bases()).toBe(1);
    expect(called('/oauth/v1/device_authorization')).toHaveLength(1);
    expect((await row()).status).toBe('connected');
  });

  it('两个标签页同时点开始，只要一个链接', async () => {
    await install(userA);
    const [a, b] = await Promise.all([api('post', `/${ID}/connection/app`, userA), api('post', `/${ID}/connection/app`, userA)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(begins()).toBe(1);
  });

  it('断开后马上重新开始，上一次迟到的回答写不进新的这次', async () => {
    await install(userA);
    await start();
    fake.next.app = 'ok';
    fake.next.pollDelayMs = 800;
    await ds!.query(`UPDATE plugin_app_flows SET next_poll_at = now() - interval '1 second'`);
    const late = poll();
    await sleep(300);
    await api('delete', `/${ID}/connection`, userA);
    await start();
    await late;
    expect(await flowRow()).toMatchObject({ phase: 'register', app_id: null });
  });

  it('授权回答到手时已经断开了：撤销掉，不留东西', async () => {
    await toStep2();
    fake.next.auth = 'ok';
    fake.next.pollDelayMs = 800;
    await ds!.query(`UPDATE plugin_app_flows SET next_poll_at = now() - interval '1 second'`);
    const late = poll();
    await sleep(300);
    await api('delete', `/${ID}/connection`, userA);
    await late;
    expect(called('/oauth/v1/revoke')).toHaveLength(1);
    expect(await row()).toBeUndefined();
    expect(await flowRow()).toBeUndefined();
    expect(bases()).toBe(0);
  });

  it('第 1 步还没回来就卸载或断开，也提醒飞书里的应用', async () => {
    await install(userA);
    await start();
    expect((await detail()).appConnect.uninstallNote).toContain('如果你已经在飞书里点过确认');
  });

  it('卸载也撤销授权；撤销失败不影响卸载', async () => {
    await connect();
    fake.next.revoke = 'down';
    expect((await api('delete', `/${ID}/installation`, userA)).status).toBe(200);
    expect(called('/oauth/v1/revoke')).toHaveLength(1);
    expect(await row()).toBeUndefined();
  });

  it('改过数据表名字，重新连接仍用原来那张，不再建', async () => {
    await connect();
    const old = await target();
    await expireAccess();
    fake.next.refresh = 'revoked';
    await expect(tokenOf()).rejects.toBeDefined();
    fake.renameTables('我改的名字');
    fake.calls.length = 0;
    await start();
    fake.next.auth = 'ok';
    expect((await check()).state).toBe('connected');
    expect(await target()).toMatchObject({ table_id: old.table_id });
    expect(called(`/open-apis/bitable/v1/apps/${old.app_token}/tables`).filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('续期开关没开（20074）单独记一行', async () => {
    await connect();
    await expireAccess();
    fake.next.refresh = 'no_renew';
    await expect(tokenOf()).rejects.toMatchObject({ name: 'ReauthRequiredError' });
    expect(logs.join('\n')).toContain('20074');
    expect(logs.join('\n')).toContain('没开续期');
  });

  it('没见过的错误记下 error 和 code', async () => {
    await install(userA);
    await start();
    fake.next.app = 'strange';
    expect(await check()).toMatchObject({ state: 'waiting' });
    expect(logs.join('\n')).toMatch(/没见过的答复.*error=weird_thing code=12345/);
    assertNoSecrets();
  });

  it('第 1 步链接 60 分钟时如实写', async () => {
    await install(userA);
    expect((await start()).expiresText).toBe('链接 60 分钟内有效');
  });

  it.each(['down', 'setup'] as const)('%s 的按钮是「再试一次」', async (kind) => {
    await install(userA);
    if (kind === 'down') {
      fake.next.begin = 'down';
      expect((await start()).retryLabel).toBe('再试一次');
      return;
    }
    await start();
    fake.next.app = 'ok';
    await check();
    fake.next.auth = 'ok';
    fake.next.bitable = 'down';
    expect((await check()).retryLabel).toBe('再试一次');
  });

  it('链接没过期时再点开始，原样返回，不再建', async () => {
    await install(userA);
    const a = await start();
    expect((await start()).link).toBe(a.link);
    expect(begins()).toBe(1);
  });

  it('第 1 步 slow_down 后间隔加 5 秒', async () => {
    await install(userA);
    await start();
    fake.next.app = 'slow_down';
    await check();
    expect((await flowRow()).interval_seconds).toBe(10);
  });

  it.each([
    ['expired', 'expired'], ['denied', 'denied'], ['lark', 'lark'],
    ['21001_code', 'blocked'], ['21001_oauth', 'blocked'], ['21001_object', 'blocked'],
  ] as const)('第 1 步 %s → %s，重新开始回到第 1 步', async (outcome, reason) => {
    await install(userA);
    await start();
    fake.next.app = outcome;
    const flow = await check();
    expect(flow).toMatchObject({ state: 'failed', reason, pollAfterMs: null, link: null });
    expect(flow.retryLabel).toBeTruthy();
    expect(await row()).toBeUndefined();
    expect((await detail()).appConnect.flow.reason).toBe(reason);
    fake.next.app = 'pending';
    expect(await start()).toMatchObject({ state: 'waiting', step: 1 });
    assertNoSecrets();
  });

  it.each([
    ['denied', 'denied', 2], ['approval', 'approval', 2], ['no_scope', 'scope', 1], ['no_refresh', 'scope', 1],
    ['21001_code', 'blocked', 1], ['21001_oauth', 'blocked', 1], ['21001_object', 'blocked', 1],
  ] as const)('第 2 步轮询 %s → %s，重新开始到第 %i 步', async (outcome, reason, step) => {
    await install(userA);
    await start();
    fake.next.app = 'ok';
    await check();
    fake.next.auth = outcome;
    expect(await check()).toMatchObject({ state: 'failed', reason });
    expect(await row()).toBeUndefined();
    fake.next.auth = 'pending';
    expect(await start()).toMatchObject({ state: 'waiting', step });
    expect(begins()).toBe(step === 2 ? 1 : 2);
    assertNoSecrets();
  });

  it.each(['21001_code', '21001_oauth', '21001_object'] as const)('要第 2 步链接时就 %s', async (outcome) => {
    await install(userA);
    await start();
    fake.next.app = 'ok';
    fake.next.deviceAuth = outcome;
    expect(await check()).toMatchObject({ state: 'failed', reason: 'blocked' });
    assertNoSecrets();
  });

  it('开始时连不上飞书 → unreachable', async () => {
    await install(userA);
    fake.next.begin = 'down';
    expect(await start()).toMatchObject({ state: 'failed', reason: 'unreachable' });
    assertNoSecrets();
  });

  it('轮询时 5xx 不算失败', async () => {
    await install(userA);
    await start();
    fake.next.app = 'down';
    expect(await check()).toMatchObject({ state: 'waiting', step: 1 });
  });

  it('第 2 步链接过期自动换新的，超过 5 次才停', async () => {
    await install(userA);
    await start();
    fake.next.app = 'ok';
    let previous = (await check()).link;
    fake.next.auth = 'expired';
    for (let i = 0; i < 5; i++) {
      const flow = await check();
      expect(flow).toMatchObject({ state: 'waiting', step: 2, notice: '上一个链接过期了，换了一个新的' });
      expect(flow.link).not.toBe(previous);
      previous = flow.link;
    }
    expect(await check()).toMatchObject({ state: 'failed', reason: 'expired' });
  });

  it('建表失败 → setup，不留连接', async () => {
    await install(userA);
    await start();
    fake.next.app = 'ok';
    await check();
    fake.next.auth = 'ok';
    fake.next.bitable = 'down';
    expect(await check()).toMatchObject({ state: 'failed', reason: 'setup' });
    expect(await row()).toBeUndefined();
    assertNoSecrets();
  });

  it('甲看不到乙进行中的连接', async () => {
    await install(userA);
    await install(userB);
    await start(userA);
    expect((await detail(userB)).appConnect.flow).toBeNull();
    expect(await check(userB)).toBeNull();
    expect(await check(userA)).toMatchObject({ state: 'waiting' });
  });

  it('开始连接按用户限频，超了 429', async () => {
    await install(userA);
    await install(userB);
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await api('post', `/${ID}/connection/app`, userA)).status);
    expect(codes).toContain(429);
    expect((await api('post', `/${ID}/connection/app`, userB)).status).toBe(200);
  });

  it('没装 403，名单外 404，"*" 对所有人开放', async () => {
    expect((await api('post', `/${ID}/connection/app`, userA)).status).toBe(403);
    allowed.splice(0, allowed.length);
    for (const path of [`/${ID}/connection/app`, `/${ID}/connection/app/check`]) {
      expect((await api('post', path, userA)).status).toBe(404);
    }
    expect((await api('get', `/${ID}`, userA)).status).toBe(404);
    allowed.push('*');
    expect((await api('get', `/${ID}`, userA)).status).toBe(200);
  });

  it('旧 App 调老接口，提示更新', async () => {
    await install(userA);
    const res = await api('post', `/${ID}/connection/start`, userA);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('请把 App 更新到最新版本，再连接飞书');
  });

  it('需要重新连接时只走第 2 步，不建新应用', async () => {
    await connect();
    const appId = (await row()).app_id;
    await expireAccess();
    fake.next.refresh = 'revoked';
    await expect(tokenOf()).rejects.toMatchObject({ name: 'ReauthRequiredError' });
    expect((await row()).status).toBe('needs_reauth');
    const body = await detail();
    expect(body.appConnect.buttonLabel).toBe('重新授权飞书');
    expect(body.appConnect.notes).toHaveLength(1);
    fake.next.auth = 'pending';
    expect(await start()).toMatchObject({ step: 1, totalSteps: 1, title: '重新授权飞书' });
    fake.next.auth = 'ok';
    expect((await check()).state).toBe('connected');
    expect((await row()).app_id).toBe(appId);
    expect(begins()).toBe(1);
    // 原来的笔记表接着用，不新建
    expect(called('/open-apis/bitable/v1/apps').filter((c) => c.method === 'POST')).toHaveLength(1);
    assertNoSecrets();
  });

  it('应用在飞书里删掉了 → 回到第 1 步建新的', async () => {
    await connect();
    await expireAccess();
    fake.next.refresh = 'gone';
    await expect(tokenOf()).rejects.toMatchObject({ name: 'ReauthRequiredError' });
    expect(await start()).toMatchObject({ step: 1, totalSteps: 2 });
    expect(begins()).toBe(2);
  });

  it('重新授权时才发现应用没了 → 同一次里转到第 1 步', async () => {
    await connect();
    await ds!.query(`UPDATE plugin_connections SET status = 'needs_reauth', access_token_enc = NULL, refresh_token_enc = NULL`);
    fake.next.deviceAuth = 'gone';
    expect(await start()).toMatchObject({ step: 1, totalSteps: 2, notice: '原来的应用在飞书里找不到了，要重新建一个' });
  });

  it.each(['ok', 'down'] as const)('断开（撤销接口 %s）：令牌和应用密钥全删，笔记表位置保留', async (outcome) => {
    await connect();
    fake.next.revoke = outcome;
    expect((await api('delete', `/${ID}/connection`, userA)).status).toBe(200);
    expect(called('/oauth/v1/revoke')).toHaveLength(1);
    expect(await row()).toBeUndefined();
    expect(await ds!.query('SELECT 1 FROM plugin_feishu_notes_targets')).toHaveLength(1);
    assertNoSecrets();
  });

  it('断开时进行中的连接也删掉', async () => {
    await install(userA);
    await start();
    await api('delete', `/${ID}/connection`, userA);
    expect(await flowRow()).toBeUndefined();
  });

  it('卸载后库里一点不剩', async () => {
    await connect();
    await connect(userB);
    await api('delete', `/${ID}/installation`, userA);
    for (const table of ['plugin_connections', 'plugin_app_flows', 'plugin_feishu_notes_targets']) {
      expect(await ds!.query(`SELECT 1 FROM ${table} WHERE user_id = $1`, [userA])).toHaveLength(0);
    }
    expect(await row(userB)).toBeDefined();
  });

  it('注销账号和清空测试数据时全删', async () => {
    expect(PERSONAL_TABLES).toContain('plugin_app_flows');
    await connect();
    await ds!.query('UPDATE users SET is_test = true WHERE id = $1', [userA]);
    const service = new TestAccountService({} as never, ds!, { setBalance: async () => {} } as never);
    // 只跑清空里和插件有关的表：这个库里没有任务、聊天那些表
    await service.clearPluginConnections(ds!.manager, userA);
    expect(await row()).toBeUndefined();
    expect(await ds!.query('SELECT 1 FROM plugin_feishu_notes_targets')).toHaveLength(0);
    expect(AccountPurgeService).toBeDefined();
  });

  it('清空测试数据时老连接和笔记表位置保留', async () => {
    await insertLegacy(userA);
    const service = new TestAccountService({} as never, ds!, {} as never);
    await service.clearPluginConnections(ds!.manager, userA);
    expect(await row()).toBeDefined();
    expect(await ds!.query('SELECT 1 FROM plugin_feishu_notes_targets')).toHaveLength(1);
  });

  /** 发布前就有的连接：全局应用，app_id 为空；笔记表是假飞书里真建出来的 */
  async function insertLegacy(user: string) {
    await install(user);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, consented_at)
       VALUES ($1, $2, 'connected', $3, $4, now() + interval '2 hours', now() + interval '3 days', now())`,
      [user, ID, crypto.encrypt('legacy-at'), crypto.encrypt('legacy-rt')],
    );
    const client = new FeishuClient({ baseUrl: fake.url } as never);
    const base = await client.createNotesBase('legacy-at');
    await new FeishuNotesTargets(ds!).save(user, { appToken: base.appToken, tableId: base.tableId, tableUrl: base.url });
    fake.calls.length = 0;
  }

  const target = async (user = userA) => (await ds!.query('SELECT * FROM plugin_feishu_notes_targets WHERE user_id = $1', [user]))[0];
  const search = async (keyword: string) => {
    const user = { id: userA, language: 'zh', timezone: 'Asia/Shanghai', isTest: false } as never;
    const capability = provider.capabilities.find((c) => c.name === 'search_notes')!;
    return ctx.moduleRef.get(PluginRuntime).invokeCapability(user, provider, capability, { keyword });
  };
  const add = (text: string) => request(ctx.baseUrl).post(`/api/plugins/${ID}/actions`).set(auth(userA)).send({ action: 'add_note', text });

  it('老连接整条路：记、搜、用时续期、夜里续期、断开，全程不碰新接口', async () => {
    await insertLegacy(userA);
    expect((await detail()).appConnect).toBeNull();
    expect((await add('周末买蓝色雨伞')).status).toBe(200);
    expect(JSON.stringify(await search('蓝色雨伞'))).toContain('周末买蓝色雨伞');
    await expireAccess();
    expect(await tokenOf()).toMatch(/^u-/);
    await expireRefresh();
    await app.nightly();
    const refreshes = called('/open-apis/authen/v2/oauth/token');
    expect(refreshes).toHaveLength(2);
    expect(refreshes[0].body).toMatchObject({ client_id: 'cli_global', refresh_token: 'legacy-rt' });
    expect((await row()).app_id).toBeNull();
    await api('delete', `/${ID}/connection`, userA);
    expect(await row()).toBeUndefined();
    expect(fake.calls.filter((c) => c.path.startsWith('/oauth/'))).toHaveLength(0);
  });

  it('老连接失效后走两步，接着用原来那张表', async () => {
    await insertLegacy(userA);
    const old = await target();
    await expireAccess();
    fake.next.refresh = 'revoked';
    await expect(tokenOf()).rejects.toMatchObject({ name: 'ReauthRequiredError' });
    const body = await detail();
    expect(body.appConnect.notes).toHaveLength(4);
    expect(body.appConnect.uninstallNote).toBeNull();
    expect((await api('post', `/${ID}/connection/start`, userA)).body.message).toContain('更新到最新版本');
    expect(await start()).toMatchObject({ step: 1, totalSteps: 2 });
    fake.next.app = 'ok';
    await check();
    fake.next.auth = 'ok';
    expect((await check()).state).toBe('connected');
    expect((await row()).app_id).toMatch(/^cli_/);
    expect(await target()).toMatchObject({ app_token: old.app_token, table_id: old.table_id });
    expect(called('/open-apis/bitable/v1/apps')).toHaveLength(0);
  });

  it('原来那张表访问不到（换了账号）就新建', async () => {
    await insertLegacy(userA);
    await ds!.query(`UPDATE plugin_connections SET status = 'needs_reauth'`);
    await ds!.query(`UPDATE plugin_feishu_notes_targets SET app_token = 'basSomeoneElse'`);
    await start();
    fake.next.app = 'ok';
    await check();
    fake.next.auth = 'ok';
    expect((await check()).state).toBe('connected');
    expect((await target()).app_token).not.toBe('basSomeoneElse');
  });

  it('老连接断开以后走新办法', async () => {
    await insertLegacy(userA);
    await api('delete', `/${ID}/connection`, userA);
    expect((await detail()).appConnect.flow).toBeNull();
    expect(called('/oauth/v1/revoke')).toHaveLength(0);
  });

  it.each(['disconnect', 'uninstall', 'reset'] as const)('应用用不了、只剩编号时 %s 也删干净', async (how) => {
    await connect();
    await expireAccess();
    fake.next.refresh = 'gone';
    await expect(tokenOf()).rejects.toMatchObject({ name: 'ReauthRequiredError' });
    expect(await row()).toMatchObject({ app_secret_enc: null });
    expect((await detail()).appConnect.uninstallNote).toContain('自己去删');
    if (how === 'disconnect') await api('delete', `/${ID}/connection`, userA);
    if (how === 'uninstall') await api('delete', `/${ID}/installation`, userA);
    if (how === 'reset') await new TestAccountService({} as never, ds!, {} as never).clearPluginConnections(ds!.manager, userA);
    expect(await row()).toBeUndefined();
    expect(await flowRow()).toBeUndefined();
  });

  it('移出名单以后还能断开、卸载，删得干净', async () => {
    await connect();
    await connect(userB);
    allowed.splice(0, allowed.length);
    expect((await api('delete', `/${ID}/connection`, userA)).status).toBe(200);
    expect(called('/oauth/v1/revoke')).toHaveLength(1);
    expect((await api('delete', `/${ID}/installation`, userB)).status).toBe(200);
    expect(await ds!.query('SELECT 1 FROM plugin_connections')).toHaveLength(0);
  });

  it('链接过期后夜里清掉链接和设备码', async () => {
    await install(userA);
    await start();
    await ds!.query(`UPDATE plugin_app_flows SET link_expires_at = now() - interval '1 minute'`);
    await app.nightly();
    expect(await flowRow()).toMatchObject({ link: null, device_code_enc: null });
    expect(await check()).toMatchObject({ state: 'failed', reason: 'expired' });
  });

  it('换满 5 次停下以后，页面一直查也不再换', async () => {
    await install(userA);
    await start();
    fake.next.app = 'ok';
    await check();
    fake.next.auth = 'expired';
    for (let i = 0; i < 6; i++) await check();
    fake.calls.length = 0;
    for (let i = 0; i < 3; i++) expect(await check()).toMatchObject({ state: 'failed', reason: 'expired' });
    expect(fake.calls).toHaveLength(0);
    expect(await flowRow()).toMatchObject({ link: null, device_code_enc: null });
  });

  it('夜里续期：一个失败不影响后面的，日志只记个数和种类', async () => {
    await connect(userA);
    await connect(userB);
    await expireRefresh(userA, 1);
    await expireRefresh(userB, 2);
    await ds!.query(`UPDATE plugin_connections SET app_secret_enc = 'v1:AAAA' WHERE user_id = $1`, [userA]);
    logs.length = 0;
    await app.nightly();
    expect(logs.join('\n')).toMatch(/续了 1 个，失败 1 个/);
    assertNoSecrets();
  });

  it('夜里续期：快到期的续（新老都续），不该续的不动', async () => {
    await connect(userA);
    await insertLegacy(userB);
    await expireRefresh(userA, 3);
    fake.calls.length = 0;
    await app.nightly();
    expect(called('/oauth/v3/token')).toHaveLength(1);
    expect(called('/open-apis/authen/v2/oauth/token')).toHaveLength(1);
    expect(new Date((await row()).refresh_expires_at).getTime()).toBeGreaterThan(Date.now() + 6 * 86400_000);

    fake.calls.length = 0;
    await app.nightly(); // 刚续过，还剩 7 天
    await expireRefresh(userA, 5);
    await app.nightly();
    await expireRefresh(userA, 3);
    await ds!.query(`DELETE FROM plugin_installations WHERE user_id = $1`, [userA]);
    await app.nightly();
    await install(userA);
    await ds!.query(`UPDATE plugin_connections SET status = 'needs_reauth' WHERE user_id = $1`, [userA]);
    await app.nightly();
    expect(fake.calls).toHaveLength(0);
  });

  it('夜里续期：两个实例同时跑只续一次', async () => {
    await connect();
    await expireRefresh();
    fake.calls.length = 0;
    await Promise.all([app.nightly(), app.nightly()]);
    expect(called('/oauth/v3/token')).toHaveLength(1);
  });

  it('夜里续期：网络错、5xx 不清令牌，第二天再试；明确失效才标重新连接', async () => {
    await connect();
    await expireRefresh();
    const before = await row();
    fake.next.refresh = 'down';
    await app.nightly();
    expect(await row()).toMatchObject({ status: 'connected', refresh_token_enc: before.refresh_token_enc });
    fake.next.refresh = 'revoked';
    await app.nightly();
    expect(await row()).toMatchObject({ status: 'needs_reauth', refresh_token_enc: null });
    expect((await row()).app_secret_enc).toBeTruthy();
    assertNoSecrets();
  });

  it('没连完的 7 天后删掉', async () => {
    await install(userA);
    await install(userB);
    await start(userA);
    await start(userB);
    await ds!.query(`UPDATE plugin_app_flows SET created_at = now() - interval '8 days' WHERE user_id = $1`, [userA]);
    await app.nightly();
    expect(await flowRow(userA)).toBeUndefined();
    expect(await flowRow(userB)).toBeDefined();
  });
});
