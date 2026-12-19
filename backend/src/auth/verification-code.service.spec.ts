import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { VerificationCode } from './entities/verification-code.entity';
import { VerificationCodeService, INVALID_CODE_MESSAGE } from './verification-code.service';
import { createTestDataSource, destroyTestDataSource } from './testing/test-db';
import { FakeEmailSender } from './testing/fake-email-sender';
import { runWithLanguage } from '../i18n/language-context';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([VerificationCode]);

describe.skipIf(!ds)('VerificationCodeService', () => {
  const EMAIL = 'alice@example.com';
  const T0 = new Date('2026-11-30T10:00:00.000Z');
  let email: FakeEmailSender;
  let service: VerificationCodeService;

  const at = (seconds: number) => vi.setSystemTime(new Date(T0.getTime() + seconds * 1000));
  const rows = () => ds!.getRepository(VerificationCode).find({ order: { id: 'ASC' } });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('TRUNCATE auth_verification_codes RESTART IDENTITY');
    vi.useFakeTimers({ toFake: ['Date'] });
    at(0);
    email = new FakeEmailSender();
    service = new VerificationCodeService(
      ds!.getRepository(VerificationCode),
      email,
      new ConfigService({ jwt: { secret: 'test-secret' } }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('issue', () => {
    it('emails a 6-digit code, stores only its hash, and returns no code', async () => {
      const result = await service.issue(EMAIL, 'register');

      expect(email.sent).toHaveLength(1);
      expect(email.sent[0].to).toBe(EMAIL);
      const code = email.lastCode();
      expect(code).toMatch(/^\d{6}$/);
      expect(JSON.stringify(result)).not.toContain(code);

      const [row] = await rows();
      expect(row.codeHash).not.toContain(code);
      expect(row.codeHash).toHaveLength(64);
    });

    it('keeps only the newest code usable per email and purpose', async () => {
      await service.issue(EMAIL, 'register');
      const first = email.lastCode();
      at(61);
      await service.issue(EMAIL, 'register');
      const second = email.lastCode();

      await expect(service.verify(EMAIL, 'register', first === second ? '000000' : first)).rejects.toThrow(
        INVALID_CODE_MESSAGE,
      );
      await expect(service.verify(EMAIL, 'register', second)).resolves.toBeUndefined();
    });

    it('rejects a request 20 seconds after the previous one with 429 and ~40 seconds remaining', async () => {
      await service.issue(EMAIL, 'register');
      at(20);

      const err = await service.issue(EMAIL, 'register').catch((e) => e);
      expect(err.getStatus()).toBe(429);
      expect(err.getResponse().retryAfterSeconds).toBe(40);
      expect(err.getResponse().message).toContain('40');
      expect(email.sent).toHaveLength(1);
    });

    it('allows a new request once the 60 second cooldown has passed', async () => {
      await service.issue(EMAIL, 'register');
      at(60);
      await expect(service.issue(EMAIL, 'register')).resolves.toEqual({ resendAfterSeconds: 60 });
    });

    it('rejects the 6th request within an hour with 429 and does not send', async () => {
      for (let i = 0; i < 5; i++) {
        at(i * 61);
        await service.issue(EMAIL, 'register');
      }
      at(5 * 61);

      const err = await service.issue(EMAIL, 'register').catch((e) => e);
      expect(err.getStatus()).toBe(429);
      expect(email.sent).toHaveLength(5);

      at(3600 + 1);
      await expect(service.issue(EMAIL, 'register')).resolves.toBeDefined();
    });

    it('with deliver=false sends nothing but still enforces the cooldown and stores a row', async () => {
      await service.issue(EMAIL, 'reset_password', { deliver: false });
      expect(email.sent).toHaveLength(0);
      expect(await rows()).toHaveLength(1);

      at(20);
      const err = await service.issue(EMAIL, 'reset_password', { deliver: false }).catch((e) => e);
      expect(err.getStatus()).toBe(429);
    });

    it('counts cooldown and hourly limit per purpose and per email', async () => {
      await service.issue(EMAIL, 'register');
      await expect(service.issue(EMAIL, 'reset_password')).resolves.toBeDefined();
      await expect(service.issue('bob@example.com', 'register')).resolves.toBeDefined();
    });

    it('on delivery failure reports an error, stores nothing, and applies no cooldown', async () => {
      await service.issue(EMAIL, 'register');
      at(61);

      email.failNext = true;
      const err = await service.issue(EMAIL, 'register').catch((e) => e);
      expect(err.getStatus()).toBe(503);
      expect(err.message).toContain('邮件发送失败');
      expect(await rows()).toHaveLength(1);

      await expect(service.issue(EMAIL, 'register')).resolves.toBeDefined();
    });

    it('does not invalidate the previous code when delivery of the new one fails', async () => {
      await service.issue(EMAIL, 'register');
      const previous = email.lastCode();
      at(61);
      email.failNext = true;
      await service.issue(EMAIL, 'register').catch(() => undefined);

      await expect(service.verify(EMAIL, 'register', previous)).resolves.toBeUndefined();
    });
  });

  describe('verify', () => {
    it('accepts the correct code within 10 minutes', async () => {
      await service.issue(EMAIL, 'register');
      at(599);
      await expect(service.verify(EMAIL, 'register', email.lastCode())).resolves.toBeUndefined();
    });

    it('rejects the correct code after 10 minutes', async () => {
      await service.issue(EMAIL, 'register');
      at(601);
      await expect(service.verify(EMAIL, 'register', email.lastCode())).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('rejects a replay of a code that was already used', async () => {
      await service.issue(EMAIL, 'register');
      const code = email.lastCode();
      await service.verify(EMAIL, 'register', code);
      await expect(service.verify(EMAIL, 'register', code)).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('rejects a code issued for a different purpose', async () => {
      await service.issue(EMAIL, 'register');
      await expect(service.verify(EMAIL, 'reset_password', email.lastCode())).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('rejects when no code was ever issued for the email', async () => {
      await expect(service.verify('nobody@example.com', 'register', '123456')).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('invalidates the code after 5 wrong attempts, even for the correct code', async () => {
      await service.issue(EMAIL, 'register');
      const code = email.lastCode();
      const wrong = code === '000000' ? '111111' : '000000';

      for (let i = 0; i < 5; i++) {
        await expect(service.verify(EMAIL, 'register', wrong)).rejects.toThrow(INVALID_CODE_MESSAGE);
      }
      await expect(service.verify(EMAIL, 'register', code)).rejects.toThrow(INVALID_CODE_MESSAGE);
    });

    it('still accepts the correct code after 4 wrong attempts', async () => {
      await service.issue(EMAIL, 'register');
      const code = email.lastCode();
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 4; i++) await service.verify(EMAIL, 'register', wrong).catch(() => undefined);

      await expect(service.verify(EMAIL, 'register', code)).resolves.toBeUndefined();
    });

    it('lets at most 5 concurrent guesses be evaluated against one code', async () => {
      await service.issue(EMAIL, 'register');
      const code = email.lastCode();
      const wrong = code === '000000' ? '111111' : '000000';

      await Promise.allSettled(Array.from({ length: 20 }, () => service.verify(EMAIL, 'register', wrong)));

      const [row] = await rows();
      expect(row.attempts).toBe(5);
      await expect(service.verify(EMAIL, 'register', code)).rejects.toThrow(INVALID_CODE_MESSAGE);
    });
  });

  describe('purgeOld', () => {
    it('deletes rows older than 24 hours and keeps recent ones', async () => {
      await service.issue(EMAIL, 'register');
      at(25 * 3600);
      await service.issue('bob@example.com', 'register');

      const deleted = await service.purgeOld(new Date(T0.getTime() + 25 * 3600 * 1000));
      expect(deleted).toBe(1);
      const remaining = await rows();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].email).toBe('bob@example.com');
    });
  });

  describe('按请求语言', () => {
    it('英文请求发英文邮件，验证码照样是 6 位数字', async () => {
      await runWithLanguage('en', () => service.issue(EMAIL, 'reset_password'));
      expect(email.sent[0].subject).toBe('[mysecretary] Verification code');
      expect(email.sent[0].text).toContain('resetting your mysecretary password');
      expect(email.lastCode()).toMatch(/^\d{6}$/);
    });

    it('验证码错误的提示按请求语言，中文常量不变', async () => {
      await service.issue(EMAIL, 'register');
      await expect(runWithLanguage('en', () => service.verify(EMAIL, 'register', '000000'))).rejects.toThrow(
        'The verification code is incorrect or has expired.',
      );
      await expect(service.verify(EMAIL, 'register', '000000')).rejects.toThrow(INVALID_CODE_MESSAGE);
    });
  });
});
