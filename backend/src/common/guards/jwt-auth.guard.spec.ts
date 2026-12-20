import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { currentLanguage, runWithRequest } from '../../i18n/language-context';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User]);

describe.skipIf(!ds)('JwtAuthGuard', () => {
  const SECRET = 'test-secret';
  const T0 = new Date('2026-11-30T10:00:00.000Z');
  const jwt = new JwtService({ secret: SECRET });
  const users = () => ds!.getRepository(User);
  let guard: JwtAuthGuard;

  const at = (seconds: number) => vi.setSystemTime(new Date(T0.getTime() + seconds * 1000));
  const tokenFor = (userId: string) => jwt.sign({ sub: userId }, { expiresIn: '2h' });

  function contextWith(headers: Record<string, string>, isPublic = false) {
    const handler = () => undefined;
    if (isPublic) Reflect.defineMetadata(IS_PUBLIC_KEY, true, handler);
    const request: { headers: Record<string, string>; user?: User } = { headers };
    const context = {
      getHandler: () => handler,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { context, request };
  }
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('TRUNCATE users RESTART IDENTITY CASCADE');
    vi.useFakeTimers({ toFake: ['Date'] });
    at(0);
    guard = new JwtAuthGuard(new Reflector(), jwt, new ConfigService({ jwt: { secret: SECRET } }), users());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('没有 Accept-Language 时，认证后请求语言取用户记录', async () => {
    const user = await users().save(users().create({ email: 'a@example.com', language: 'en' }));
    const { context } = contextWith(bearer(tokenFor(user.id)));
    await runWithRequest(null, async () => {
      await guard.canActivate(context);
      expect(currentLanguage()).toBe('en');
    });
  });

  it('有 Accept-Language 时，请求头优先于用户记录', async () => {
    const user = await users().save(users().create({ email: 'a@example.com', language: 'en' }));
    const { context } = contextWith(bearer(tokenFor(user.id)));
    await runWithRequest('zh', async () => {
      await guard.canActivate(context);
      expect(currentLanguage()).toBe('zh');
    });
  });

  it('lets public routes through without a token', async () => {
    const { context } = contextWith({}, true);
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('rejects a request with no Authorization header', async () => {
    const { context } = contextWith({});
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('accepts a valid token for an email account and attaches the user', async () => {
    const user = await users().save(users().create({ email: 'a@example.com', passwordHash: 'x' }));
    const { context, request } = contextWith(bearer(tokenFor(user.id)));

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user?.id).toBe(user.id);
  });

  it('rejects an unexpired token that belongs to a legacy account without an email', async () => {
    const legacy = await users().save(users().create({ wechatUnionid: 'u1', wechatOpenid: 'o1' }));
    const { context } = contextWith(bearer(tokenFor(legacy.id)));

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a token issued before the last password change and accepts one issued after', async () => {
    const user = await users().save(users().create({ email: 'a@example.com', passwordHash: 'x' }));
    const before = tokenFor(user.id);

    at(30);
    await users().update(user.id, { passwordUpdatedAt: new Date() });
    at(40);
    const after = tokenFor(user.id);

    await expect(guard.canActivate(contextWith(bearer(before)).context)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(guard.canActivate(contextWith(bearer(after)).context)).resolves.toBe(true);
  });

  it('rejects deactivated and banned accounts', async () => {
    const user = await users().save(users().create({ email: 'a@example.com', passwordHash: 'x', status: 2 }));
    await expect(guard.canActivate(contextWith(bearer(tokenFor(user.id))).context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await users().update(user.id, { status: 3 });
    await expect(guard.canActivate(contextWith(bearer(tokenFor(user.id))).context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects an expired token and a token for a user that no longer exists', async () => {
    const user = await users().save(users().create({ email: 'a@example.com', passwordHash: 'x' }));
    const shortLived = jwt.sign({ sub: user.id }, { expiresIn: '1s' });
    at(10);

    await expect(guard.canActivate(contextWith(bearer(shortLived)).context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(guard.canActivate(contextWith(bearer(tokenFor('9999'))).context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('缺少 Authorization header：英文请求得到英文提示', async () => {
    const { context } = contextWith({});
    await runWithRequest('en', async () => {
      await expect(guard.canActivate(context)).rejects.toThrow('Missing Authorization header');
    });
  });

  it('token 无效：英文请求得到英文提示，中文请求不变', async () => {
    const { context } = contextWith(bearer('garbage'));
    await runWithRequest('en', async () => {
      await expect(guard.canActivate(context)).rejects.toThrow('Invalid or expired token');
    });
    await expect(guard.canActivate(context)).rejects.toThrow('token 无效或已过期');
  });
});
