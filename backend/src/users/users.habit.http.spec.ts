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
import { UsersService } from './users.service';
import { AccountPurgeService } from './account-purge.service';
import { PURGE_ENTITIES } from './testing/purge-entities';
import { NicknameSync } from '../session/nickname-sync';
import { testGuardProvider, tokenFor as signFor, testLanguageSync, testNicknameSync } from '../testing/session';
import { LanguageSync } from '../session/language-sync';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

describe.skipIf(!ds)('GET/DELETE /users/me/habit（真实登录守卫，线上同款 HTTP 配置）', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let tokenFor: (id: string) => string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        UsersService,
        analyticsOff(ds!),
        { provide: NicknameSync, useValue: testNicknameSync(ds!) },
        { provide: LanguageSync, useValue: testLanguageSync(ds!) },
        AccountPurgeService,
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
    tokenFor = signFor;
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE users RESTART IDENTITY CASCADE');
  });

  const seed = async (email: string, habit: string | null) =>
    String((await ds!.query(`INSERT INTO users (user_prompt_habit) VALUES ($1) RETURNING id`, [habit]))[0].id);
  const auth = (id: string) => ({ Authorization: `Bearer ${tokenFor(id)}` });
  const habitInDb = async (id: string) => (await ds!.query('SELECT user_prompt_habit AS h FROM users WHERE id = $1', [id]))[0].h;

  it('查看：返回助手记住的习惯全文', async () => {
    const id = await seed('a@example.com', '喜欢早上开会\n不吃辣');
    const res = await request(baseUrl).get('/api/users/me/habit').set(auth(id));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ habit: '喜欢早上开会\n不吃辣' });
  });

  it('查看：没有习惯文字时返回空字符串', async () => {
    const id = await seed('a@example.com', null);
    const res = await request(baseUrl).get('/api/users/me/habit').set(auth(id));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ habit: '' });
  });

  it('清除：库里置空，随后查看为空', async () => {
    const id = await seed('a@example.com', '喜欢早上开会');

    const res = await request(baseUrl).delete('/api/users/me/habit').set(auth(id));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(await habitInDb(id)).toBeNull();
    expect((await request(baseUrl).get('/api/users/me/habit').set(auth(id))).body).toEqual({ habit: '' });
  });

  it('清除之后助手可以重新记住：新的习惯只包含清除之后的内容', async () => {
    const id = await seed('a@example.com', '旧习惯');
    await request(baseUrl).delete('/api/users/me/habit').set(auth(id));

    await app.get(UsersService).appendPromptHabit(id, '新习惯');

    expect((await request(baseUrl).get('/api/users/me/habit').set(auth(id))).body).toEqual({ habit: '新习惯' });
  });

  it('重复清除没有副作用，也不报错', async () => {
    const id = await seed('a@example.com', null);
    const first = await request(baseUrl).delete('/api/users/me/habit').set(auth(id));
    const second = await request(baseUrl).delete('/api/users/me/habit').set(auth(id));
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(second.body).toEqual({ success: true });
  });

  it('只能看到和清除自己的：清除不影响别的用户，也看不到别人的内容', async () => {
    const a = await seed('a@example.com', 'A 的习惯');
    const b = await seed('b@example.com', 'B 的习惯');

    expect((await request(baseUrl).get('/api/users/me/habit').set(auth(a))).body).toEqual({ habit: 'A 的习惯' });
    await request(baseUrl).delete('/api/users/me/habit').set(auth(a));

    expect(await habitInDb(a)).toBeNull();
    expect(await habitInDb(b)).toBe('B 的习惯');
  });

  it('未登录：两个接口都返回 401，且不清除任何数据', async () => {
    const id = await seed('a@example.com', '喜欢早上开会');

    expect((await request(baseUrl).get('/api/users/me/habit')).status).toBe(401);
    expect((await request(baseUrl).delete('/api/users/me/habit')).status).toBe(401);

    expect(await habitInDb(id)).toBe('喜欢早上开会');
  });

  it('GET /users/me 的返回里仍然没有习惯文字（它是内部字段，单独走 /users/me/habit）', async () => {
    const id = await seed('a@example.com', '喜欢早上开会');
    const res = await request(baseUrl).get('/api/users/me').set(auth(id));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('喜欢早上开会');
  });
});
