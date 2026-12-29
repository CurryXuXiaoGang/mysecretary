import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { sessionConfig, LOGIN_URL } from '../testing/session';
import { User } from '../users/entities/user.entity';
import { LanguageFetch, LanguageRejected, LanguageSync, LanguageUnavailable, parseLanguageRev } from './language-sync';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User]);

const reply = (status: number, body: unknown) => async () =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('parseLanguageRev', () => {
  it('只认 0 到 2147483647 的整数', () => {
    expect([0, 1, 2147483647].map(parseLanguageRev)).toEqual([0, 1, 2147483647]);
    for (const raw of [undefined, null, '1', -1, 1.5, NaN, 2147483648]) expect(parseLanguageRev(raw)).toBeUndefined();
  });
});

describe.skipIf(!ds)('LanguageSync', () => {
  const sync = (fetcher: LanguageFetch = reply(500, {})) => new LanguageSync(sessionConfig(), ds!, fetcher);
  const users = () => ds!.getRepository(User);
  const row = async (id: string) => {
    const u = await users().findOneByOrFail({ id });
    return { language: u.language, languageRev: u.languageRev };
  };
  const seed = (id: string, extra: Partial<User> = {}) => users().save(users().create({ id, language: 'zh', languageRev: 0, ...extra }));

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE users CASCADE');
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('push：用本人令牌 POST，不带 ifRev，最多等 5 秒', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetcher = vi.fn(reply(200, { applied: true, language: 'en', languageRev: 2 }));
    await expect(sync(fetcher).push('tok', 'en')).resolves.toEqual({ applied: true, language: 'en', languageRev: 2 });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${LOGIN_URL}/api/auth/language/sync`);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer tok', 'Content-Type': 'application/json', 'Accept-Language': 'zh' });
    expect(JSON.parse(String(init.body))).toEqual({ language: 'en' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(timeout).toHaveBeenCalledWith(5_000);
  });

  it('push：applied 为 false 且账号没有语言，是合法响应', async () => {
    const body = { applied: false, language: null, languageRev: 0 };
    await expect(sync(reply(200, body)).push('tok', 'en')).resolves.toEqual(body);
  });

  it('push：400 带出对方的响应体', async () => {
    const body = { statusCode: 400, message: '请求格式不正确' };
    const error = await sync(reply(400, body)).push('tok', 'en').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LanguageRejected);
    expect((error as LanguageRejected).body).toEqual(body);
  });

  it.each([
    ['401', reply(401, {})],
    ['403', reply(403, {})],
    ['404', reply(404, {})],
    ['429', reply(429, {})],
    ['500', reply(500, 'oops')],
    ['超时', async () => Promise.reject(new DOMException('timeout', 'TimeoutError'))],
    ['不是 JSON', reply(200, '<html>')],
    ['null', reply(200, 'null')],
    ['缺 applied', reply(200, { language: 'en', languageRev: 1 })],
    ['语言不合格', reply(200, { applied: true, language: 'fr', languageRev: 1 })],
    ['缺 language', reply(200, { applied: false, languageRev: 1 })],
    ['写成功却没有语言', reply(200, { applied: true, language: null, languageRev: 1 })],
    ['次数不是整数', reply(200, { applied: true, language: 'en', languageRev: '1' })],
  ] as [string, LanguageFetch][])('push：%s 算不可用', async (_label, fetcher) => {
    await expect(sync(fetcher).push('tok', 'en')).rejects.toBeInstanceOf(LanguageUnavailable);
  });

  it('adopt：次数更大才写，相等或更小不写', async () => {
    await seed('1', { languageRev: 2 });
    await sync().adopt('1', 'en', 1);
    await sync().adopt('1', 'en', 2);
    expect(await row('1')).toEqual({ language: 'zh', languageRev: 2 });
    await sync().adopt('1', 'en', 3);
    expect(await row('1')).toEqual({ language: 'en', languageRev: 3 });
  });

  it('adopt 不写已注销和测试账户', async () => {
    await seed('1', { status: 2 });
    await seed('0', { isTest: true });
    for (const id of ['1', '0']) {
      await sync().adopt(id, 'en', 5);
      expect(await row(id)).toEqual({ language: 'zh', languageRev: 0 });
    }
  });

  it('saveLocal：只写语言、不动次数，可以连主人和测试账户一起写；注销过的不写', async () => {
    await seed('1', { languageRev: 2 });
    await seed('0', { isTest: true });
    await seed('2', { status: 2 });
    await sync().saveLocal(['1', '0', '2'], 'en', { onlyUnchosen: false });
    expect(await row('1')).toEqual({ language: 'en', languageRev: 2 });
    expect(await row('0')).toEqual({ language: 'en', languageRev: 0 });
    expect(await row('2')).toEqual({ language: 'zh', languageRev: 0 });
  });

  it('saveLocal onlyUnchosen：账号选过（次数大于 0）的不写', async () => {
    await seed('1', { languageRev: 1 });
    await seed('2');
    await sync().saveLocal(['1', '2'], 'en', { onlyUnchosen: true });
    expect(await row('1')).toEqual({ language: 'zh', languageRev: 1 });
    expect(await row('2')).toEqual({ language: 'en', languageRev: 0 });
  });

  it('copyToTestAccount：测试账户等于主人，次数变小也照抄；主人那行不动', async () => {
    await seed('1', { language: 'en', languageRev: 2 });
    await seed('0', { isTest: true, languageRev: 9 });
    await sync().copyToTestAccount('1');
    expect(await row('0')).toEqual({ language: 'en', languageRev: 2 });
    expect(await row('1')).toEqual({ language: 'en', languageRev: 2 });
  });

  it('copyToTestAccount：值相同就不写', async () => {
    await seed('1', { language: 'en', languageRev: 2 });
    await seed('0', { isTest: true, language: 'en', languageRev: 2 });
    const before = (await users().findOneByOrFail({ id: '0' })).updatedAt;
    await sync().copyToTestAccount('1');
    expect((await users().findOneByOrFail({ id: '0' })).updatedAt).toEqual(before);
  });
});
