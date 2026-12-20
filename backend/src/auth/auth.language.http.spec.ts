import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { setupApp } from '../app.setup';
import { AuthController } from './auth.controller';
import { AUTH_THROTTLE_OPTIONS } from './auth.throttle';
import { AuthService } from './auth.service';
import { VerificationCode } from './entities/verification-code.entity';
import { VerificationCodeService } from './verification-code.service';
import { createTestDataSource, destroyTestDataSource } from './testing/test-db';
import { FakeEmailSender } from './testing/fake-email-sender';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([VerificationCode]);

describe.skipIf(!ds)('公开认证接口按请求语言返回提示', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let email: FakeEmailSender;
  let ipCounter = 0;

  const sendCode = (headers: Record<string, string> = {}) =>
    request(baseUrl)
      .post('/api/auth/email/send-code')
      .set('X-Forwarded-For', `10.9.0.${++ipCounter}`)
      .set(headers)
      .send({ email: 'alice@example.com', purpose: 'register' });

  beforeAll(async () => {
    email = new FakeEmailSender();
    const codes = new VerificationCodeService(
      ds!.getRepository(VerificationCode),
      email,
      new ConfigService({ jwt: { secret: 'test-secret' } }),
    );
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(AUTH_THROTTLE_OPTIONS)],
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: { sendCode: (_email: string, purpose: 'register') => codes.issue('alice@example.com', purpose) } }],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('TRUNCATE auth_verification_codes RESTART IDENTITY');
    email.sent = [];
  });

  it('英文请求：邮件是英文，冷却期内再请求得到英文的 429，剩余秒数是数字', async () => {
    const first = await sendCode({ 'Accept-Language': 'en' });
    expect(first.status).toBe(200);
    expect(email.sent[0].subject).toBe('[mysecretary] Verification code');
    expect(email.sent[0].text).toContain('signing up for a mysecretary account');
    expect(email.sent[0].text).toContain('valid for 10 minutes');

    const second = await sendCode({ 'Accept-Language': 'en' });
    expect(second.status).toBe(429);
    expect(second.body.message).toMatch(/^You're requesting codes too fast\. Try again in \d+ seconds\.$/);
    expect(typeof second.body.retryAfterSeconds).toBe('number');
    expect(email.sent).toHaveLength(1);
  });

  it('没有语言信息：中文邮件和中文提示，与之前一致', async () => {
    await sendCode();
    expect(email.sent[0].subject).toBe('【我的秘书】验证码');
    expect(email.sent[0].text).toContain('注册「我的秘书」账号');

    const second = await sendCode();
    expect(second.status).toBe(429);
    expect(second.body.message).toMatch(/^发送太频繁，请 \d+ 秒后再试$/);
  });

  it('不支持的语言按中文处理，不报错', async () => {
    const res = await sendCode({ 'Accept-Language': 'fr-FR' });
    expect(res.status).toBe(200);
    expect(email.sent[0].subject).toBe('【我的秘书】验证码');
  });
});
