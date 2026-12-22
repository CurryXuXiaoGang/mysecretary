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
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AccountPurgeService } from './account-purge.service';
import { PURGE_ENTITIES } from './testing/purge-entities';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

describe.skipIf(!ds)('DELETE /users/me（真实登录守卫，线上同款 HTTP 配置）', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let purge: AccountPurgeService;
  let tokenFor: (id: string) => string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({})],
      controllers: [UsersController],
      providers: [
        UsersService,
        AccountPurgeService,
        { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
        { provide: DataSource, useValue: ds },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
    purge = moduleRef.get(AccountPurgeService);
    const jwt = moduleRef.get(JwtService);
    tokenFor = (id) => jwt.sign({ sub: id }, { secret: 'default-secret' });
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE auth_verification_codes, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_feishu_notes_targets, users RESTART IDENTITY CASCADE');
  });

  async function seed(email: string): Promise<string> {
    const rows = await ds!.query(`INSERT INTO users (email, password_hash, nickname, assistant_name, user_prompt_habit) VALUES ($1, 'h', '昵称', '阿福', '习惯') RETURNING id`, [email]);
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
  const del = (token?: string) => request(baseUrl).delete('/api/users/me').set(token ? { Authorization: `Bearer ${token}` } : {});

  it('注销成功：返回新的提示，个人数据被清除，账号变成已注销', async () => {
    const id = await seed('a@example.com');

    const res = await del(tokenFor(id));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, message: '账户已注销，个人数据已清除' });
    expect(await messages(id)).toBe(0);
    const user = (await ds!.query('SELECT status, email, nickname, assistant_name, user_prompt_habit FROM users WHERE id = $1', [id]))[0];
    expect(user).toEqual({ status: 2, email: null, nickname: null, assistant_name: null, user_prompt_habit: null });
  });

  it('注销之后同一个令牌立即失效', async () => {
    const id = await seed('a@example.com');
    const token = tokenFor(id);
    expect((await request(baseUrl).get('/api/users/me').set({ Authorization: `Bearer ${token}` })).status).toBe(200);

    await del(token);

    expect((await request(baseUrl).get('/api/users/me').set({ Authorization: `Bearer ${token}` })).status).toBe(401);
  });

  it('不带令牌：401，什么都不清除', async () => {
    const id = await seed('a@example.com');

    expect((await del()).status).toBe(401);

    expect(await messages(id)).toBe(1);
    expect((await ds!.query('SELECT status FROM users WHERE id = $1', [id]))[0].status).toBe(1);
  });

  it('只清除自己的数据，不影响别的用户', async () => {
    const a = await seed('a@example.com');
    const b = await seed('b@example.com');

    await del(tokenFor(a));

    expect(await messages(b)).toBe(1);
    expect((await ds!.query('SELECT status, email FROM users WHERE id = $1', [b]))[0]).toEqual({ status: 1, email: 'b@example.com' });
  });

  it('清除失败时返回错误，账号和数据保持原样，令牌仍然有效，可以重试', async () => {
    const id = await seed('a@example.com');
    const token = tokenFor(id);
    vi.spyOn(purge, 'purgeUser').mockRejectedValueOnce(new Error('db down'));

    const failed = await del(token);

    expect(failed.status).toBe(500);
    expect(await messages(id)).toBe(1);
    expect((await request(baseUrl).get('/api/users/me').set({ Authorization: `Bearer ${token}` })).status).toBe(200);

    expect((await del(token)).status).toBe(200);
    expect(await messages(id)).toBe(0);
  });

  it('注销成功：插件安装记录和每日AI新闻生成记录被清除', async () => {
    const id = await seed('a@example.com');

    const res = await del(tokenFor(id));

    expect(res.status).toBe(200);
    expect(await pluginInstalls(id)).toBe(0);
    expect(await pluginDigests(id)).toBe(0);
  });

  it('注销成功：连接记录、OAuth state 和飞书表位置被清除，其他用户的不动', async () => {
    const a = await seed('a@example.com');
    const b = await seed('b@example.com');
    const conns = (id: string) =>
      ds!.query('SELECT count(*)::int AS n FROM plugin_connections WHERE user_id = $1', [id])
        .then((r: { n: number }[]) => r[0].n);
    const states = (id: string) =>
      ds!.query('SELECT count(*)::int AS n FROM plugin_oauth_states WHERE user_id = $1', [id])
        .then((r: { n: number }[]) => r[0].n);
    const targets = (id: string) =>
      ds!.query('SELECT count(*)::int AS n FROM plugin_feishu_notes_targets WHERE user_id = $1', [id])
        .then((r: { n: number }[]) => r[0].n);

    const res = await del(tokenFor(a));
    expect(res.status).toBe(200);

    expect(await conns(a)).toBe(0);
    expect(await states(a)).toBe(0);
    expect(await targets(a)).toBe(0);

    // B 的数据不受影响
    expect(await conns(b)).toBe(1);
    expect(await states(b)).toBe(1);
    expect(await targets(b)).toBe(1);
  });
});
