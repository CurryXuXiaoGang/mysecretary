import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { setupApp } from '../app.setup';
import { AuthService } from '../auth/auth.service';
import { CreditService } from '../billing/credit.service';
import { CreditTransaction } from '../billing/entities/credit-transaction.entity';
import { UserCredits } from '../billing/entities/user-credits.entity';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AccountPurgeService } from '../users/account-purge.service';
import { User } from '../users/entities/user.entity';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { TestAccountController } from './test-account.controller';
import { TestAccountOwners } from './test-account-owners';
import { TestAccountService } from './test-account.service';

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
      imports: [JwtModule.register({})],
      controllers: [TestAccountController, UsersController],
      providers: [
        TestAccountService,
        UsersService,
        AccountPurgeService,
        CreditService,
        { provide: TestAccountOwners, useValue: ownersStub },
        {
          provide: AuthService,
          inject: [JwtService],
          useFactory: (jwt: JwtService) => ({
            generateTokens: (u: { id: string }) => ({
              accessToken: jwt.sign({ sub: u.id }, { secret: 'default-secret', expiresIn: '2h' }),
              refreshToken: jwt.sign({ sub: u.id }, { secret: 'default-secret', expiresIn: '30d' }),
            }),
          }),
        },
        { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
        { provide: DataSource, useValue: ds },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        { provide: getRepositoryToken(UserCredits), useValue: ds!.getRepository(UserCredits) },
        { provide: getRepositoryToken(CreditTransaction), useValue: ds!.getRepository(CreditTransaction) },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
    const jwt = moduleRef.get(JwtService);
    tokenFor = (id) => jwt.sign({ sub: id }, { secret: 'default-secret' });
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    ownerIds = [];
    await ds!.query(
      'TRUNCATE auth_verification_codes, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_feishu_notes_targets, users RESTART IDENTITY CASCADE',
    );
  });

  async function seedUser(email: string): Promise<string> {
    const rows = await ds!.query(
      `INSERT INTO users (email, password_hash, nickname, timezone, language) VALUES ($1, 'h', '我', 'America/New_York', 'en') RETURNING id`,
      [email],
    );
    return String(rows[0].id);
  }
  const auth = (token?: string) => (token ? { Authorization: `Bearer ${token}` } : {});
  const post = (path: string, token?: string) => request(baseUrl).post(`/api${path}`).set(auth(token));
  const get = (path: string, token?: string) => request(baseUrl).get(`/api${path}`).set(auth(token));
  const del = (path: string, token?: string) => request(baseUrl).delete(`/api${path}`).set(auth(token));
  const testAccounts = async () => (await ds!.query('SELECT * FROM users WHERE is_test = true')) as Array<Record<string, unknown>>;

  it('名单内用户切换成功：创建没有邮箱和密码的测试账户，赠初始点数，返回它的令牌和资料', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];

    const res = await post('/test-account/switch', tokenFor(owner));

    expect(res.status).toBe(200);
    expect(res.body.isNew).toBe(false);
    expect(typeof res.body.accessToken).toBe('string');
    expect(typeof res.body.refreshToken).toBe('string');
    expect(res.body.user).toMatchObject({ isTestAccount: true, nickname: '测试账户' });
    expect(res.body.user.assistantAvatar).toBeNull();
    expect(res.body.user.userAvatar).toBeNull();
    const rows = await testAccounts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: null, password_hash: null, nickname: '测试账户', status: 1, timezone: 'America/New_York', language: 'en' });
    const credits = await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [String(rows[0].id)]);
    expect(Number(credits[0].balance)).toBe(50_000);
  });

  it('切换得到的令牌能访问接口，资料里 isTestAccount 为真、canUseTestAccount 为假', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    const { body } = await post('/test-account/switch', tokenFor(owner));

    const me = await get('/users/me', body.accessToken);

    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ isTestAccount: true, canUseTestAccount: false, nickname: '测试账户' });
  });

  it('再次切换复用同一个账户，里面的数据不动', async () => {
    const owner = await seedUser('owner@example.com');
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
    const a = await seedUser('a@example.com');
    const b = await seedUser('b@example.com');
    ownerIds = [a, b];

    const [ra, rb] = await Promise.all([post('/test-account/switch', tokenFor(a)), post('/test-account/switch', tokenFor(b))]);

    expect([ra.status, rb.status]).toEqual([200, 200]);
    expect(await testAccounts()).toHaveLength(1);
  });

  it('名单外的用户被拒绝：403，不创建测试账户，响应里没有令牌', async () => {
    const stranger = await seedUser('stranger@example.com');
    ownerIds = ['999'];

    const res = await post('/test-account/switch', tokenFor(stranger));

    expect(res.status).toBe(403);
    expect(res.body.accessToken).toBeUndefined();
    expect(await testAccounts()).toHaveLength(0);
  });

  it('名单没配或为空：所有人都是 403', async () => {
    const someone = await seedUser('someone@example.com');
    ownerIds = [];

    expect((await post('/test-account/switch', tokenFor(someone))).status).toBe(403);
  });

  it('测试账户自己的令牌不能再切换', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    const { body } = await post('/test-account/switch', tokenFor(owner));
    ownerIds = [owner, String(body.user.id)];

    expect((await post('/test-account/switch', body.accessToken)).status).toBe(403);
  });

  it('不带令牌：401', async () => {
    expect((await post('/test-account/switch')).status).toBe(401);
  });

  it('名单内的普通用户 canUseTestAccount 为真，名单外为假，isTestAccount 都为假', async () => {
    const owner = await seedUser('owner@example.com');
    const stranger = await seedUser('stranger@example.com');
    ownerIds = [owner];

    const mine = await get('/users/me', tokenFor(owner));
    const theirs = await get('/users/me', tokenFor(stranger));

    expect(mine.body).toMatchObject({ isTestAccount: false, canUseTestAccount: true });
    expect(theirs.body).toMatchObject({ isTestAccount: false, canUseTestAccount: false });
  });

  it('测试账户不能注销：DELETE /users/me 返回 403，账户仍然正常', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    const { body } = await post('/test-account/switch', tokenFor(owner));

    const res = await del('/users/me', body.accessToken);

    expect(res.status).toBe(403);
    expect((await testAccounts())[0]).toMatchObject({ status: 1 });
  });

  it('测试账户调用 /test-account/reset：200，聊天清空，余额为 0 也能清，点数回到初始值', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    const { body } = await post('/test-account/switch', tokenFor(owner));
    const testId = String(body.user.id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '你好')`, [testId]);
    await ds!.query('UPDATE user_credits SET balance = 0 WHERE user_id = $1', [testId]);

    const res = await post('/test-account/reset', body.accessToken);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    const n = await ds!.query('SELECT count(*)::int AS n FROM chat_messages WHERE user_id = $1', [testId]);
    expect(n[0].n).toBe(0);
    const balance = await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [testId]);
    expect(Number(balance[0].balance)).toBe(50_000);
  });

  it('普通账户（包括名单内的用户）调用 reset：403，任何数据都不动', async () => {
    const owner = await seedUser('owner@example.com');
    ownerIds = [owner];
    await post('/test-account/switch', tokenFor(owner));
    const testId = String((await testAccounts())[0].id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '测试的'), ($2, 1, '我的')`, [testId, owner]);

    const res = await post('/test-account/reset', tokenFor(owner));

    expect(res.status).toBe(403);
    const n = await ds!.query('SELECT user_id, count(*)::int AS n FROM chat_messages GROUP BY user_id ORDER BY user_id');
    expect(n.map((r: { n: number }) => r.n)).toEqual([1, 1]);
  });

  it('清空接口不带令牌：401', async () => {
    expect((await post('/test-account/reset')).status).toBe(401);
  });
});
