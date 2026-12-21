import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import http from 'http';
import { Controller, Get, LoggerService, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { setupApp } from '../app.setup';
import { AuthController } from './auth.controller';
import { buildAuthThrottleOptions } from './auth.throttle';
import { AuthService } from './auth.service';
import { TrustedClientIpResolver } from './trusted-client-ip';

// 全套并行 + scrypt 占 CPU 时，连发几十个请求可能超过默认的 5 秒
vi.setConfig({ testTimeout: 20_000 });

const fakeUser = { id: '7', nickname: 'alice', passwordHash: 'SECRET-HASH', email: 'alice@example.com' };
const authService = {
  sendCode: vi.fn().mockResolvedValue({ resendAfterSeconds: 60 }),
  register: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r', user: fakeUser, isNew: true }),
  login: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r', user: fakeUser, isNew: false }),
  resetPassword: vi.fn().mockResolvedValue(undefined),
  refreshTokens: vi.fn().mockResolvedValue({ accessToken: 'a2', refreshToken: 'r2' }),
};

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

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(buildAuthThrottleOptions(new TrustedClientIpResolver([])))],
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
      .send({ email: 'a@example.com', code: '123456', password: 'Passw0rd1', nickname: '小明' });
    expect(res.status).toBe(201);
    expect(res.body.isNew).toBe(true);
  });

  const registerBody = { email: 'a@example.com', code: '123456', password: 'Passw0rd1' };

  it('register 缺昵称或昵称不合格：400，不调用注册', async () => {
    authService.register.mockClear();
    for (const extra of [{}, { nickname: '' }, { nickname: '   ' }, { nickname: 'x'.repeat(21) }, { nickname: '阿\n福' }]) {
      const res = await request(baseUrl)
        .post('/api/auth/register')
        .set('X-Forwarded-For', '10.0.1.1')
        .send({ ...registerBody, ...extra });
      expect(res.status, JSON.stringify(extra)).toBe(400);
    }
    expect(authService.register).not.toHaveBeenCalled();
  });

  it('register 把去掉首尾空白后的昵称交给服务', async () => {
    authService.register.mockClear();
    const res = await request(baseUrl)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '10.0.1.2')
      .send({ ...registerBody, nickname: '  小明 ' });
    expect(res.status).toBe(201);
    expect(authService.register).toHaveBeenCalledWith('a@example.com', '123456', 'Passw0rd1', '小明');
  });

  it('昵称不合格的报错跟随 Accept-Language', async () => {
    const res = await request(baseUrl)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '10.0.1.3')
      .set('Accept-Language', 'en')
      .send({ ...registerBody, nickname: '' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.message)).toContain('Names must be 1 to 20 characters');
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

const SERVICE_KEY = 'test-service-key-0123456789abcdefXYZ';
const credentials = { email: 'a@example.com', password: 'Passw0rd1' };

const asVisitor = (ip: string, connection = '10.9.9.9') => ({
  'X-Forwarded-For': connection,
  'X-Service-Key': SERVICE_KEY,
  'X-Trusted-Client-IP': ip,
});

const postLogin = (baseUrl: string, headers: Record<string, string>) =>
  request(baseUrl).post('/api/auth/login').set(headers).send(credentials);

// supertest 合并不了同名头；要测「同一个头发两行」只能用原生 http
function rawLogin(baseUrl: string, headers: http.OutgoingHttpHeaders): Promise<number> {
  const body = JSON.stringify(credentials);
  const { hostname, port } = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: hostname.replace(/^\[|\]$/g, ''),
        port,
        path: '/api/auth/login',
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

// 每次新建应用：限流计数在模块实例里，不新建的话用例之间会互相占额度
async function startApp(keys: string[], logger?: LoggerService) {
  const builder = Test.createTestingModule({
    imports: [ThrottlerModule.forRoot(buildAuthThrottleOptions(new TrustedClientIpResolver(keys)))],
    controllers: [AuthController, PingController],
    providers: [{ provide: AuthService, useValue: authService }],
  });
  if (logger) builder.setLogger(logger);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);
  return { app, baseUrl: await app.getUrl() };
}

describe('AuthController (HTTP) with a trusted service key', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeEach(async () => {
    ({ app, baseUrl } = await startApp([SERVICE_KEY]));
  });
  afterEach(async () => {
    await app.close();
  });

  const direct = (ip: string) => postLogin(baseUrl, { 'X-Forwarded-For': ip });

  it('limits each visitor IP to 10 requests a minute and leaves other visitors alone', async () => {
    for (let i = 0; i < 10; i++) expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(200);
    expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(429);
    expect((await postLogin(baseUrl, asVisitor('203.0.113.8'))).status).toBe(200);
  });

  it('shares one quota across login, register, send-code and password reset for the same visitor', async () => {
    const send = (path: string, body: object) => request(baseUrl).post(path).set(asVisitor('203.0.113.9')).send(body);
    const calls = [
      ...Array(4).fill(() => send('/api/auth/login', credentials)),
      ...Array(2).fill(() => send('/api/auth/register', { email: 'a@example.com', code: '123456', password: 'Passw0rd1', nickname: '小明' })),
      ...Array(2).fill(() => send('/api/auth/email/send-code', { email: 'a@example.com', purpose: 'register' })),
      ...Array(2).fill(() => send('/api/auth/password/reset', { email: 'a@example.com', code: '123456', newPassword: 'NewPassw0rd2' })),
    ];
    for (const call of calls) expect((await call()).status).toBeLessThan(300);
    expect((await send('/api/auth/login', credentials)).status).toBe(429);
  });

  it('counts IPv6 addresses in the same /64 as one visitor', async () => {
    const sameNetwork = ['2001:db8:1:2::1', '2001:db8:1:2:aaaa:bbbb:cccc:dddd'];
    for (let i = 0; i < 10; i++) expect((await postLogin(baseUrl, asVisitor(sameNetwork[i % 2]))).status).toBe(200);
    expect((await postLogin(baseUrl, asVisitor('2001:db8:1:2::ffff'))).status).toBe(429);
    expect((await postLogin(baseUrl, asVisitor('2001:db8:1:3::1'))).status).toBe(200);
  });

  it('counts an IPv4-mapped IPv6 address as the IPv4 address', async () => {
    for (let i = 0; i < 10; i++) {
      const ip = i % 2 ? '::ffff:203.0.113.7' : '203.0.113.7';
      expect((await postLogin(baseUrl, asVisitor(ip))).status).toBe(200);
    }
    expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(429);
  });

  it('ignores X-Trusted-Client-IP without a key: changing it does not reset the quota, and the answer is the usual one', async () => {
    const withHeader = (visitor: string) => postLogin(baseUrl, { 'X-Forwarded-For': '10.4.4.4', 'X-Trusted-Client-IP': visitor });
    for (let i = 0; i < 10; i++) expect((await withHeader(`203.0.113.${i}`)).status).toBe(200);
    const limited = await withHeader('203.0.113.200');
    expect(limited.status).toBe(429);

    for (let i = 0; i < 10; i++) await direct('10.4.4.5');
    const plainLimited = await direct('10.4.4.5');
    expect(limited.body).toEqual(plainLimited.body);
  });

  it('treats a wrong key like no key: 200 rather than 401, counted by the connection IP', async () => {
    const wrongKey = (visitor: string) =>
      postLogin(baseUrl, {
        'X-Forwarded-For': '10.4.4.6',
        'X-Service-Key': 'not-the-service-key-0123456789abcdef',
        'X-Trusted-Client-IP': visitor,
      });
    for (let i = 0; i < 10; i++) expect((await wrongKey(`203.0.113.${i}`)).status).toBe(200);
    expect((await wrongKey('203.0.113.200')).status).toBe(429);
  });

  it('does not let a client change its IP by writing X-Forwarded-For (only the last hop counts)', async () => {
    const forged = (fake: string) => postLogin(baseUrl, { 'X-Forwarded-For': `${fake}, 10.5.5.5` });
    for (let i = 0; i < 10; i++) expect((await forged(`198.51.100.${i}`)).status).toBe(200);
    expect((await forged('198.51.100.200')).status).toBe(429);
  });

  it('treats a repeated X-Service-Key header as no valid key', async () => {
    const repeated = (visitor: string) =>
      rawLogin(baseUrl, { 'x-forwarded-for': '10.6.6.6', 'x-service-key': [SERVICE_KEY, SERVICE_KEY], 'x-trusted-client-ip': visitor });
    for (let i = 0; i < 10; i++) expect(await repeated(`203.0.113.${i}`)).toBe(200);
    expect(await repeated('203.0.113.200')).toBe(429);
  });

  it('falls back to the connection IP when the visitor IP is missing or not a single valid address', async () => {
    const variants: Array<string | undefined> = [undefined, '', 'unknown', '203.0.113.7, 10.0.0.1'];
    const keyedFromConnection = (variant: string | undefined) => {
      const headers: Record<string, string> = { 'X-Forwarded-For': '10.7.7.7', 'X-Service-Key': SERVICE_KEY };
      if (variant !== undefined) headers['X-Trusted-Client-IP'] = variant;
      return postLogin(baseUrl, headers);
    };
    for (let i = 0; i < 10; i++) expect((await keyedFromConnection(variants[i % variants.length])).status).toBe(200);
    expect((await keyedFromConnection(undefined)).status).toBe(429);
  });

  it('falls back to the connection IP when X-Trusted-Client-IP is sent twice', async () => {
    const twice = (visitor: string) =>
      rawLogin(baseUrl, { 'x-forwarded-for': '10.7.7.8', 'x-service-key': SERVICE_KEY, 'x-trusted-client-ip': [visitor, visitor] });
    for (let i = 0; i < 10; i++) expect(await twice(`203.0.113.${i}`)).toBe(200);
    expect(await twice('203.0.113.200')).toBe(429);
  });

  it('keeps a visitor quota used up through the blog apart from the same IP calling directly', async () => {
    for (let i = 0; i < 10; i++) expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(200);
    expect((await postLogin(baseUrl, asVisitor('203.0.113.7'))).status).toBe(429);
    expect((await direct('203.0.113.7')).status).toBe(200);
  });

  it('keeps a direct quota used up apart from the same IP as a blog visitor', async () => {
    for (let i = 0; i < 10; i++) expect((await direct('203.0.113.9')).status).toBe(200);
    expect((await direct('203.0.113.9')).status).toBe(429);
    expect((await postLogin(baseUrl, asVisitor('203.0.113.9'))).status).toBe(200);
  });
});

