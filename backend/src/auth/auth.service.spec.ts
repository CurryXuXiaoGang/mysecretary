import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { CreditService } from '../billing/credit.service';
import { VerificationCode } from './entities/verification-code.entity';
import { VerificationCodeService, INVALID_CODE_MESSAGE } from './verification-code.service';
import { AuthService } from './auth.service';
import { createTestDataSource, destroyTestDataSource } from './testing/test-db';
import { FakeEmailSender } from './testing/fake-email-sender';
import { isSessionRevoked } from './session.util';
import { runWithLanguage } from '../i18n/language-context';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User, VerificationCode]);

describe.skipIf(!ds)('AuthService', () => {
  const EMAIL = 'alice@example.com';
  const PASSWORD = 'Passw0rd1';
  const NICKNAME = '小明';
  const T0 = new Date('2026-11-30T10:00:00.000Z');

  let email: FakeEmailSender;
  let credit: { initNewUser: ReturnType<typeof vi.fn> };
  let jwt: JwtService;
  let codes: VerificationCodeService;
  let service: AuthService;

  const at = (seconds: number) => vi.setSystemTime(new Date(T0.getTime() + seconds * 1000));
  const users = () => ds!.getRepository(User);

  async function registerUser(address = EMAIL, password = PASSWORD, nickname = NICKNAME) {
    await service.sendCode(address, 'register');
    return service.register(address, email.lastCode(), password, nickname);
  }

  async function failLogins(times: number, address = EMAIL) {
    for (let i = 0; i < times; i++) {
      await service.login(address, 'wrong-Pass1').catch(() => undefined);
    }
  }

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('TRUNCATE users, auth_verification_codes RESTART IDENTITY CASCADE');
    vi.useFakeTimers({ toFake: ['Date'] });
    at(0);

    email = new FakeEmailSender();
    credit = { initNewUser: vi.fn().mockResolvedValue(undefined) };
    const config = new ConfigService({
      jwt: { secret: 'test-secret', access_token_expires_in: '2h', refresh_token_expires_in: '30d' },
    });
    jwt = new JwtService({ secret: 'test-secret' });
    codes = new VerificationCodeService(ds!.getRepository(VerificationCode), email, config);
    service = new AuthService(users(), jwt, config, credit as unknown as CreditService, codes);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('sendCode', () => {
    it('register: emails a code to the normalized address', async () => {
      await service.sendCode('  Alice@Example.COM ', 'register');
      expect(email.sent).toHaveLength(1);
      expect(email.sent[0].to).toBe(EMAIL);
    });

    it('register: a case-insensitive duplicate gets 409 and no email', async () => {
      await registerUser();
      const before = email.sent.length;

      const err = await service.sendCode('Alice@Example.com', 'register').catch((e) => e);
      expect(err.getStatus()).toBe(409);
      expect(err.message).toBe('该邮箱已注册');
      expect(email.sent).toHaveLength(before);
    });

    it.each(['not-an-email', '', 'a@b', ' '])('rejects malformed address %j with 400 and sends nothing', async (bad) => {
      const err = await service.sendCode(bad, 'register').catch((e) => e);
      expect(err.getStatus()).toBe(400);
      expect(email.sent).toHaveLength(0);
    });

    it('reset: registered email gets a code', async () => {
      await registerUser();
      const before = email.sent.length;
      at(61);
      await service.sendCode(EMAIL, 'reset_password');
      expect(email.sent).toHaveLength(before + 1);
    });

    it('reset: unregistered email returns the same success body but sends nothing', async () => {
      await registerUser();
      at(61);
      const known = await service.sendCode(EMAIL, 'reset_password');
      const sentBefore = email.sent.length;
      const unknown = await service.sendCode('nobody@example.com', 'reset_password');

      expect(unknown).toEqual(known);
      expect(email.sent).toHaveLength(sentBefore);
    });

    it('reset: unregistered and registered emails are rate limited identically', async () => {
      await service.sendCode('nobody@example.com', 'reset_password');
      at(20);
      const err = await service.sendCode('nobody@example.com', 'reset_password').catch((e) => e);
      expect(err.getStatus()).toBe(429);
    });

    it('reset: deactivated account gets no email', async () => {
      const { user } = await registerUser();
      await users().update(user.id, { status: 2 });
      const before = email.sent.length;
      at(61);

      await service.sendCode(EMAIL, 'reset_password');
      expect(email.sent).toHaveLength(before);
    });
  });

  describe('register', () => {
    it('记下注册请求所用的语言', async () => {
      await service.sendCode(EMAIL, 'register');
      const result = await runWithLanguage('en', () => service.register(EMAIL, email.lastCode(), PASSWORD, NICKNAME));
      expect(result.user.language).toBe('en');
      expect((await users().findOneByOrFail({ id: result.user.id })).language).toBe('en');
    });

    it('没有语言信息时新账号的语言是 zh', async () => {
      const result = await registerUser();
      expect(result.user.language).toBe('zh');
    });

    it('creates the account, returns tokens with isNew=true, and grants the welcome points once', async () => {
      const result = await registerUser('Alice@Example.com');

      expect(result.isNew).toBe(true);
      expect(result.accessToken).toBeTruthy();
      expect(result.refreshToken).toBeTruthy();
      expect(result.user.email).toBe(EMAIL);
      expect(result.user.nickname).toBe(NICKNAME);
      expect(result.user.nickname).not.toBe('alice');
      expect(result.user.passwordHash).toBeTruthy();
      expect(result.user.passwordHash).not.toContain(PASSWORD);
      expect(credit.initNewUser).toHaveBeenCalledTimes(1);
      expect(credit.initNewUser).toHaveBeenCalledWith(result.user.id);
    });

    it('rejects a wrong code with 400 and creates no account', async () => {
      await service.sendCode(EMAIL, 'register');
      const wrong = email.lastCode() === '000000' ? '111111' : '000000';

      const err = await service.register(EMAIL, wrong, PASSWORD, NICKNAME).catch((e) => e);
      expect(err.getStatus()).toBe(400);
      expect(err.message).toBe(INVALID_CODE_MESSAGE);
      expect(await users().count()).toBe(0);
    });

    it('rejects a too-short password with 400 and does not consume the code', async () => {
      await service.sendCode(EMAIL, 'register');
      const code = email.lastCode();

      const err = await service.register(EMAIL, code, 'abc1234', NICKNAME).catch((e) => e);
      expect(err.getStatus()).toBe(400);
      expect(err.message).toContain('至少');

      await expect(service.register(EMAIL, code, PASSWORD, NICKNAME)).resolves.toMatchObject({ isNew: true });
    });

    it('rejects a password without a digit with 400', async () => {
      await service.sendCode(EMAIL, 'register');
      const err = await service.register(EMAIL, email.lastCode(), 'abcdefghij', NICKNAME).catch((e) => e);
      expect(err.getStatus()).toBe(400);
      expect(err.message).toContain('字母和数字');
    });

    it('creates exactly one account when the same code is submitted twice concurrently', async () => {
      await service.sendCode(EMAIL, 'register');
      const code = email.lastCode();

      const results = await Promise.allSettled([
        service.register(EMAIL, code, PASSWORD, NICKNAME),
        service.register(EMAIL, code, PASSWORD, NICKNAME),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await users().count()).toBe(1);
      expect(credit.initNewUser).toHaveBeenCalledTimes(1);
    });

    it('turns a unique-constraint hit into 409', async () => {
      await users().save(users().create({ email: EMAIL, passwordHash: 'x' }));
      const codes = new VerificationCodeService(
        ds!.getRepository(VerificationCode),
        email,
        new ConfigService({ jwt: { secret: 'test-secret' } }),
      );
      await codes.issue(EMAIL, 'register');

      const err = await service.register(EMAIL, email.lastCode(), PASSWORD, NICKNAME).catch((e) => e);
      expect(err.getStatus()).toBe(409);
    });

    it('昵称取自请求，首尾空白被去掉', async () => {
      const result = await registerUser(EMAIL, PASSWORD, '  小红 ');
      expect(result.user.nickname).toBe('小红');
      expect((await users().findOneByOrFail({ id: result.user.id })).nickname).toBe('小红');
    });

    it.each(['', '   ', 'x'.repeat(21), '阿\n福', undefined, null])(
      '昵称 %j 不合格：返回 400，不创建账号，验证码仍可用',
      async (bad) => {
        await service.sendCode(EMAIL, 'register');
        const code = email.lastCode();

        const err = await service.register(EMAIL, code, PASSWORD, bad as never).catch((e) => e);
        expect(err.getStatus()).toBe(400);
        expect(await users().count()).toBe(0);

        await expect(service.register(EMAIL, code, PASSWORD, NICKNAME)).resolves.toMatchObject({ isNew: true });
      },
    );

    it('两个账号可以用同一个昵称', async () => {
      await registerUser('a@example.com');
      await registerUser('b@example.com');
      expect(await users().countBy({ nickname: NICKNAME })).toBe(2);
    });

    it('新账号的秘书名字为空（用默认名）', async () => {
      const result = await registerUser();
      expect((await users().findOneByOrFail({ id: result.user.id })).assistantName).toBeNull();
    });
  });

  describe('login', () => {
    it('returns tokens and isNew=false for the right credentials, matching email case-insensitively', async () => {
      await registerUser();
      const result = await service.login('ALICE@example.com', PASSWORD);

      expect(result.isNew).toBe(false);
      expect(result.user.email).toBe(EMAIL);
      expect(result.accessToken).toBeTruthy();
    });

    it.each([
      ['unknown email', 'nobody@example.com', PASSWORD],
      ['wrong password', EMAIL, 'Wrong-pass1'],
      ['malformed email', 'not-an-email', PASSWORD],
    ])('fails with the uniform 401 message for %s', async (_label, address, password) => {
      await registerUser();
      const err = await service.login(address, password).catch((e) => e);
      expect(err.getStatus()).toBe(401);
      expect(err.message).toBe('邮箱或密码错误');
    });

    it('fails with the same 401 for a deactivated account even with the right password', async () => {
      const { user } = await registerUser();
      await users().update(user.id, { status: 2 });

      const err = await service.login(EMAIL, PASSWORD).catch((e) => e);
      expect(err.getStatus()).toBe(401);
      expect(err.message).toBe('邮箱或密码错误');
    });

    it('fails with 401 for a legacy account that has no password', async () => {
      await users().save(users().create({ wechatUnionid: 'u1', wechatOpenid: 'o1' }));
      const err = await service.login(EMAIL, PASSWORD).catch((e) => e);
      expect(err.getStatus()).toBe(401);
    });

    it('locks the account after 5 consecutive failures, even for the correct password', async () => {
      await registerUser();
      await failLogins(5);

      const err = await service.login(EMAIL, PASSWORD).catch((e) => e);
      expect(err.getStatus()).toBe(429);
      expect(err.getResponse().message).toContain('锁定');
      expect(err.getResponse().retryAfterSeconds).toBeGreaterThan(0);
    });

    it('does not lock after only 4 failures', async () => {
      await registerUser();
      await failLogins(4);
      await expect(service.login(EMAIL, PASSWORD)).resolves.toMatchObject({ isNew: false });
    });

    it('accepts the correct password again once the 15 minute lock has passed, with a fresh count', async () => {
      await registerUser();
      await failLogins(5);

      at(14 * 60);
      await expect(service.login(EMAIL, PASSWORD)).rejects.toMatchObject({ status: 429 });

      at(15 * 60 + 1);
      await expect(service.login(EMAIL, PASSWORD)).resolves.toBeDefined();

      // 锁过期后计数从 0 重新开始：再错 4 次不会立刻重新锁定
      await failLogins(4);
      await expect(service.login(EMAIL, PASSWORD)).resolves.toBeDefined();
    });

    it('resets the failure count on a successful login', async () => {
      await registerUser();
      await failLogins(3);
      await service.login(EMAIL, PASSWORD);
      await failLogins(4);

      await expect(service.login(EMAIL, PASSWORD)).resolves.toBeDefined();
    });

    it('counts concurrent failures atomically', async () => {
      await registerUser();
      await Promise.all(Array.from({ length: 5 }, () => service.login(EMAIL, 'wrong-Pass1').catch(() => undefined)));

      const err = await service.login(EMAIL, PASSWORD).catch((e) => e);
      expect(err.getStatus()).toBe(429);
    });

    it('邮箱或密码错误：英文请求得到英文提示', async () => {
      await registerUser();
      await expect(runWithLanguage('en', () => service.login(EMAIL, 'wrong-Pass1'))).rejects.toThrow(
        'Incorrect email or password',
      );
    });
  });

  describe('resetPassword', () => {
    async function requestResetCode() {
      at(61);
      await service.sendCode(EMAIL, 'reset_password');
      return email.lastCode();
    }

    it('changes the password, rejects the old one, accepts the new one, and returns no tokens', async () => {
      await registerUser();
      const code = await requestResetCode();

      const result = await service.resetPassword(EMAIL, code, 'NewPassw0rd2');
      expect(result).toBeUndefined();

      await expect(service.login(EMAIL, PASSWORD)).rejects.toMatchObject({ status: 401 });
      await expect(service.login(EMAIL, 'NewPassw0rd2')).resolves.toBeDefined();
    });

    it('clears the failure count and any login lock', async () => {
      await registerUser();
      await failLogins(5);
      await expect(service.login(EMAIL, PASSWORD)).rejects.toMatchObject({ status: 429 });

      const code = await requestResetCode();
      await service.resetPassword(EMAIL, code, 'NewPassw0rd2');

      await expect(service.login(EMAIL, 'NewPassw0rd2')).resolves.toBeDefined();
    });

    it('rejects a registration code, even while a valid reset code exists for the same email', async () => {
      await registerUser();
      at(61);
      await codes.issue(EMAIL, 'register'); // 绕过 sendCode 对已注册邮箱的 409，直接签发一个注册用途的码
      const registrationCode = email.lastCode();
      await service.sendCode(EMAIL, 'reset_password');
      const resetCode = email.lastCode();
      expect(registrationCode).not.toBe(resetCode);

      const err = await service.resetPassword(EMAIL, registrationCode, 'NewPassw0rd2').catch((e) => e);
      expect(err.getStatus()).toBe(400);
      expect(err.message).toBe(INVALID_CODE_MESSAGE);

      await expect(service.resetPassword(EMAIL, resetCode, 'NewPassw0rd2')).resolves.toBeUndefined();
    });

    it('rejects any code for an email that has no account', async () => {
      await service.sendCode('nobody@example.com', 'reset_password');
      const err = await service.resetPassword('nobody@example.com', '000000', 'NewPassw0rd2').catch((e) => e);
      expect(err.getStatus()).toBe(400);
      expect(err.message).toBe(INVALID_CODE_MESSAGE);
    });

    it('validates the new password before consuming the code', async () => {
      await registerUser();
      const code = await requestResetCode();

      const err = await service.resetPassword(EMAIL, code, 'short1').catch((e) => e);
      expect(err.getStatus()).toBe(400);
      await expect(service.resetPassword(EMAIL, code, 'NewPassw0rd2')).resolves.toBeUndefined();
    });
  });

  describe('tokens and sessions', () => {
    it('puts only the user id in the token payload (no unionid)', async () => {
      const { accessToken, user } = await registerUser();
      const payload = jwt.decode(accessToken) as Record<string, unknown>;
      expect(payload.sub).toBe(user.id);
      expect(payload).not.toHaveProperty('unionid');
    });

    it('refreshes a valid refresh token into a new pair', async () => {
      const { refreshToken } = await registerUser();
      at(5);
      const pair = await service.refreshTokens(refreshToken);
      expect(pair.accessToken).toBeTruthy();
      expect(pair.refreshToken).toBeTruthy();
    });

    it('refuses to refresh for a legacy account without an email', async () => {
      const legacy = await users().save(users().create({ wechatUnionid: 'u1', wechatOpenid: 'o1' }));
      const { refreshToken } = service.generateTokens(legacy);

      const err = await service.refreshTokens(refreshToken).catch((e) => e);
      expect(err.getStatus()).toBe(401);
    });

    it('refuses to refresh for a deactivated account', async () => {
      const { user, refreshToken } = await registerUser();
      await users().update(user.id, { status: 2 });
      await expect(service.refreshTokens(refreshToken)).rejects.toMatchObject({ status: 401 });
    });

    it('revokes tokens issued before a password reset and accepts ones issued after', async () => {
      const { refreshToken: oldRefresh } = await registerUser();

      at(70);
      await service.sendCode(EMAIL, 'reset_password');
      await service.resetPassword(EMAIL, email.lastCode(), 'NewPassw0rd2');

      await expect(service.refreshTokens(oldRefresh)).rejects.toMatchObject({ status: 401 });

      at(80);
      const { refreshToken: newRefresh } = await service.login(EMAIL, 'NewPassw0rd2');
      await expect(service.refreshTokens(newRefresh)).resolves.toBeDefined();
    });
  });
});

describe('isSessionRevoked', () => {
  const active = { email: 'a@example.com', status: 1, passwordUpdatedAt: null };

  it('keeps a normal session', () => {
    expect(isSessionRevoked(active, 1_000)).toBe(false);
  });

  it('revokes accounts without an email (legacy WeChat / dev accounts)', () => {
    expect(isSessionRevoked({ ...active, email: null }, 1_000)).toBe(true);
  });

  it('revokes deactivated or banned accounts', () => {
    expect(isSessionRevoked({ ...active, status: 2 }, 1_000)).toBe(true);
    expect(isSessionRevoked({ ...active, status: 3 }, 1_000)).toBe(true);
  });

  it('compares in whole seconds against the password change time', () => {
    const changedAt = new Date(10_700); // 10.7s
    const user = { ...active, passwordUpdatedAt: changedAt };
    expect(isSessionRevoked(user, 9)).toBe(true);
    expect(isSessionRevoked(user, 10)).toBe(false); // 同一整秒内签发的不被撤销（窗口 ≤ 1 秒）
    expect(isSessionRevoked(user, 11)).toBe(false);
  });

  it('revokes a token with no iat once the password has been changed', () => {
    expect(isSessionRevoked({ ...active, passwordUpdatedAt: new Date() }, undefined)).toBe(true);
  });
});
