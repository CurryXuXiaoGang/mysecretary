import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ExecutionContext } from '@nestjs/common';
import request from 'supertest';
import { HealthController } from './health.controller';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';

describe('GET /health', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [HealthController] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    await app.listen(0);
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 200 with status "ok"', async () => {
    const res = await request(await app.getUrl()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('can be called repeatedly without any side effect or dependency', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await request(await app.getUrl()).get('/health')).status).toBe(200);
    }
  });

  it('is constructible with no dependencies, so it cannot touch the database or any external service', () => {
    expect(() => new HealthController()).not.toThrow();
    expect(HealthController.length).toBe(0);
  });
});

describe('GET /health under the global JwtAuthGuard', () => {
  const makeGuard = () => {
    const findOne = vi.fn();
    const verify = vi.fn();
    const guard = new JwtAuthGuard(
      new Reflector(),
      { verify } as unknown as JwtService,
      new ConfigService({ jwt: { secret: 'test-secret' } }),
      { findOne } as never,
    );
    return { guard, findOne, verify };
  };

  const contextWith = (authorization?: string) =>
    ({
      getHandler: () => HealthController.prototype.check,
      getClass: () => HealthController,
      switchToHttp: () => ({ getRequest: () => ({ headers: authorization ? { authorization } : {} }) }),
    }) as unknown as ExecutionContext;

  it('is marked public', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, HealthController.prototype.check)).toBe(true);
  });

  it.each([
    ['no Authorization header', undefined],
    ['an expired or garbage token', 'Bearer not-a-real-token'],
    ['a token that would belong to a deactivated account', 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI5OTkifQ.x'],
  ])('lets the request through with %s, without verifying the token or reading the user', async (_label, header) => {
    const { guard, findOne, verify } = makeGuard();

    await expect(guard.canActivate(contextWith(header))).resolves.toBe(true);
    expect(verify).not.toHaveBeenCalled();
    expect(findOne).not.toHaveBeenCalled();
  });
});
