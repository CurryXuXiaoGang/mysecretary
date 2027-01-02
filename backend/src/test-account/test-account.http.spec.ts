import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { analyticsOff } from '../analytics/testing/analytics-app';
import { setupApp } from '../app.setup';
import { CreditService } from '../billing/credit.service';
import { CreditTransaction } from '../billing/entities/credit-transaction.entity';
import { UserCredits } from '../billing/entities/user-credits.entity';
import { AccountPurgeService } from '../users/account-purge.service';
import { User } from '../users/entities/user.entity';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { TestAccountController } from './test-account.controller';
import { TestAccountOwners } from './test-account-owners';
import { TestAccountService } from './test-account.service';
import { NicknameSync } from '../session/nickname-sync';
import { LanguageSync } from '../session/language-sync';
import { testSession, sessionConfig, signToken, tokenFor as signFor, testLanguageSync, testNicknameSync } from '../testing/session';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

describe.skipIf(!ds)('测试账户：切换、资料标记、注销拒绝（真实登录守卫）', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let tokenFor: (id: string) => string;
  let ownerIds: string[] = [];
  const ownersStub = { includes: (id: string) => ownerIds.includes(String(id)), all: () => ownerIds };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TestAccountController, UsersController],
      providers: [
        TestAccountService,
        UsersService,
        analyticsOff(ds!),
        { provide: NicknameSync, useValue: testNicknameSync(ds!) },
        { provide: LanguageSync, useValue: testLanguageSync(ds!) },
        AccountPurgeService,
        CreditService,
        { provide: TestAccountOwners, useValue: ownersStub },
        { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
        { provide: DataSource, useValue: ds },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        { provide: getRepositoryToken(UserCredits), useValue: ds!.getRepository(UserCredits) },
        { provide: getRepositoryToken(CreditTransaction), useValue: ds!.getRepository(CreditTransaction) },
        {
          provide: APP_GUARD,
          inject: [Reflector],
          useFactory: (reflector: Reflector) => {
            const session = testSession(ds!);
            Object.assign(session, { testAccountOwners: ownersStub });
            return new JwtAuthGuard(reflector, session, sessionConfig());
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
    tokenFor = signFor;
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    ownerIds = [];
    await ds!.query(
      'TRUNCATE quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_app_flows, plugin_feishu_notes_targets, users RESTART IDENTITY CASCADE',
    );
  });

  async function seedUser(_who: string): Promise<string> {
    const rows = await ds!.query(
      `INSERT INTO users (nickname, timezone, language) VALUES ('我', 'America/New_York', 'en') RETURNING id`,
    );
    return String(rows[0].id);
  }
  const auth = (token?: string) => (token ? { Authorization: `Bearer ${token}` } : {});
  const post = (path: string, token?: string) => request(baseUrl).post(`/api${path}`).set(auth(token));
  const get = (path: string, token?: string) => request(baseUrl).get(`/api${path}`).set(auth(token));
  const asTest = (req: request.Test) => req.set('X-Test-Account', '1');
  const testAccounts = async () => (await ds!.query('SELECT * FROM users WHERE is_test = true')) as Array<Record<string, unknown>>;

  it('名单内用户切换成功：创建编号 0 的测试账户，赠初始点数，只返回资料、不发令牌', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];

    const res = await post('/test-account/switch', tokenFor(owner));

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeUndefined();
    expect(res.body.refreshToken).toBeUndefined();
    expect(res.body.user).toMatchObject({ id: '0', isTestAccount: true, nickname: '测试账户', needsOnboarding: false });
    const rows = await testAccounts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ nickname: '测试账户', status: 1, timezone: 'America/New_York', language: 'en' });
    const credits = await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', ['0']);
    expect(Number(credits[0].balance)).toBe(50_000);
  });

  const languageToken = (sub: string, language: 'zh' | 'en', rev: number) => signToken({ sub, language, language_rev: rev });
  const setLanguage = (id: string, language: string, rev: number) =>
    ds!.query('UPDATE users SET language = $2, language_rev = $3 WHERE id = $1', [id, language, rev]);

  it('首次创建的测试账户：语言和次数等于发起人的', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];

    const res = await post('/test-account/switch', languageToken(owner, 'en', 3));

    expect(res.body.user).toMatchObject({ id: '0', language: 'en', languageRev: 3 });
    expect((await testAccounts())[0]).toMatchObject({ language: 'en', language_rev: 3 });
  });

  it('切进已有的测试账户语言不跳：返回和库里都是主人的，次数可以变小', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];
    await post('/test-account/switch', tokenFor(owner));
    await setLanguage('0', 'zh', 9);

    const res = await post('/test-account/switch', languageToken(owner, 'en', 2));

    expect(res.body.user).toMatchObject({ id: '0', language: 'en', languageRev: 2 });
    expect((await testAccounts())[0]).toMatchObject({ language: 'en', language_rev: 2 });
  });

  it('旧版登录服务下切换：语言是主人的，languageRev 为 0', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];
    await setLanguage(owner, 'en', 2);

    const res = await post('/test-account/switch', tokenFor(owner));

    expect(res.body.user).toMatchObject({ language: 'en', languageRev: 0 });
  });

  it('带 X-Test-Account 头访问：按测试账户处理，资料里 isTestAccount 为真', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];
    await post('/test-account/switch', tokenFor(owner));

    const res = await asTest(get('/users/me', tokenFor(owner)));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: '0', isTestAccount: true, canUseTestAccount: false, nickname: '测试账户' });
  });

  it('名单外的人带 X-Test-Account 头：403，带专门的代码，其余字段和原来一样', async () => {
    const owner = await seedUser('owner');
    const stranger = await seedUser('stranger');
    ownerIds = [owner];
    await post('/test-account/switch', tokenFor(owner));

    const res = await asTest(get('/users/me', tokenFor(stranger)));

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ statusCode: 403, error: 'Forbidden', message: expect.any(String), code: 'test_account_forbidden' });
  });

  it('名单内但测试账户还没建过：带 X-Test-Account 头也是带代码的 403', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];

    const res = await asTest(get('/users/me', tokenFor(owner)));

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('test_account_forbidden');
  });

  it('再次切换复用同一个账户，里面的数据不动', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];
    const first = await post('/test-account/switch', tokenFor(owner));
    const testId = String((await testAccounts())[0].id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '你好')`, [testId]);

    const second = await post('/test-account/switch', tokenFor(owner));

    expect(second.status).toBe(200);
    expect(second.body.user.id).toBe(first.body.user.id);
    expect(await testAccounts()).toHaveLength(1);
    const n = await ds!.query('SELECT count(*)::int AS n FROM chat_messages WHERE user_id = $1', [testId]);
    expect(n[0].n).toBe(1);
  });

  it('两个名单内用户同时第一次切换：只创建一个测试账户，两个都成功', async () => {
    const a = await seedUser('a');
    const b = await seedUser('b');
    ownerIds = [a, b];

    const [ra, rb] = await Promise.all([post('/test-account/switch', tokenFor(a)), post('/test-account/switch', tokenFor(b))]);

    expect([ra.status, rb.status]).toEqual([200, 200]);
    expect(await testAccounts()).toHaveLength(1);
  });

  it('名单外的用户被拒绝：403，不创建测试账户', async () => {
    const stranger = await seedUser('stranger');
    ownerIds = ['999'];

    const res = await post('/test-account/switch', tokenFor(stranger));

    expect(res.status).toBe(403);
    expect(res.body.code).toBeUndefined();
    expect(await testAccounts()).toHaveLength(0);
  });

  it('名单没配或为空：所有人都是 403', async () => {
    const someone = await seedUser('someone');
    ownerIds = [];

    expect((await post('/test-account/switch', tokenFor(someone))).status).toBe(403);
  });

  it('已经在测试账户里不能再切换', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];
    await post('/test-account/switch', tokenFor(owner));

    expect((await asTest(post('/test-account/switch', tokenFor(owner)))).status).toBe(403);
  });

  it('不带令牌：401', async () => {
    expect((await post('/test-account/switch')).status).toBe(401);
  });

  it('名单内的普通用户 canUseTestAccount 为真，名单外为假，isTestAccount 都为假', async () => {
    const owner = await seedUser('owner');
    const stranger = await seedUser('stranger');
    ownerIds = [owner];

    const mine = await get('/users/me', tokenFor(owner));
    const theirs = await get('/users/me', tokenFor(stranger));

    expect(mine.body).toMatchObject({ isTestAccount: false, canUseTestAccount: true });
    expect(theirs.body).toMatchObject({ isTestAccount: false, canUseTestAccount: false });
  });

  it('在测试账户里调用 /test-account/reset：200，聊天清空，余额为 0 也能清，点数回到初始值', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];
    await post('/test-account/switch', tokenFor(owner));
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES (0, 1, '你好')`);
    await ds!.query("UPDATE user_credits SET balance = 0 WHERE user_id = '0'");

    const res = await asTest(post('/test-account/reset', tokenFor(owner)));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    const n = await ds!.query('SELECT count(*)::int AS n FROM chat_messages WHERE user_id = 0');
    expect(n[0].n).toBe(0);
    const balance = await ds!.query(`SELECT balance FROM user_credits WHERE user_id = '0'`);
    expect(Number(balance[0].balance)).toBe(50_000);
  });

  it('清空测试账户不改变语言和次数', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];
    await post('/test-account/switch', languageToken(owner, 'en', 3));

    const res = await asTest(post('/test-account/reset', languageToken(owner, 'en', 3)));

    expect(res.status).toBe(200);
    expect((await testAccounts())[0]).toMatchObject({ language: 'en', language_rev: 3 });
  });

  it('普通账户（包括名单内的用户）调用 reset：403，任何数据都不动', async () => {
    const owner = await seedUser('owner');
    ownerIds = [owner];
    await post('/test-account/switch', tokenFor(owner));
    const testId = String((await testAccounts())[0].id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '测试的'), ($2, 1, '我的')`, [testId, owner]);

    const res = await post('/test-account/reset', tokenFor(owner));

    expect(res.status).toBe(403);
    expect(res.body.code).toBeUndefined();
    const n = await ds!.query('SELECT user_id, count(*)::int AS n FROM chat_messages GROUP BY user_id ORDER BY user_id');
    expect(n.map((r: { n: number }) => r.n)).toEqual([1, 1]);
  });

  it('清空接口不带令牌：401', async () => {
    expect((await post('/test-account/reset')).status).toBe(401);
  });
});
