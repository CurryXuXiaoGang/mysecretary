import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { RecordedAnalytics } from '../analytics/testing/analytics-stub';
import { AnalyticsService } from '../analytics/analytics.service';
import { setupApp } from '../app.setup';
import { LanguageFetch, LanguageSync } from '../session/language-sync';
import { NicknameFetch, NicknameSync } from '../session/nickname-sync';
import { signToken, testGuardProvider, testLanguageSync, testNicknameSync } from '../testing/session';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User]);

describe.skipIf(!ds)('设置接口和账号语言', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  const analytics = new RecordedAnalytics();
  // 假的登录服务：每条用例换实现
  const fetcher = vi.fn<LanguageFetch>();
  const nicknameFetcher = vi.fn<NicknameFetch>();
  const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
  const ok = (language: string | null, languageRev: number, applied = true) => reply(200, { applied, language, languageRev });

  beforeAll(async () => {
    const nicknames = testNicknameSync(ds!, nicknameFetcher);
    const languages = testLanguageSync(ds!, fetcher);
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        UsersService,
        { provide: AnalyticsService, useValue: analytics.asService() },
        { provide: NicknameSync, useValue: nicknames },
        { provide: LanguageSync, useValue: languages },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        testGuardProvider(ds!, { nicknames, languages, owners: ['7'] }),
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
    return { language: u.language, languageRev: u.languageRev, workStartTime: u.workStartTime };
  };
  const seed = async (language: 'zh' | 'en', languageRev: number) => {
    await users().update({ id: '7' }, { language, languageRev });
  };
  beforeEach(async () => {
    fetcher.mockReset();
    nicknameFetcher.mockReset();
    analytics.events = [];
    await ds!.query('TRUNCATE users CASCADE');
    await users().save(users().create({ id: '7', nickname: '小明', language: 'zh', languageRev: 1 }));
    await users().save(users().create({ id: '0', isTest: true, nickname: '测试账户' }));
  });

  // languageRev 传 null 表示旧版登录服务：令牌里没有这一项
  const token = (languageRev: number | null = 1, language: 'zh' | 'en' = 'zh') =>
    signToken(languageRev === null ? { sub: '7' } : { sub: '7', language, language_rev: languageRev });
  const TEST = { 'X-Test-Account': '1' };
  const patch = (body: object, t = token(), headers: Record<string, string> = {}) =>
    request(baseUrl).patch('/api/users/me/settings').set({ Authorization: `Bearer ${t}`, ...headers }).send(body);
  const me = (t = token(), headers: Record<string, string> = {}) =>
    request(baseUrl).get('/api/users/me').set({ Authorization: `Bearer ${t}`, ...headers });
  const languageEvents = () => analytics.of('setting_changed').filter((p) => p.key === 'language');

  it('GET /users/me 返回 languageRev', async () => {
    expect((await me()).body).toMatchObject({ language: 'zh', languageRev: 1 });
  });

  it('旧版登录服务：GET /users/me 的 languageRev 是 0', async () => {
    await seed('en', 2);
    expect((await me(token(null))).body).toMatchObject({ language: 'en', languageRev: 0 });
  });

  it('默认秘书名：账号选过语言按账号的取（请求头还是旧语言），起过名的不变', async () => {
    await seed('en', 2);
    const zh = { 'Accept-Language': 'zh' };
    expect((await me(token(2, 'en'), zh)).body.assistantName).toBe('Xiaobai');
    await users().update({ id: '7' }, { assistantName: '阿福' });
    expect((await me(token(2, 'en'), zh)).body.assistantName).toBe('阿福');
  });

  it('默认秘书名：对外 languageRev 为 0 时照旧按请求语言', async () => {
    await seed('en', 2);
    expect((await me(token(null), { 'Accept-Language': 'zh' })).body.assistantName).toBe('小白');
    await seed('en', 0);
    expect((await me(token(0), { 'Accept-Language': 'zh' })).body.assistantName).toBe('小白');
  });

  it('用户的选择写进账号：发本人令牌，按返回值保存，记一次事件', async () => {
    fetcher.mockImplementation(ok('en', 2));
    const t = token();
    const res = await patch({ accountLanguage: 'en', workStartTime: '10:00' }, t);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ language: 'en', languageRev: 2 });
    expect(await row()).toEqual({ language: 'en', languageRev: 2, workStartTime: '10:00:00' });
    const [, init] = fetcher.mock.calls[0];
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${t}` });
    expect(JSON.parse(String(init.body))).toEqual({ language: 'en' });
    expect(languageEvents()).toEqual([{ key: 'language' }]);
  });

  it('选的就是当前语言：写账号但不记事件', async () => {
    fetcher.mockImplementation(ok('zh', 2));
    await patch({ accountLanguage: 'zh' });
    expect(await row()).toMatchObject({ language: 'zh', languageRev: 2 });
    expect(languageEvents()).toEqual([]);
  });

  it('返回的次数不比库里大：不存语言，仍算成功，其他字段照常', async () => {
    fetcher.mockImplementation(async () => {
      await ds!.query(`UPDATE users SET language = 'zh', language_rev = 3 WHERE id = 7`);
      return ok('en', 2)();
    });
    const res = await patch({ accountLanguage: 'en', workStartTime: '10:00' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ language: 'zh', languageRev: 3 });
    expect((await row()).workStartTime).toBe('10:00:00');
    expect(languageEvents()).toEqual([]);
  });

  it('账号没写成、返回的语言为空：不改语言，仍算成功', async () => {
    fetcher.mockImplementation(ok(null, 0, false));
    const res = await patch({ accountLanguage: 'en' });
    expect(res.status).toBe(200);
    expect(await row()).toMatchObject({ language: 'zh', languageRev: 1 });
  });

  it('登录服务超时：503，语言和同一请求的其他字段都不变', async () => {
    fetcher.mockImplementation(
      (_url, init) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))),
    );
    const res = await patch({ accountLanguage: 'en', workStartTime: '10:00' });
    expect(res.status).toBe(503);
    expect(res.body.message).toBe('语言暂时保存不了，请稍后重试');
    expect(await row()).toEqual({ language: 'zh', languageRev: 1, workStartTime: '09:00:00' });
    expect(analytics.events.filter((e) => e.name === 'setting_changed')).toEqual([]);
  });

  it.each([401, 403, 404, 429, 500])('登录服务返回 %i：503，什么都不改', async (status) => {
    fetcher.mockImplementation(reply(status, {}));
    const res = await patch({ accountLanguage: 'en', workStartTime: '10:00' }, token(), { 'Accept-Language': 'en' });
    expect(res.status).toBe(503);
    expect(res.body.message).toBe("Couldn't save your language. Please try again later.");
    expect(await row()).toEqual({ language: 'zh', languageRev: 1, workStartTime: '09:00:00' });
  });

  it('登录服务返回 400：原样返回，什么都不改', async () => {
    const body = { statusCode: 400, message: '账号说不行' };
    fetcher.mockImplementation(reply(400, body));
    const res = await patch({ accountLanguage: 'en', workStartTime: '10:00' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual(body);
    expect(await row()).toEqual({ language: 'zh', languageRev: 1, workStartTime: '09:00:00' });
  });

  it('登录服务返回 400 但响应体不是 JSON：400，用秘书的提示', async () => {
    fetcher.mockImplementation(async () => new Response('bad', { status: 400 }));
    const res = await patch({ accountLanguage: 'en' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('语言保存失败');
  });

  it('旧版登录服务（退回旧版）：只改秘书的语言，次数不动，返回 0，不外调', async () => {
    await seed('en', 2);
    const res = await patch({ accountLanguage: 'zh' }, token(null));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ language: 'zh', languageRev: 0 });
    expect(await row()).toMatchObject({ language: 'zh', languageRev: 2 });
    expect(fetcher).not.toHaveBeenCalled();
    expect(languageEvents()).toEqual([{ key: 'language' }]);
  });

  it('旧版登录服务、在测试账户里：测试账户和主人一起改，下一次请求不抄回去', async () => {
    const res = await patch({ accountLanguage: 'en' }, token(null), TEST);
    expect(res.body.user).toMatchObject({ id: '0', language: 'en', languageRev: 0 });
    expect(await row()).toMatchObject({ language: 'en', languageRev: 1 });
    expect((await me(token(null), TEST)).body.language).toBe('en');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('旧字段：账号没选过的只改语言，不外调、不记事件', async () => {
    await seed('zh', 0);
    const res = await patch({ language: 'en' }, token(0));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ language: 'en', languageRev: 0 });
    expect(await row()).toEqual({ language: 'en', languageRev: 0, workStartTime: '09:00:00' });
    expect(fetcher).not.toHaveBeenCalled();
    expect(analytics.events.filter((e) => e.name === 'setting_changed')).toEqual([]);
  });

  it('旧版 App 盖不掉账号：账号选过时忽略旧字段，返回 200，其他字段照常', async () => {
    await seed('en', 2);
    const res = await patch({ language: 'zh', workStartTime: '10:00' }, token(2, 'en'));
    expect(res.status).toBe(200);
    expect(await row()).toEqual({ language: 'en', languageRev: 2, workStartTime: '10:00:00' });
    expect(fetcher).not.toHaveBeenCalled();
    expect(languageEvents()).toEqual([]);
  });

  it('旧字段在测试账户里（账号没选过）：连主人一起写，下一次请求不抄回去', async () => {
    await seed('zh', 0);
    await patch({ language: 'en' }, token(0), TEST);
    expect((await me(token(0), TEST)).body.language).toBe('en');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { language: 'fr' },
    { language: null },
    { accountLanguage: 'fr' },
    { accountLanguage: null },
    { accountLanguage: 'en', nickname: '小红' },
  ])('不合格的请求 %j：400，什么都不改、不外调', async (body) => {
    const res = await patch({ ...body, workStartTime: '10:00' });
    expect(res.status).toBe(400);
    expect(await row()).toEqual({ language: 'zh', languageRev: 1, workStartTime: '09:00:00' });
    expect((await users().findOneByOrFail({ id: '7' })).nickname).toBe('小明');
    expect(fetcher).not.toHaveBeenCalled();
    expect(nicknameFetcher).not.toHaveBeenCalled();
  });

  it('在测试账户里切语言：写主人账号，两行一起更新，切回本人还是它', async () => {
    fetcher.mockImplementation(ok('en', 2));
    const t = token();
    const res = await patch({ accountLanguage: 'en' }, t, TEST);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: '0', language: 'en', languageRev: 2 });
    expect(fetcher.mock.calls[0][1].headers).toMatchObject({ Authorization: `Bearer ${t}` });
    expect(await row('7')).toMatchObject({ language: 'en', languageRev: 2 });
    expect(await row('0')).toMatchObject({ language: 'en', languageRev: 2 });
    expect((await me(t)).body).toMatchObject({ id: '7', language: 'en', languageRev: 2 });
    expect(languageEvents()).toEqual([{ key: 'language' }]);
  });

  it('在测试账户里切语言、登录服务失败：503，本人和测试账户两行都不变', async () => {
    await users().update({ id: '0' }, { language: 'zh', languageRev: 1 });
    fetcher.mockImplementation(reply(500, {}));
    const res = await patch({ accountLanguage: 'en', workStartTime: '10:00' }, token(), TEST);
    expect(res.status).toBe(503);
    const unchanged = { language: 'zh', languageRev: 1, workStartTime: '09:00:00' };
    expect(await row('7')).toEqual(unchanged);
    expect(await row('0')).toEqual(unchanged);
    expect(languageEvents()).toEqual([]);
  });

  it('在测试账户里改昵称仍不碰账号', async () => {
    await patch({ nickname: '小红' }, signToken({ sub: '7', nickname: '小明', nickname_rev: 1, language: 'zh', language_rev: 1 }), TEST);
    expect((await users().findOneByOrFail({ id: '7' })).nickname).toBe('小明');
    expect(nicknameFetcher).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('调登录服务途中账号被注销：语言和同一请求的其他字段都不写回', async () => {
    fetcher.mockImplementation(async () => {
      await ds!.query('UPDATE users SET status = 2 WHERE id = 7');
      return ok('en', 2)();
    });
    await patch({ accountLanguage: 'en', workStartTime: '10:00' });
    expect(await row()).toEqual({ language: 'zh', languageRev: 1, workStartTime: '09:00:00' });
  });
});