describe('AuthController (HTTP): total cap for requests with a service key', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeEach(async () => {
    ({ app, baseUrl } = await startApp([SERVICE_KEY]));
  });
  afterEach(async () => {
    await app.close();
  });

  const loginAsVisitor = (n: number) => postLogin(baseUrl, asVisitor(`198.51.100.${n}`));

  it('lets 60 keyed requests through a minute across all visitors, then answers 429', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 100; i++) statuses.push((await loginAsVisitor(i)).status);
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses.slice(60).every((s) => s === 429)).toBe(true);
  });

  it('does not slow down clients without a valid key once the cap is used up', async () => {
    for (let i = 0; i < 60; i++) await loginAsVisitor(i);
    expect((await loginAsVisitor(200)).status).toBe(429);
    expect((await postLogin(baseUrl, { 'X-Forwarded-For': '10.8.8.8' })).status).toBe(200);
  });

  it('does not count a visitor request that is already over the visitor limit against the cap', async () => {
    for (let i = 0; i < 15; i++) await postLogin(baseUrl, asVisitor('203.0.113.7'));
    for (let i = 0; i < 50; i++) expect((await loginAsVisitor(i)).status).toBe(200);
    expect((await loginAsVisitor(200)).status).toBe(429);
  });

  it('never limits refresh and logout, and they do not count against the cap', async () => {
    const refresh = () => request(baseUrl).post('/api/auth/refresh').set(asVisitor('198.51.100.1')).send({ refreshToken: 't' });
    const logout = () => request(baseUrl).post('/api/auth/logout').set(asVisitor('198.51.100.1'));
    for (let i = 0; i < 70; i++) {
      expect((await refresh()).status).toBe(201);
      expect((await logout()).status).toBe(200);
    }
    for (let i = 0; i < 60; i++) expect((await loginAsVisitor(i)).status).toBe(200);
    expect((await loginAsVisitor(200)).status).toBe(429);
    expect((await refresh()).status).toBe(201);
    expect((await logout()).status).toBe(200);
  });
});

