import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { setupApp } from './app.setup';
import { HealthController } from './health/health.controller';

@Controller('billing')
class SampleController {
  @Get('packages')
  packages() {
    return { ok: true };
  }
}

describe('HTTP setup (setupApp): everything under /api, except the load balancer health check', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [SampleController, HealthController] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
  });

  it('serves routes under /api', async () => {
    const res = await request(baseUrl).get('/api/billing/packages');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('no longer serves the same route without the prefix', async () => {
    expect((await request(baseUrl).get('/billing/packages')).status).toBe(404);
  });

  it('keeps /health at the root for the load balancer, and does not duplicate it under /api', async () => {
    expect((await request(baseUrl).get('/health')).status).toBe(200);
    expect((await request(baseUrl).get('/api/health')).status).toBe(404);
  });
});
