import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { setupApp } from '../app.setup';
import { AuthController } from './auth.controller';
import { buildAuthThrottleOptions } from './auth.throttle';
import { AuthService } from './auth.service';

// 全套并行 + scrypt 占 CPU 时，连发几十个请求可能超过默认的 5 秒
vi.setConfig({ testTimeout: 20_000 });

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { ok: true };
  }
}

describe('AuthController (HTTP)', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  const fakeUser = { id: '7', nickname: 'alice', passwordHash: 'SECRET-HASH', email: 'alice@example.com' };
  const authService = {
    sendCode: vi.fn().mockResolvedValue({ resendAfterSeconds: 60 }),
    register: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r', user: fakeUser, isNew: true }),
    login: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r', user: fakeUser, isNew: false }),
    resetPassword: vi.fn().mockResolvedValue(undefined),
    refreshTokens: vi.fn().mockResolvedValue({ accessToken: 'a2', refreshToken: 'r2' }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(buildAuthThrottleOptions())],
      controllers: [AuthController, PingController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  const login = (ip: string, body: object = { email: 'a@example.com', password: 'Passw0rd1' }) =>
    request(baseUrl).post('/api/auth/login').set('X-Forwarded-For', ip).send(body);

  it('login returns tokens, isNew=false and a profile without credentials', async () => {
    const res = await login('10.0.0.1');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ accessToken: 'a', refreshToken: 'r', isNew: false });
    expect(res.body.user.id).toBe('7');
    expect(JSON.stringify(res.body)).not.toContain('SECRET-HASH');
    expect(res.body.user).not.toHaveProperty('passwordHash');
  });

  it('register returns isNew=true', async () => {
    const res = await request(baseUrl)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '10.0.0.2')
      .send({ email: 'a@example.com', code: '123456', password: 'Passw0rd1' });
    expect(res.status).toBe(201);
    expect(res.body.isNew).toBe(true);
  });

  it('send-code and password/reset respond 200 and reset returns no tokens', async () => {
    const send = await request(baseUrl)
      .post('/api/auth/email/send-code')
      .set('X-Forwarded-For', '10.0.0.3')
      .send({ email: 'a@example.com', purpose: 'reset_password' });
    expect(send.status).toBe(200);
    expect(send.body).toEqual({ resendAfterSeconds: 60 });

    const reset = await request(baseUrl)
      .post('/api/auth/password/reset')
      .set('X-Forwarded-For', '10.0.0.3')
      .send({ email: 'a@example.com', code: '123456', newPassword: 'NewPassw0rd2' });
    expect(reset.status).toBe(200);
    expect(reset.body).toEqual({ success: true });
  });

  it('rejects an unknown purpose and missing fields with 400', async () => {
    const bad = await request(baseUrl)
      .post('/api/auth/email/send-code')
      .set('X-Forwarded-For', '10.0.0.4')
      .send({ email: 'a@example.com', purpose: 'delete_everything' });
    expect(bad.status).toBe(400);

    const missing = await login('10.0.0.4', { email: 'a@example.com' });
    expect(missing.status).toBe(400);
  });

  it.each(['/api/auth/wechat/login', '/api/auth/dev-login', '/api/auth/dev-login-apple'])('%s no longer exists (404)', async (path) => {
    const res = await request(baseUrl).post(path).set('X-Forwarded-For', '10.0.0.5').send({ code: 'x' });
    expect(res.status).toBe(404);
  });

  it('rate limits one IP to 10 requests a minute across the credential endpoints', async () => {
    const ip = '10.1.1.1';
    for (let i = 0; i < 10; i++) {
      expect((await login(ip)).status).toBe(200);
    }
    expect((await login(ip)).status).toBe(429);

    const sendCode = await request(baseUrl)
      .post('/api/auth/email/send-code')
      .set('X-Forwarded-For', ip)
      .send({ email: 'a@example.com', purpose: 'register' });
    expect(sendCode.status).toBe(429);
  });

  it('uses X-Forwarded-For as the client IP, so other IPs are not affected (trust proxy)', async () => {
    expect((await login('10.1.1.1')).status).toBe(429);
    expect((await login('10.2.2.2')).status).toBe(200);
  });

  it('does not rate limit refresh or logout', async () => {
    for (let i = 0; i < 15; i++) {
      const refresh = await request(baseUrl)
        .post('/api/auth/refresh')
        .set('X-Forwarded-For', '10.3.3.3')
        .send({ refreshToken: 't' });
      expect(refresh.status).toBe(201);
      const logout = await request(baseUrl).post('/api/auth/logout').set('X-Forwarded-For', '10.3.3.3');
      expect(logout.status).toBe(200);
    }
  });

  it('does not rate limit other controllers', async () => {
    for (let i = 0; i < 15; i++) {
      const res = await request(baseUrl).get('/api/ping').set('X-Forwarded-For', '10.1.1.1');
      expect(res.status).toBe(200);
    }
  });
});
