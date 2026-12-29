import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { CreditService } from '../../billing/credit.service';
import { CreditTransaction } from '../../billing/entities/credit-transaction.entity';
import { UserCredits } from '../../billing/entities/user-credits.entity';
import { currentLanguage, runWithRequest } from '../../i18n/language-context';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { PUBLIC_URL, sessionConfig, signToken, testSession, tokenFor, TestSessionOptions } from '../../testing/session';
import { User } from '../../users/entities/user.entity';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';
import { testAnalytics } from '../../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User, UserCredits, CreditTransaction]);

describe.skipIf(!ds)('JwtAuthGuard', () => {
  const users = () => ds!.getRepository(User);
  const credits = () => new CreditService(ds!.getRepository(UserCredits), ds!.getRepository(CreditTransaction), ds!, testAnalytics());
  const guard = (opts: TestSessionOptions = {}) =>
    new JwtAuthGuard(new Reflector(), testSession(ds!, { credits: credits(), ...opts }), sessionConfig());

  function contextWith(headers: Record<string, string>, { method = 'GET', isPublic = false, url = '/api/users/me' } = {}) {
    const handler = () => undefined;
    if (isPublic) Reflect.defineMetadata(IS_PUBLIC_KEY, true, handler);
    const request: { method: string; url: string; headers: Record<string, string>; user?: User } = { method, url, headers };
    const context = {
      getHandler: () => handler,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { context, request };
  }
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const cookie = (token: string) => ({ cookie: `other=1; cx_access=${token}` });
  const status = (g: JwtAuthGuard, c: ReturnType<typeof contextWith>) =>
    g.canActivate(c.context).then(() => 200, (e: { getStatus(): number }) => e.getStatus());

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('TRUNCATE users, user_credits, credit_transactions RESTART IDENTITY CASCADE');
  });

  it('公开接口不要令牌；没有任何令牌 401', async () => {
    await expect(guard().canActivate(contextWith({}, { isPublic: true }).context)).resolves.toBe(true);
    expect(await status(guard(), contextWith({}))).toBe(401);
  });

  it('App 用 Bearer、网页用 Cookie 都能进', async () => {
    for (const headers of [bearer(tokenFor('7')), cookie(tokenFor('7'))]) {
      const c = contextWith(headers);
      await expect(guard().canActivate(c.context)).resolves.toBe(true);
      expect(c.request.user?.id).toBe('7');
    }
  });

  it('带了无效的 Authorization 头时不退回去用 Cookie', async () => {
    expect(await status(guard(), contextWith({ ...bearer('garbage'), ...cookie(tokenFor('7')) }))).toBe(401);
    expect(await status(guard(), contextWith({ authorization: 'Basic x', ...cookie(tokenFor('7')) }))).toBe(401);
  });

  it('Cookie 写请求要求 Origin 是秘书自己；Bearer 不受限制', async () => {
    const post = (headers: Record<string, string>) => status(guard(), contextWith(headers, { method: 'POST' }));
    const token = tokenFor('7');
    expect(await post(cookie(token))).toBe(403);
    expect(await post({ ...cookie(token), origin: 'http://blog.test' })).toBe(403);
    expect(await post({ ...cookie(token), origin: PUBLIC_URL })).toBe(200);
    expect(await post(bearer(token))).toBe(200);
  });

  it('第一次访问建资料并赠 50 点：昵称取自令牌，语言取本次请求', async () => {
    await runWithRequest('en', async () => {
      await guard().canActivate(contextWith(bearer(signToken({ sub: '7', nickname: ' Tom ' }))).context);
      expect(currentLanguage()).toBe('en');
    });
    expect(await users().findOneOrFail({ where: { id: '7' } })).toMatchObject({ nickname: 'Tom', language: 'en', status: 1, onboardedAt: null });
    expect(Number((await ds!.getRepository(UserCredits).findOneOrFail({ where: { userId: '7' } })).balance)).toBe(50_000);
  });

  it('并发的首次请求只建一份资料、只赠一次点；没有昵称也能建', async () => {
    const g = guard();
    await Promise.all([1, 2, 3, 4].map(() => g.canActivate(contextWith(bearer(tokenFor('8'))).context)));

    expect(await users().count()).toBe(1);
    expect((await users().findOneOrFail({ where: { id: '8' } })).nickname).toBeNull();
    expect(await ds!.getRepository(CreditTransaction).count()).toBe(1);
  });

  it('已有资料不被令牌里的昵称覆盖', async () => {
    await users().save(users().create({ id: '9', nickname: '改过的' }));

    await guard().canActivate(contextWith(bearer(signToken({ sub: '9', nickname: '旧的' }))).context);

    expect((await users().findOneOrFail({ where: { id: '9' } })).nickname).toBe('改过的');
  });

  it('已注销的资料 401；编号 0 或不是数字的令牌 401，不建资料', async () => {
    await users().save(users().create({ id: '10', status: 2 }));
    for (const sub of ['10', '0', 'abc', '-1']) {
      expect(await status(guard(), contextWith(bearer(tokenFor(sub))))).toBe(401);
    }
    expect(await users().count()).toBe(1);
  });

  it('测试账户头：名单内换成测试账户，名单外 403，还没建测试账户 403', async () => {
    const headers = { ...bearer(tokenFor('7')), 'x-test-account': '1' };
    expect(await status(guard({ owners: ['7'] }), contextWith(headers))).toBe(403);
    await users().save(users().create({ id: '0', isTest: true }));

    const c = contextWith(headers);
    await guard({ owners: ['7'] }).canActivate(c.context);
    expect(c.request.user?.id).toBe('0');
    expect(await status(guard({ owners: ['1'] }), contextWith(headers))).toBe(403);
  });

  it('地址参数 test=1 只有语音握手认，普通接口仍是本人', async () => {
    await users().save(users().create({ id: '0', isTest: true }));
    const c = contextWith(cookie(tokenFor('7')), { url: '/api/users/me?test=1' });
    await guard({ owners: ['7'] }).canActivate(c.context);
    expect(c.request.user?.id).toBe('7');
  });
});
