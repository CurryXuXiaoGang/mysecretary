import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { testAnalytics } from '../analytics/testing/analytics-stub';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { currentLanguage, runWithRequest } from '../i18n/language-context';
import type { Language } from '../i18n/language';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { sessionConfig, signToken, testLanguageSync, testSession } from '../testing/session';
import { User } from '../users/entities/user.entity';
import { VoiceAuth } from '../voice/voice-auth';
import { LanguageFetch } from './language-sync';
import { Session } from './session.service';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User]);

describe.skipIf(!ds)('会话解析：语言跟着账号', () => {
  const users = () => ds!.getRepository(User);
  const seed = (id: string, extra: Partial<User> = {}) => users().save(users().create({ id, language: 'zh', languageRev: 0, ...extra }));
  const seedTest = (extra: Partial<User> = {}) => seed('0', { isTest: true, nickname: '测试账户', ...extra });
  const row = async (id: string) => {
    const u = await users().findOneByOrFail({ id });
    return { language: u.language, languageRev: u.languageRev };
  };
  const token = (language?: unknown, rev?: unknown, extra: Record<string, unknown> = {}) =>
    signToken({ sub: '7', ...(language !== undefined && { language }), ...(rev !== undefined && { language_rev: rev }), ...extra });
  const TEST = { 'x-test-account': '1' };

  function setup(owners: string[] = []) {
    const fetcher = vi.fn<LanguageFetch>(async () => new Response('{}', { status: 500 }));
    const analytics = testAnalytics(ds!);
    const record = vi.spyOn(analytics, 'record');
    const session = testSession(ds!, { owners, analytics, languages: testLanguageSync(ds!, fetcher) });
    const guard = new JwtAuthGuard(new Reflector(), session, sessionConfig());
    // 按线上顺序走：先记请求头的语言，再过守卫；language 是这次请求最终用的语言
    const call = (bearer: string, headers: Record<string, string> = {}, header: Language | null = null) => {
      const request: {
        method: string;
        headers: Record<string, string>;
        user?: User;
        languageAccount?: Session['languageAccount'];
        ownerId?: string;
      } = { method: 'GET', headers: { authorization: `Bearer ${bearer}`, ...headers } };
      const context = {
        getHandler: () => () => undefined,
        getClass: () => class {},
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext;
      return runWithRequest(header, async () => {
        await guard.canActivate(context);
        return { ...request, language: currentLanguage() };
      });
    };
    return { fetcher, record, session, call };
  }

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE users CASCADE');
  });

  describe('跟随账号', () => {
    it('在主页改了语言：更新语言和次数，本次请求就用新值；不记使用事件、不外调', async () => {
      await seed('7');
      const { call, fetcher, record } = setup();
      const request = await call(token('en', 1));
      expect(request.user?.language).toBe('en');
      expect(request.language).toBe('en');
      expect(await row('7')).toEqual({ language: 'en', languageRev: 1 });
      expect(record).not.toHaveBeenCalled();
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('旧令牌不让语言回退，次数相等也不写', async () => {
      await seed('7', { language: 'en', languageRev: 2 });
      const { call } = setup();
      expect((await call(token('zh', 1))).user?.language).toBe('en');
      await call(token('zh', 2));
      expect(await row('7')).toEqual({ language: 'en', languageRev: 2 });
    });

    it.each([
      ['账号没选过', undefined, 0],
      ['次数为 0 却带了 language', 'en', 0],
      ['没有 language_rev', 'en', undefined],
      ['language_rev 不是整数', 'en', '5'],
      ['language_rev 是负数', 'en', -1],
      ['缺 language', undefined, 5],
      ['language 不合格', 'en-US', 5],
    ])('%s：资料不变，不外调', async (_label, language, rev) => {
      await seed('7');
      const { call, fetcher } = setup();
      await call(token(language, rev));
      expect(await row('7')).toEqual({ language: 'zh', languageRev: 0 });
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('一批带新令牌的并发请求都拿到新语言', async () => {
      await seed('7');
      const { call } = setup();
      const requests = await Promise.all([1, 2, 3, 4].map(() => call(token('en', 1))));
      expect(requests.map((r) => r.user?.language)).toEqual(['en', 'en', 'en', 'en']);
    });

    it('新旧令牌并发：次数停在最大的', async () => {
      await seed('7');
      const { call } = setup();
      await Promise.all([1, 3, 2, 3, 1].map((rev) => call(token(rev === 3 ? 'en' : 'zh', rev))));
      expect(await row('7')).toEqual({ language: 'en', languageRev: 3 });
    });

    it('已注销的资料：401，语言不写', async () => {
      await seed('7', { status: 2 });
      await expect(setup().call(token('en', 5))).rejects.toMatchObject({ status: 401 });
      expect(await row('7')).toEqual({ language: 'zh', languageRev: 0 });
    });

    it('语音握手同样更新', async () => {
      await seed('7');
      const { session } = setup();
      expect(await new VoiceAuth(session, sessionConfig()).authenticate({ authorization: `Bearer ${token('en', 1)}` })).toEqual({ userId: '7' });
      expect(await row('7')).toEqual({ language: 'en', languageRev: 1 });
    });
  });

  describe('建资料', () => {
    it('账号选过：用令牌的语言，不管请求头', async () => {
      await setup().call(token('en', 2), {}, 'zh');
      expect(await row('7')).toEqual({ language: 'en', languageRev: 2 });
    });

    it.each([
      ['账号没选过', 'zh', 0, 0],
      ['没有 language_rev', 'zh', undefined, 0],
      ['language 不合格（次数照存）', 'fr', 3, 3],
    ])('%s：用请求的语言', async (_label, language, rev, storedRev) => {
      await setup().call(token(language, rev), {}, 'en');
      expect(await row('7')).toEqual({ language: 'en', languageRev: storedRev });
    });
  });

  describe('languageAccount 和 ownerId', () => {
    it('令牌带合法 language_rev 才给；0 也给', async () => {
      await seed('7');
      const { call } = setup();
      const bearer = token(undefined, 0);
      expect(await call(bearer)).toMatchObject({ languageAccount: { token: bearer, ownerId: '7' }, ownerId: '7' });
      for (const rev of [undefined, '1']) {
        const request = await call(token('en', rev));
        expect(request.languageAccount).toBeUndefined();
        expect(request.ownerId).toBe('7');
      }
    });

    it('测试账户里：给的是主人的令牌和编号；昵称那边的 account 仍然没有', async () => {
      await seed('7');
      await seedTest();
      const { call } = setup(['7']);
      const bearer = token(undefined, 0, { nickname: '小明', nickname_rev: 1 });
      const request = await call(bearer, TEST);
      expect(request.user?.id).toBe('0');
      expect(request).toMatchObject({ languageAccount: { token: bearer, ownerId: '7' }, ownerId: '7' });
      expect((request as { account?: unknown }).account).toBeUndefined();
      expect((await call(token(), TEST)).ownerId).toBe('7');
    });
  });

  describe('测试账户', () => {
    it('切进测试账户语言不跳：抄主人的语言和次数', async () => {
      await seed('7', { language: 'en', languageRev: 2 });
      await seedTest();
      const { call, record, fetcher } = setup(['7']);
      const request = await call(token('en', 2), TEST);
      expect(request.user).toMatchObject({ id: '0', language: 'en', languageRev: 2 });
      expect(request.language).toBe('en');
      expect(await row('0')).toEqual({ language: 'en', languageRev: 2 });
      expect(record).not.toHaveBeenCalled();
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('令牌次数更大：先更新主人，再抄到测试账户', async () => {
      await seed('7');
      await seedTest();
      const { call } = setup(['7']);
      expect((await call(token('en', 1), TEST)).user?.language).toBe('en');
      expect(await row('7')).toEqual({ language: 'en', languageRev: 1 });
      expect(await row('0')).toEqual({ language: 'en', languageRev: 1 });
    });

    it('令牌没有 language_rev：照样抄主人那行', async () => {
      await seed('7', { language: 'en' });
      await seedTest();
      expect((await setup(['7']).call(token(), TEST)).user?.language).toBe('en');
    });

    it('语音握手带测试账户头也抄', async () => {
      await seed('7', { language: 'en', languageRev: 2 });
      await seedTest();
      const { session } = setup(['7']);
      expect(await new VoiceAuth(session, sessionConfig()).authenticate({ authorization: `Bearer ${token('en', 2)}` }, '1')).toEqual({ userId: '0' });
      expect(await row('0')).toEqual({ language: 'en', languageRev: 2 });
    });

    it('不在名单里的人带测试账户头：403，测试账户不动', async () => {
      await seed('7', { language: 'en', languageRev: 2 });
      await seedTest();
      await expect(setup().call(token('en', 2), TEST)).rejects.toMatchObject({ status: 403 });
      expect(await row('0')).toEqual({ language: 'zh', languageRev: 0 });
    });
  });
});
