import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { analyticsOff } from '../analytics/testing/analytics-app';
import { setupApp } from '../app.setup';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { AccountEventsController } from './account-events.controller';
import { TokenVerifier } from '../session/token-verifier';
import { UsersService } from './users.service';
import { AccountPurgeService } from './account-purge.service';
import { PURGE_ENTITIES } from './testing/purge-entities';
import { NicknameSync } from '../session/nickname-sync';
import { testGuardProvider, tokenFor as signFor, sessionConfig, jwks, signToken, newKeyPair, testLanguageSync, testNicknameSync } from '../testing/session';
import { LanguageSync } from '../session/language-sync';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

describe.skipIf(!ds)('POST /internal/account-events（线上同款 HTTP 配置）', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let purge: AccountPurgeService;
  let tokenFor: (id: string) => string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController, AccountEventsController],
      providers: [
        UsersService,
        analyticsOff(ds!),
        { provide: NicknameSync, useValue: testNicknameSync(ds!) },
        { provide: LanguageSync, useValue: testLanguageSync(ds!) },
        AccountPurgeService,
        { provide: TokenVerifier, useFactory: () => new TokenVerifier(sessionConfig(), jwks) },
        { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
        { provide: DataSource, useValue: ds },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        testGuardProvider(ds!),
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
    purge = moduleRef.get(AccountPurgeService);
    tokenFor = signFor;
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_feishu_notes_targets, users RESTART IDENTITY CASCADE');
  });

  async function seed(email: string): Promise<string> {
    const rows = await ds!.query(`INSERT INTO users (nickname, assistant_name, user_prompt_habit) VALUES ('昵称', '阿福', '习惯') RETURNING id`);
    const id = String(rows[0].id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '你好')`, [id]);
    await ds!.query(`INSERT INTO tasks (user_id, level, title, period_start, period_end, source) VALUES ($1, 4, '任务', '2026-12-03', '2026-12-03', 1)`, [id]);
    await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id, installed_at) VALUES ($1, 'ai-news', now())`, [id]);
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status, claimed_at) VALUES ($1, '2026-12-20', 'ready', now())`,
      [id],
    );
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES ($1, 'feishu-notes', 'connected', now())`,
      [id],
    );
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ($2, $1, 'feishu-notes', 'cv', now(), now() + interval '10 minutes')`,
      [id, `state-${id}`],
    );
    await ds!.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url) VALUES ($1, 'tok', 'tid', 'https://example.com')`,
      [id],
    );
    return id;
  }
  const messages = async (id: string) => Number((await ds!.query('SELECT count(*)::int AS n FROM chat_messages WHERE user_id = $1', [id]))[0].n);
  const pluginInstalls = async (id: string) =>
    Number((await ds!.query('SELECT count(*)::int AS n FROM plugin_installations WHERE user_id = $1', [id]))[0].n);
  const pluginDigests = async (id: string) =>
    Number((await ds!.query('SELECT count(*)::int AS n FROM plugin_ai_news_digests WHERE user_id = $1', [id]))[0].n);
  const eventToken = (userId: string, opts: Parameters<typeof signToken>[1] = {}, claims: Record<string, unknown> = {}) =>
    signToken({ sub: userId, type: 'account.deleted', jti: 'evt-1', ...claims }, { audience: 'mysecretary-events', expiresIn: 300, ...opts });
  const notify = (token?: string) =>
    request(baseUrl).post('/api/internal/account-events').set(token ? { Authorization: `Bearer ${token}` } : {});
  const me = (token: string) => request(baseUrl).get('/api/users/me').set({ Authorization: `Bearer ${token}` });
  const userRow = async (id: string) => (await ds!.query('SELECT status, nickname, assistant_name, user_prompt_habit FROM users WHERE id = $1', [id]))[0];

  it('收到通知：个人数据被清除，账号变成已注销，没过期的旧令牌立即失效', async () => {
    const id = await seed('a@example.com');
    const token = tokenFor(id);
    expect((await me(token)).status).toBe(200);

    expect((await notify(eventToken(id))).status).toBe(200);

    expect(await messages(id)).toBe(0);
    expect(await pluginInstalls(id)).toBe(0);
    expect(await pluginDigests(id)).toBe(0);
    expect(await userRow(id)).toEqual({ status: 2, nickname: null, assistant_name: null, user_prompt_habit: null });
    expect((await me(token)).status).toBe(401);
  });

  it('同一事件重复到达仍返回 200', async () => {
    const id = await seed('a@example.com');

    expect((await notify(eventToken(id))).status).toBe(200);
    expect((await notify(eventToken(id))).status).toBe(200);
  });

  it('只清除事件里的那个用户', async () => {
    const a = await seed('a@example.com');
    const b = await seed('b@example.com');

    await notify(eventToken(a));

    expect(await messages(b)).toBe(1);
    expect((await userRow(b)).status).toBe(1);
  });

  it('没进过秘书的编号：记下已注销，之后带它的访问令牌得到 401、不建资料', async () => {
    expect((await notify(eventToken('4242'))).status).toBe(200);

    expect((await me(tokenFor('4242'))).status).toBe(401);
    expect((await userRow('4242')).nickname).toBeNull();
  });

  it('不带令牌、用户访问令牌、别人签的、过期的、类型不对、缺事件编号：401，什么都不清除', async () => {
    const id = await seed('a@example.com');

    for (const token of [
      undefined,
      tokenFor(id),
      eventToken(id, { privatePem: newKeyPair().privatePem }),
      eventToken(id, { expiresIn: -60 }),
      eventToken(id, {}, { type: 'something.else' }),
      eventToken(id, {}, { jti: undefined }),
    ]) {
      expect((await notify(token)).status).toBe(401);
    }

    expect(await messages(id)).toBe(1);
    expect((await userRow(id)).status).toBe(1);
  });

  it('事件令牌不能访问普通接口', async () => {
    const id = await seed('a@example.com');

    expect((await me(eventToken(id))).status).toBe(401);
  });

  it('站长后台的取数令牌：普通接口和注销通知接口都不认', async () => {
    const id = await seed('a@example.com');
    const owner = signToken({ sub: id, type: 'owner.query' }, { audience: 'mysecretary-owner', expiresIn: 60 });

    expect((await me(owner)).status).toBe(401);
    expect((await notify(owner)).status).toBe(401);
    expect(await messages(id)).toBe(1);
  });

  it('清除失败时返回错误，数据保持原样，登录服务重试可以成功', async () => {
    const id = await seed('a@example.com');
    vi.spyOn(purge, 'purgeUser').mockRejectedValueOnce(new Error('db down'));

    expect((await notify(eventToken(id))).status).toBe(500);
    expect(await messages(id)).toBe(1);

    expect((await notify(eventToken(id))).status).toBe(200);
    expect(await messages(id)).toBe(0);
  });

  it('连接记录、OAuth state 和飞书表位置被清除，其他用户的不动', async () => {
    const a = await seed('a@example.com');
    const b = await seed('b@example.com');
    const n = (table: string, id: string) =>
      ds!.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [id]).then((r: { n: number }[]) => r[0].n);

    await notify(eventToken(a));

    for (const table of ['plugin_connections', 'plugin_oauth_states', 'plugin_feishu_notes_targets']) {
      expect(await n(table, a)).toBe(0);
      expect(await n(table, b)).toBe(1);
    }
  });

  it('旧的注销接口不存在了', async () => {
    const id = await seed('a@example.com');

    const res = await request(baseUrl).delete('/api/users/me').set({ Authorization: `Bearer ${tokenFor(id)}` });

    expect(res.status).toBe(404);
  });
});
