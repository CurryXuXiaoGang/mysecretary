import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { analyticsOff } from '../analytics/testing/analytics-app';
import { setupApp } from '../app.setup';
import { NicknameFetch, NicknameSync } from '../session/nickname-sync';
import { PUBLIC_URL, signToken, testGuardProvider, testLanguageSync, testNicknameSync } from '../testing/session';
import { LanguageSync } from '../session/language-sync';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User]);

describe.skipIf(!ds)('PATCH /users/me/settings 改昵称以账号为准', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  // 假的登录服务：每条用例换实现
  const fetcher = vi.fn<NicknameFetch>();
  const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
  const ok = (nickname: string, nicknameRev: number) => reply(200, { applied: true, nickname, nicknameRev });

  beforeAll(async () => {
    const nicknames = testNicknameSync(ds!, fetcher);
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        UsersService,
        analyticsOff(ds!),
        { provide: NicknameSync, useValue: nicknames },
        { provide: LanguageSync, useValue: testLanguageSync(ds!) },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        testGuardProvider(ds!, { nicknames, owners: ['7'] }),
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });

  const users = () => ds!.getRepository(User);
  const row = async (id = '7') => {
    const u = await users().findOneByOrFail({ id });
    return { nickname: u.nickname, nicknameRev: u.nicknameRev, workStartTime: u.workStartTime };
  };
  beforeEach(async () => {
    fetcher.mockReset();
    await ds!.query('TRUNCATE users CASCADE');
    await users().save(users().create({ id: '7', nickname: '小明', nicknameRev: 1 }));
    await users().save(users().create({ id: '0', isTest: true, nickname: '测试账户' }));
  });

  const account = () => signToken({ sub: '7', nickname: '小明', nickname_rev: 1 });
  const legacy = () => signToken({ sub: '7', nickname: '小明' });
  const patch = (body: object, token = account(), headers: Record<string, string> = {}) =>
    request(baseUrl).patch('/api/users/me/settings').set({ Authorization: `Bearer ${token}`, ...headers }).send(body);
  const unchanged = { nickname: '小明', nicknameRev: 1, workStartTime: '09:00:00' };

  it('两边一起改：发本人令牌，按返回值保存，其他字段照常', async () => {
    fetcher.mockImplementation(ok('小红', 2));
    const token = account();
    const res = await patch({ nickname: ' 小红 ', workStartTime: '10:00' }, token);
    expect(res.status).toBe(200);
    expect(res.body.user.nickname).toBe('小红');
    expect(await row()).toEqual({ nickname: '小红', nicknameRev: 2, workStartTime: '10:00:00' });
    const [, init] = fetcher.mock.calls[0];
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${token}` });
    expect(JSON.parse(String(init.body))).toEqual({ nickname: '小红' });
  });

  it('返回的次数不比库里大：不存昵称，仍算成功，其他字段照常', async () => {
    fetcher.mockImplementation(async () => {
      await ds!.query(`UPDATE users SET nickname = '更新的', nickname_rev = 3 WHERE id = 7`);
      return ok('小红', 2)();
    });
    const res = await patch({ nickname: '小红', workStartTime: '10:00' });
    expect(res.status).toBe(200);
    expect(res.body.user.nickname).toBe('更新的');
    expect(await row()).toEqual({ nickname: '更新的', nicknameRev: 3, workStartTime: '10:00:00' });
  });

  it('改完之后旧令牌访问不让昵称回退', async () => {
    fetcher.mockImplementation(ok('小红', 2));
    await patch({ nickname: '小红' });
    const res = await request(baseUrl).get('/api/users/me').set({ Authorization: `Bearer ${account()}` });
    expect(res.body.nickname).toBe('小红');
  });

  it('网页用 Cookie：用 Cookie 里的令牌以 Bearer 发给登录服务', async () => {
    fetcher.mockImplementation(ok('小红', 2));
    const token = account();
    const res = await request(baseUrl).patch('/api/users/me/settings')
      .set({ Cookie: `cx_access=${token}`, Origin: PUBLIC_URL }).send({ nickname: '小红' });
    expect(res.status).toBe(200);
    expect(fetcher.mock.calls[0][1].headers).toMatchObject({ Authorization: `Bearer ${token}` });
  });

  it('登录服务超时：503，秘书里昵称和同一请求的其他字段都不变', async () => {
    fetcher.mockImplementation(
      (_url, init) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))),
    );
    const res = await patch({ nickname: '小红', workStartTime: '10:00' });
    expect(res.status).toBe(503);
    expect(res.body.message).toBe('昵称暂时保存不了，请稍后重试');
    expect(await row()).toEqual(unchanged);
  });

  it.each([401, 429, 500])('登录服务返回 %i：503，什么都不改', async (status) => {
    fetcher.mockImplementation(reply(status, {}));
    const res = await patch({ nickname: '小红', workStartTime: '10:00' }, account(), { 'Accept-Language': 'en' });
    expect(res.status).toBe(503);
    expect(res.body.message).toBe("Couldn't save your nickname. Please try again later.");
    expect(await row()).toEqual(unchanged);
  });

  it('登录服务返回 400：原样返回，什么都不改', async () => {
    const body = { statusCode: 400, message: '账号说不行' };
    fetcher.mockImplementation(reply(400, body));
    const res = await patch({ nickname: '小红', workStartTime: '10:00' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual(body);
    expect(await row()).toEqual(unchanged);
  });

  it('登录服务返回 400 但响应体不是 JSON：400，用秘书的提示', async () => {
    fetcher.mockImplementation(async () => new Response('bad', { status: 400 }));
    const res = await patch({ nickname: '小红' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('名字需要 1 到 20 个字符，不能包含换行');
    expect(await row()).toEqual(unchanged);
  });

  it('请求登录服务时带上用户本次请求的语言', async () => {
    fetcher.mockImplementation(ok('小红', 2));
    await patch({ nickname: '小红' }, account(), { 'Accept-Language': 'en' });
    expect(fetcher.mock.calls[0][1].headers).toMatchObject({ 'Accept-Language': 'en' });
  });

  it('秘书的规则先挡住，不外调', async () => {
    expect((await patch({ nickname: '   ' })).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('旧版登录服务（令牌没有 nickname_rev）：只存秘书', async () => {
    const res = await patch({ nickname: '小红' }, legacy());
    expect(res.status).toBe(200);
    expect(await row()).toMatchObject({ nickname: '小红', nicknameRev: 1 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('测试账户改昵称：只改测试账户，一次都不外调', async () => {
    const res = await patch({ nickname: '小红' }, account(), { 'X-Test-Account': '1' });
    expect(res.status).toBe(200);
    expect(res.body.user.nickname).toBe('小红');
    expect((await row('0')).nickname).toBe('小红');
    expect(await row()).toEqual(unchanged);
    expect(fetcher).toHaveBeenCalledTimes(0);
  });

  it('不带 nickname 的保存不调登录服务', async () => {
    const res = await patch({ workStartTime: '10:00' });
    expect(res.status).toBe(200);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('调登录服务途中账号被注销：昵称和同一请求的其他字段都不写回', async () => {
    fetcher.mockImplementation(async () => {
      await ds!.query('UPDATE users SET status = 2, nickname = NULL WHERE id = 7');
      return ok('小红', 2)();
    });
    await patch({ nickname: '小红', assistantName: '阿福' });
    expect((await row()).nickname).toBeNull();
    expect((await users().findOneByOrFail({ id: '7' })).assistantName).toBeNull();
  });
});
