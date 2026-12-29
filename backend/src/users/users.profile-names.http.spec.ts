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

describe.skipIf(!ds)('昵称和秘书名字（真实登录守卫，线上同款 HTTP 配置）', () => {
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

  const seed = async (_who: string, nickname: string | null = '旧昵称') =>
    String(
      (await ds!.query(`INSERT INTO users (nickname) VALUES ($1) RETURNING id`, [nickname]))[0].id,
    );
  const headers = (id: string, language?: string) => ({ Authorization: `Bearer ${tokenFor(id)}`, ...(language ? { 'Accept-Language': language } : {}) });
  const patch = (id: string, body: object, language?: string) =>
    request(baseUrl).patch('/api/users/me/settings').set(headers(id, language)).send(body);
  const me = (id: string, language?: string) => request(baseUrl).get('/api/users/me').set(headers(id, language));
  const row = async (id: string) =>
    (await ds!.query('SELECT nickname, assistant_name, work_start_time FROM users WHERE id = $1', [id]))[0];

  it('更新昵称：去掉首尾空白后保存，其他字段不变', async () => {
    const id = await seed('a@example.com');
    const res = await patch(id, { nickname: '  小明 ' });
    expect(res.status).toBe(200);
    expect(res.body.user.nickname).toBe('小明');
    expect(await row(id)).toMatchObject({ nickname: '小明', assistant_name: null, work_start_time: '09:00:00' });
  });

  it('昵称不合格：400，同一个请求里的其他字段也不修改', async () => {
    const id = await seed('a@example.com');
    const res = await patch(id, { nickname: '   ', workStartTime: '10:00' });
    expect(res.status).toBe(400);
    expect(await row(id)).toMatchObject({ nickname: '旧昵称', work_start_time: '09:00:00' });
  });

  it.each([['21 个字符', 'x'.repeat(21)], ['含换行', '小\n明'], ['null', null]])('昵称 %s 被拒绝，昵称不变', async (_label, nickname) => {
    const id = await seed('a@example.com');
    expect((await patch(id, { nickname })).status).toBe(400);
    expect((await row(id)).nickname).toBe('旧昵称');
  });

  it('更新秘书名字', async () => {
    const id = await seed('a@example.com');
    const res = await patch(id, { assistantName: '阿福' });
    expect(res.status).toBe(200);
    expect(res.body.user.assistantName).toBe('阿福');
    expect((await row(id)).assistant_name).toBe('阿福');
  });

  it.each([['空字符串', ''], ['只有空白', '  ']])('秘书名字 %s 被拒绝，名字不变', async (_label, assistantName) => {
    const id = await seed('a@example.com');
    await patch(id, { assistantName: '阿福' });
    expect((await patch(id, { assistantName })).status).toBe(400);
    expect((await row(id)).assistant_name).toBe('阿福');
  });

  it('不合格的报错跟随 Accept-Language', async () => {
    const id = await seed('a@example.com');
    const res = await patch(id, { nickname: '' }, 'en');
    expect(JSON.stringify(res.body.message)).toContain('Names must be 1 to 20 characters');
  });

  it('不同用户可以用同一个昵称', async () => {
    const a = await seed('a@example.com');
    const b = await seed('b@example.com');
    expect((await patch(a, { nickname: '小明' })).status).toBe(200);
    expect((await patch(b, { nickname: '小明' })).status).toBe(200);
  });

  it('没设置过秘书名字：按请求语言返回默认名', async () => {
    const id = await seed('a@example.com');
    expect((await me(id, 'zh')).body.assistantName).toBe('小白');
    expect((await me(id, 'en')).body.assistantName).toBe('Xiaobai');
  });

  it('设置过的秘书名字不随语言变化', async () => {
    const id = await seed('a@example.com');
    await patch(id, { assistantName: '阿福' });
    expect((await me(id, 'zh')).body.assistantName).toBe('阿福');
    expect((await me(id, 'en')).body.assistantName).toBe('阿福');
  });

  it('没选过头像：两个字段都是 null', async () => {
    const id = await seed('a@example.com');
    expect((await me(id)).body).toMatchObject({ assistantAvatar: null, userAvatar: null });
  });

  it('头像写入后能读出，只改一个不影响另一个', async () => {
    const id = await seed('a@example.com');
    const res = await patch(id, { assistantAvatar: 'icon_laptop', userAvatar: 'owner_12' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ assistantAvatar: 'icon_laptop', userAvatar: 'owner_12' });
    await patch(id, { assistantAvatar: 'brand' });
    expect((await me(id)).body).toMatchObject({ assistantAvatar: 'brand', userAvatar: 'owner_12', avatarUrl: null });
  });

  it.each([
    ['assistantAvatar', 'abc'],
    ['assistantAvatar', null],
    ['assistantAvatar', 'owner_1'],
    ['userAvatar', 'abc'],
    ['userAvatar', null],
    ['userAvatar', 'suit_1'],
  ])('%s = %s：400，同一个请求里的其他字段也不修改', async (field, value) => {
    const id = await seed('a@example.com');
    await patch(id, { assistantAvatar: 'line_1', userAvatar: 'owner_2' });
    expect((await patch(id, { [field]: value, workStartTime: '10:00' })).status).toBe(400);
    expect((await me(id)).body).toMatchObject({ assistantAvatar: 'line_1', userAvatar: 'owner_2', workStartTime: '09:00:00' });
  });

  it('老账号的昵称是 null，注册时填的昵称原样返回', async () => {
    const old = await seed('old@example.com', null);
    const fresh = await seed('new@example.com', '小明');
    expect((await me(old)).body.nickname).toBeNull();
    expect((await me(fresh)).body.nickname).toBe('小明');
  });

  it('保存设置的响应和 GET /users/me 字段一致，不带邮箱和密码哈希', async () => {
    const id = await seed('a@example.com');
    const res = await patch(id, { workStartTime: '10:00' });
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual((await me(id)).body);
    expect(res.body.user).not.toHaveProperty('email');
  });

  it('返回 21 个字段，且没有邮箱和密码哈希', async () => {
    const id = await seed('a@example.com');
    const body = (await me(id)).body;
    expect(Object.keys(body).sort()).toEqual(
      [
        'id', 'nickname', 'avatarUrl', 'timezone', 'language', 'assistantName', 'voiceReplyEnabled', 'nightSummaryTime',
        'morningGreetingTime', 'sleepStartTime', 'sleepEndTime', 'workStartTime', 'workEndTime', 'createdAt',
        'isTestAccount', 'canUseTestAccount', 'assistantAvatar', 'userAvatar', 'needsOnboarding', 'usageStats',
        'languageRev',
      ].sort(),
    );
  });

  it('引导页保存带 onboardingCompleted 后不再要求基础设置；只同步时区不算完成', async () => {
    const id = await seed('a@example.com');
    await patch(id, { timezone: 'Europe/London' });
    expect((await me(id)).body.needsOnboarding).toBe(true);

    await patch(id, { onboardingCompleted: true });
    expect((await me(id)).body.needsOnboarding).toBe(false);
  });
});