class RecordingLogger implements LoggerService {
  readonly messages: string[] = [];
  log(message: unknown) {
    this.messages.push(String(message));
  }
  error(message: unknown) {
    this.messages.push(String(message));
  }
  warn(message: unknown) {
    this.messages.push(String(message));
  }
  debug(message: unknown) {
    this.messages.push(String(message));
  }
  verbose(message: unknown) {
    this.messages.push(String(message));
  }
}

describe('AuthController (HTTP): the service key and the visitor IP stay out of logs and responses', () => {
  const VISITOR_IP = '203.0.113.77';
  const logger = new RecordingLogger();
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeEach(async () => {
    logger.messages.length = 0;
    ({ app, baseUrl } = await startApp([SERVICE_KEY], logger));
  });
  afterEach(async () => {
    await app.close();
  });

  it('writes neither of them anywhere while logging in, failing to log in and being throttled', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    try {
      const success = await postLogin(baseUrl, asVisitor(VISITOR_IP));
      authService.login.mockRejectedValueOnce(new UnauthorizedException('邮箱或密码错误'));
      const failure = await postLogin(baseUrl, asVisitor(VISITOR_IP));
      let throttled = failure;
      for (let i = 0; i < 10; i++) throttled = await postLogin(baseUrl, asVisitor(VISITOR_IP));
      expect([success.status, failure.status, throttled.status]).toEqual([200, 401, 429]);

      const everything = JSON.stringify([
        logger.messages,
        consoleSpies.map((spy) => spy.mock.calls),
        success.body,
        failure.body,
        throttled.body,
        throttled.headers,
      ]);
      expect(everything).not.toContain(SERVICE_KEY);
      expect(everything).not.toContain(VISITOR_IP);
    } finally {
      consoleSpies.forEach((spy) => spy.mockRestore());
    }
  });
});
